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
            assertThat(res).bodyJson().extractingPath("$.detail").isEqualTo("Invalid email or password");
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

    private MvcTestResult login(String email, String password) {
        return mvc.post().uri("/api/auth/login").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}").exchange();
    }

    private void assertProblem(MvcTestResult res, HttpStatus status) {
        assertThat(res).hasStatus(status).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.status").isEqualTo(status.value());
    }
}
