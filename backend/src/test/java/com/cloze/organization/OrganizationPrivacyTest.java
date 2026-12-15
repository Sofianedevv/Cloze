package com.cloze.organization;

import com.cloze.analysis.ScriptedChatModel;
import com.cloze.contract.ContractRetentionPurge;
import com.cloze.contract.DeterministicEmbeddingModel;
import com.cloze.security.TokenService;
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

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import static com.cloze.security.BearerAuth.bearer;
import static org.assertj.core.api.Assertions.assertThat;

/** Retention setting and purge, erasure of an organization or an account, on the real database; tenancy on each endpoint. */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@Import({DeterministicEmbeddingModel.class, ScriptedChatModel.class})
class OrganizationPrivacyTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:pg17").asCompatibleSubstituteFor("postgres"));

    private static final String PASSWORD = "s3cret-pass";

    @Autowired MockMvcTester mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired PasswordEncoder encoder;
    @Autowired TokenService tokens;
    @Autowired ContractRetentionPurge purge;

    // fresh tenants per test: no cleanup, no ordering between tests
    UUID orgA;
    UUID orgB;
    UUID aliceId;
    String alice;
    String bob;

    @BeforeEach
    void seed() {
        orgA = org("Cabinet Alpha");
        orgB = org("Studio Beta");
        alice = "alice-" + UUID.randomUUID() + "@test.local";
        aliceId = user(orgA, alice);
        bob = "bob-" + UUID.randomUUID() + "@test.local";
        user(orgB, bob);
    }

    @Test
    void readsTheCallerOrganizationWithTheDefaultRetention() {
        MvcTestResult res = mvc.get().uri("/api/organization").with(bearer(alice, PASSWORD)).exchange();

        assertThat(res).hasStatusOk();
        assertThat(res).bodyJson().extractingPath("$.name").isEqualTo("Cabinet Alpha");
        assertThat(res).bodyJson().extractingPath("$.retentionDays").isEqualTo(365);
    }

    @Test
    void retentionIsBoundedAndChangesOnlyTheCallerOrganization() {
        assertThat(setRetention(alice, "{\"retentionDays\": 29}")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(setRetention(alice, "{\"retentionDays\": 3651}")).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(setRetention(alice, "{}")).hasStatus(HttpStatus.BAD_REQUEST);

        MvcTestResult res = setRetention(alice, "{\"retentionDays\": 90, \"organizationId\": \"%s\"}".formatted(orgB));

        assertThat(res).hasStatusOk();
        assertThat(res).bodyJson().extractingPath("$.retentionDays").isEqualTo(90);
        assertThat(retentionDays(orgA)).isEqualTo(90);
        // the organization comes from the token, never from the body
        assertThat(retentionDays(orgB)).isEqualTo(365);
    }

    @Test
    void contractsShowTheirExpiryFromTheOrganizationRetention() {
        Instant uploaded = Instant.parse("2026-01-10T09:00:00Z");
        UUID contract = contract(orgA, aliceId, uploaded);
        jdbc.update("update organizations set retention_days = 30 where id = ?", orgA);

        MvcTestResult res = mvc.get().uri("/api/contracts/{id}", contract).with(bearer(alice, PASSWORD)).exchange();

        assertThat(res).hasStatusOk();
        assertThat(res).bodyJson().extractingPath("$.expiresAt").isEqualTo(uploaded.plus(Duration.ofDays(30)).toString());
        assertThat(mvc.get().uri("/api/contracts").with(bearer(alice, PASSWORD)).exchange())
                .bodyJson().extractingPath("$[0].expiresAt").isEqualTo(uploaded.plus(Duration.ofDays(30)).toString());
    }

    @Test
    void purgeDeletesExpiredContractsWithEverythingAttachedAndNothingElse() {
        jdbc.update("update organizations set retention_days = 30 where id = ?", orgA);
        UUID bobId = jdbc.queryForObject("select id from users where organization_id = ?", UUID.class, orgB);
        UUID expired = contract(orgA, aliceId, Instant.now().minus(Duration.ofDays(31)));
        UUID recent = contract(orgA, aliceId, Instant.now().minus(Duration.ofDays(29)));
        // same age, but organization B keeps its contracts 365 days
        UUID keptByB = contract(orgB, bobId, Instant.now().minus(Duration.ofDays(31)));
        usage(orgA);

        assertThat(purge.purgeExpired()).isEqualTo(1);

        assertThat(contractRows(expired)).isZero();
        assertThat(count("select count(*) from contract_chunks where contract_id = ?", expired)).isZero();
        assertThat(count("select count(*) from contract_files where contract_id = ?", expired)).isZero();
        assertThat(count("select count(*) from analysis_runs where contract_id = ?", expired)).isZero();
        assertThat(contractRows(recent)).isOne();
        assertThat(count("select count(*) from contract_chunks where contract_id = ?", recent)).isOne();
        assertThat(contractRows(keptByB)).isOne();
        // counters only, no document data: kept for the hourly quota
        assertThat(count("select count(*) from organization_llm_usage where organization_id = ?", orgA)).isOne();
    }

    @Test
    void deletingTheOrganizationErasesAllItsDataAndKeepsTheOtherOne() {
        UUID contract = contract(orgA, aliceId, Instant.now());
        UUID bobContract = contract(orgB, jdbc.queryForObject("select id from users where organization_id = ?", UUID.class, orgB), Instant.now());
        rule(orgA);
        rule(orgB);
        usage(orgA);
        String token = token(alice);

        MvcTestResult res = deleteOrganization(token, PASSWORD, "  Cabinet Alpha ");

        assertThat(res).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(count("select count(*) from organizations where id = ?", orgA)).isZero();
        for (String table : new String[] {"users", "contracts", "contract_chunks", "contract_files", "analysis_runs", "risk_rules",
                "organization_llm_usage"}) {
            assertThat(count("select count(*) from " + table + " where organization_id = ?", orgA)).as(table).isZero();
        }
        assertThat(contractRows(contract)).isZero();
        assertThat(contractRows(bobContract)).isOne();
        assertThat(count("select count(*) from risk_rules where organization_id = ?", orgB)).isOne();
        assertThat(count("select count(*) from users where organization_id = ?", orgB)).isOne();
        // the token outlives the account: it is refused from now on
        assertThat(mvc.get().uri("/api/contracts").header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void aWrongPasswordOrNameDeletesNothing() {
        UUID contract = contract(orgA, aliceId, Instant.now());
        String token = token(alice);

        MvcTestResult wrongPassword = deleteOrganization(token, "not-the-password", "Cabinet Alpha");
        assertThat(wrongPassword).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(wrongPassword).bodyJson().extractingPath("$.detail").isEqualTo("Mot de passe incorrect.");
        MvcTestResult wrongName = deleteOrganization(token, PASSWORD, "cabinet alpha");
        assertThat(wrongName).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(wrongName).bodyJson().extractingPath("$.detail").isEqualTo("Le nom saisi ne correspond pas à celui de l'organisation.");
        assertThat(deleteAccount(token, "not-the-password")).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(deleteOrganization(token, "", "")).hasStatus(HttpStatus.BAD_REQUEST);

        assertThat(contractRows(contract)).isOne();
        assertThat(count("select count(*) from users where id = ?", aliceId)).isOne();
    }

    @Test
    void passwordGuessesStopAtTheHourlyQuota() {
        jdbc.update("insert into organization_llm_usage (organization_id, window_start, requests) values (?, date_trunc('hour', now()), 60)", orgA);

        assertThat(deleteAccount(token(alice), PASSWORD)).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(count("select count(*) from users where id = ?", aliceId)).isOne();
    }

    @Test
    void aRefusedAttemptStillCountsInTheQuota() {
        String token = token(alice);
        deleteAccount(token, "not-the-password");
        deleteOrganization(token, PASSWORD, "wrong name");

        assertThat(count("select coalesce(sum(requests), 0) from organization_llm_usage where organization_id = ?", orgA)).isEqualTo(2);
    }

    @Test
    void anotherOrganizationCannotBeErasedEvenWithItsName() {
        UUID contract = contract(orgA, aliceId, Instant.now());

        // bob types alice's organization name: only his own organization is ever addressed, and its name does not match
        assertThat(deleteOrganization(token(bob), PASSWORD, "Cabinet Alpha")).hasStatus(HttpStatus.BAD_REQUEST);

        assertThat(contractRows(contract)).isOne();
        assertThat(count("select count(*) from organizations where id in (?, ?)", orgA, orgB)).isEqualTo(2);
    }

    @Test
    void theLastMemberDeletingTheirAccountTakesTheOrganizationWithThem() {
        UUID contract = contract(orgA, aliceId, Instant.now());

        assertThat(deleteAccount(token(alice), PASSWORD)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(count("select count(*) from users where id = ?", aliceId)).isZero();
        assertThat(count("select count(*) from organizations where id = ?", orgA)).isZero();
        assertThat(contractRows(contract)).isZero();
        assertThat(count("select count(*) from organizations where id = ?", orgB)).isOne();
    }

    @Test
    void anAccountWithOtherMembersLeftIsNotDeletedAlone() {
        user(orgA, "carol-" + UUID.randomUUID() + "@test.local");

        MvcTestResult res = deleteAccount(token(alice), PASSWORD);

        assertThat(res).hasStatus(HttpStatus.CONFLICT);
        assertThat(count("select count(*) from users where organization_id = ?", orgA)).isEqualTo(2);
    }

    @Test
    void everyEndpointRequiresAuthentication() {
        assertThat(mvc.get().uri("/api/organization").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.put().uri("/api/organization/retention").contentType(MediaType.APPLICATION_JSON)
                .content("{\"retentionDays\": 90}").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri("/api/organization/deletion").contentType(MediaType.APPLICATION_JSON)
                .content("{\"password\": \"x\", \"organizationName\": \"x\"}").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri("/api/account/deletion").contentType(MediaType.APPLICATION_JSON)
                .content("{\"password\": \"x\"}").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    private MvcTestResult setRetention(String email, String json) {
        return mvc.put().uri("/api/organization/retention").contentType(MediaType.APPLICATION_JSON).content(json)
                .with(bearer(email, PASSWORD)).exchange();
    }

    private MvcTestResult deleteOrganization(String token, String password, String name) {
        return mvc.post().uri("/api/organization/deletion").contentType(MediaType.APPLICATION_JSON)
                .content("{\"password\": \"%s\", \"organizationName\": \"%s\"}".formatted(password, name))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private MvcTestResult deleteAccount(String token, String password) {
        return mvc.post().uri("/api/account/deletion").contentType(MediaType.APPLICATION_JSON)
                .content("{\"password\": \"%s\"}".formatted(password))
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + token).exchange();
    }

    private String token(String email) {
        return tokens.login(email, PASSWORD).token();
    }

    private UUID org(String name) {
        return jdbc.queryForObject("insert into organizations (name) values (?) returning id", UUID.class, name);
    }

    private UUID user(UUID orgId, String email) {
        return jdbc.queryForObject("insert into users (organization_id, email, password_hash) values (?, ?, ?) returning id",
                UUID.class, orgId, email, encoder.encode(PASSWORD));
    }

    /** A READY contract with its file, one embedded chunk and one completed run. */
    private UUID contract(UUID orgId, UUID uploader, Instant createdAt) {
        UUID id = jdbc.queryForObject("""
                        insert into contracts (organization_id, uploaded_by, title, file_name, status, created_at)
                        values (?, ?, 'Contrat', 'contrat.pdf', 'READY', ?) returning id""",
                UUID.class, orgId, uploader, java.sql.Timestamp.from(createdAt));
        jdbc.update("insert into contract_files (contract_id, organization_id, content) values (?, ?, ?)", id, orgId, new byte[] {1});
        jdbc.update("""
                insert into contract_chunks (contract_id, organization_id, chunk_index, content, embedding)
                values (?, ?, 0, 'Article 1', array_fill(0.1::real, array[1536])::vector)""", id, orgId);
        jdbc.update("insert into analysis_runs (contract_id, organization_id, model) values (?, ?, 'test-model')", id, orgId);
        return id;
    }

    private void rule(UUID orgId) {
        jdbc.update("insert into risk_rules (organization_id, code, title, description, severity) values (?, 'R', 'R', 'R', 'LOW')", orgId);
    }

    private void usage(UUID orgId) {
        jdbc.update("insert into organization_llm_usage (organization_id, window_start, requests) values (?, date_trunc('hour', now()), 1)", orgId);
    }

    private int retentionDays(UUID orgId) {
        return jdbc.queryForObject("select retention_days from organizations where id = ?", Integer.class, orgId);
    }

    private int contractRows(UUID id) {
        return count("select count(*) from contracts where id = ?", id);
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }
}
