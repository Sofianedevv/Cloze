package com.cloze.security;

import com.cloze.analysis.ScriptedChatModel;
import com.cloze.contract.DeterministicEmbeddingModel;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@Import({DeterministicEmbeddingModel.class, ScriptedChatModel.class})
class AuthTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:pg17").asCompatibleSubstituteFor("postgres"));

    private static final String PASSWORD = "s3cret-pass";
    private static final String NEW_PASSWORD = "a-longer-s3cret-pass";

    @Autowired MockMvcTester mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired PasswordEncoder encoder;

    UUID orgId;
    String email;

    @BeforeEach
    void seed() {
        orgId = jdbc.queryForObject("insert into organizations (name) values ('Org') returning id", UUID.class);
        email = "user-" + UUID.randomUUID() + "@test.local";
        jdbc.update("insert into users (organization_id, email, password_hash) values (?, ?, ?)", orgId, email, encoder.encode(PASSWORD));
        jdbc.update("insert into contracts (organization_id, uploaded_by, title, file_name) "
                + "select ?, id, 'Contrat', 'c.pdf' from users where email = ?", orgId, email);
    }

    @Test
    void loginTokenAuthenticatesAsThatUserAndOrganization() throws Exception {
        MvcTestResult login = login(email.toUpperCase(), PASSWORD);

        assertThat(login).hasStatusOk();
        assertThat(login).bodyJson().extractingPath("$.email").isEqualTo(email);
        String token = JsonPath.read(login.getResponse().getContentAsString(), "$.token");
        Instant expiresAt = Instant.parse(JsonPath.read(login.getResponse().getContentAsString(), "$.expiresAt"));
        assertThat(expiresAt).isAfter(Instant.now());

        MvcTestResult contracts = mvc.get().uri("/api/contracts").header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
        assertThat(contracts).hasStatusOk();
        assertThat(contracts).bodyJson().extractingPath("$[*].title").asArray().containsExactly("Contrat");
    }

    @Test
    void wrongPasswordAndUnknownEmailGetTheSame401() {
        for (MvcTestResult res : new MvcTestResult[] {login(email, "wrong-pass"), login("nobody@test.local", PASSWORD)}) {
            assertProblem(res, HttpStatus.UNAUTHORIZED);
            assertThat(res).bodyJson().extractingPath("$.detail").isEqualTo("E-mail ou mot de passe incorrect.");
        }
    }

    @Test
    void blankCredentialsAreRejectedBeforeAuthentication() {
        assertProblem(login("", ""), HttpStatus.BAD_REQUEST);
    }

    @Test
    void missingOrForgedTokenIs401() throws Exception {
        assertProblem(mvc.get().uri("/api/contracts").exchange(), HttpStatus.UNAUTHORIZED);

        String token = JsonPath.read(login(email, PASSWORD).getResponse().getContentAsString(), "$.token");
        String[] parts = token.split("\\.");
        // payload swapped for another organization, signature kept: must not verify
        String forgedPayload = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(
                ("{\"sub\":\"" + UUID.randomUUID() + "\",\"org\":\"" + UUID.randomUUID() + "\",\"exp\":9999999999}").getBytes());
        String forged = parts[0] + "." + forgedPayload + "." + parts[2];
        assertProblem(mvc.get().uri("/api/contracts").header(HttpHeaders.AUTHORIZATION, "Bearer " + forged).exchange(),
                HttpStatus.UNAUTHORIZED);
    }

    @Test
    void registerCreatesANewOrganizationAndLogsIn() throws Exception {
        String newEmail = "New-" + UUID.randomUUID() + "@Test.local";
        String orgName = "Cabinet " + UUID.randomUUID();

        MvcTestResult res = register(newEmail, NEW_PASSWORD, "  " + orgName + " ");

        assertThat(res).hasStatus(HttpStatus.CREATED);
        assertThat(res).bodyJson().extractingPath("$.email").isEqualTo(newEmail.toLowerCase());
        String token = JsonPath.read(res.getResponse().getContentAsString(), "$.token");
        // the new organization is empty: the seeded one's contract stays invisible
        MvcTestResult contracts = mvc.get().uri("/api/contracts").header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
        assertThat(contracts).hasStatusOk();
        assertThat(contracts).bodyJson().extractingPath("$").asArray().isEmpty();

        var row = jdbc.queryForMap("select o.name, u.password_hash from users u join organizations o on o.id = u.organization_id "
                + "where u.email = ?", newEmail.toLowerCase());
        assertThat(row.get("name")).isEqualTo(orgName);
        assertThat((String) row.get("password_hash")).startsWith("{bcrypt}");
        assertThat(login(newEmail, NEW_PASSWORD)).hasStatusOk();

        // the new organization starts with every default risk rule, enabled, like any other account
        String rulesOfNewOrg = "select code, title, description, severity from risk_rules r join users u on u.organization_id = r.organization_id "
                + "where u.email = ? and r.enabled order by code";
        assertThat(jdbc.queryForList(rulesOfNewOrg, newEmail.toLowerCase()))
                .isNotEmpty()
                .isEqualTo(jdbc.queryForList("select code, title, description, severity from default_risk_rules order by code"));
    }

    @Test
    void registerIgnoresAnOrganizationOrRoleSentByTheClient() {
        String newEmail = "intruder-" + UUID.randomUUID() + "@test.local";
        MvcTestResult res = mvc.post().uri("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + newEmail + "\",\"password\":\"" + NEW_PASSWORD + "\",\"organizationName\":\"Mine\","
                        + "\"organizationId\":\"" + orgId + "\",\"role\":\"ADMIN\"}").exchange();

        assertThat(res).hasStatus(HttpStatus.CREATED);
        UUID joined = jdbc.queryForObject("select organization_id from users where email = ?", UUID.class, newEmail);
        assertThat(joined).isNotEqualTo(orgId);
    }

    @Test
    void takenEmailIs409WhateverItsCaseAndCreatesNothing() {
        String orgName = "Dup " + UUID.randomUUID();

        MvcTestResult res = register(email.toUpperCase(), "another-password", orgName);

        assertProblem(res, HttpStatus.CONFLICT);
        assertThat(res).bodyJson().extractingPath("$.detail").isEqualTo("Un compte existe déjà pour cet e-mail.");
        assertThat(jdbc.queryForObject("select count(*) from organizations where name = ?", Integer.class, orgName)).isZero();
        assertThat(login(email, PASSWORD)).hasStatusOk();
    }

    @Test
    void invalidRegistrationIs400WithoutInternalDetails() throws Exception {
        String ok = "ok-" + UUID.randomUUID() + "@test.local";
        MvcTestResult[] invalid = {
                register("not-an-email", NEW_PASSWORD, "Org"),
                register(ok, "short-pw", "Org"),
                register(ok, NEW_PASSWORD, "   "),
                // 37 characters but 74 UTF-8 bytes: over the BCrypt limit
                register(ok, "é".repeat(37), "Org"),
        };
        for (MvcTestResult res : invalid) {
            assertProblem(res, HttpStatus.BAD_REQUEST);
            assertThat(res.getResponse().getContentAsString()).doesNotContain("Exception", "jakarta");
        }
        assertThat(jdbc.queryForObject("select count(*) from users where email = ?", Integer.class, ok)).isZero();
    }

    private MvcTestResult register(String email, String password, String organizationName) {
        return mvc.post().uri("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\",\"organizationName\":\"" + organizationName + "\"}")
                .exchange();
    }

    private MvcTestResult login(String email, String password) {
        return mvc.post().uri("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}").exchange();
    }

    private void assertProblem(MvcTestResult res, HttpStatus status) {
        assertThat(res).hasStatus(status).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.status").isEqualTo(status.value());
    }
}
