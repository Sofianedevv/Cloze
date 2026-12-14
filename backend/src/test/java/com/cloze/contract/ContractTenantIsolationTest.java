package com.cloze.contract;

import com.cloze.analysis.ScriptedChatModel;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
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

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;

@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@Import({DeterministicEmbeddingModel.class, ScriptedChatModel.class})
class ContractTenantIsolationTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:pg17").asCompatibleSubstituteFor("postgres"));

    private static final String PASSWORD = "s3cret-pass";

    @Autowired MockMvcTester mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired PasswordEncoder encoder;

    // fresh tenants per test: no cleanup, no ordering between tests
    String alice;
    String bob;
    UUID aliceContract;
    UUID bobContract;

    @BeforeEach
    void seed() {
        UUID orgA = org("Org A");
        UUID orgB = org("Org B");
        alice = "alice-" + UUID.randomUUID() + "@a.test";
        bob = "bob-" + UUID.randomUUID() + "@b.test";
        aliceContract = contract(orgA, user(orgA, alice), "Contrat A");
        bobContract = contract(orgB, user(orgB, bob), "Contrat B");
        chunk(aliceContract, orgA, 0, "Clause de confidentialité A");
        chunk(bobContract, orgB, 0, "Clause de résiliation B");
    }

    @Test
    void listReturnsOnlyOwnOrganizationContracts() {
        MvcTestResult res = mvc.get().uri("/api/contracts").with(httpBasic(alice, PASSWORD)).exchange();

        assertThat(res).hasStatusOk();
        assertThat(res).bodyJson().extractingPath("$[*].id").asArray().containsExactly(aliceContract.toString());
    }

    @Test
    void ownContractAndChunksAreReadable() {
        assertThat(mvc.get().uri("/api/contracts/{id}", aliceContract).with(httpBasic(alice, PASSWORD)))
                .hasStatusOk()
                .bodyJson().extractingPath("$.status").isEqualTo("UPLOADED");
        assertThat(mvc.get().uri("/api/contracts/{id}/chunks", aliceContract).with(httpBasic(alice, PASSWORD)))
                .hasStatusOk()
                .bodyJson().extractingPath("$.content[0].content").isEqualTo("Clause de confidentialité A");
    }

    @Test
    void otherOrganizationContractIsNotFound() {
        assertProblem(mvc.get().uri("/api/contracts/{id}", bobContract).with(httpBasic(alice, PASSWORD)).exchange(),
                HttpStatus.NOT_FOUND);
    }

    @Test
    void otherOrganizationChunksAreNotFound() {
        assertProblem(mvc.get().uri("/api/contracts/{id}/chunks", bobContract).with(httpBasic(alice, PASSWORD)).exchange(),
                HttpStatus.NOT_FOUND);
    }

    @Test
    void otherOrganizationContractCannotBeDeleted() {
        assertProblem(mvc.delete().uri("/api/contracts/{id}", bobContract).with(httpBasic(alice, PASSWORD)).exchange(),
                HttpStatus.NOT_FOUND);
        assertThat(count("contracts", bobContract)).isEqualTo(1);
    }

    @Test
    void ownContractIsDeletedWithItsChunks() {
        assertThat(mvc.delete().uri("/api/contracts/{id}", aliceContract).with(httpBasic(alice, PASSWORD)))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(count("contracts", aliceContract)).isZero();
        assertThat(jdbc.queryForObject("select count(*) from contract_chunks where contract_id = ?", Integer.class, aliceContract)).isZero();
    }

    @Test
    void missingCredentialsAreUnauthorized() {
        assertProblem(mvc.get().uri("/api/contracts").exchange(), HttpStatus.UNAUTHORIZED);
    }

    @Test
    void wrongPasswordIsUnauthorized() {
        assertProblem(mvc.get().uri("/api/contracts").with(httpBasic(alice, "wrong")).exchange(), HttpStatus.UNAUTHORIZED);
    }

    @Test
    void malformedIdIsBadRequest() {
        assertProblem(mvc.get().uri("/api/contracts/not-a-uuid").with(httpBasic(alice, PASSWORD)).exchange(),
                HttpStatus.BAD_REQUEST);
    }

    @Test
    void chunkCannotReferenceContractOfAnotherOrganization() {
        UUID orgA = jdbc.queryForObject("select organization_id from contracts where id = ?", UUID.class, aliceContract);
        assertThat(catchThrowable(() -> chunk(bobContract, orgA, 1, "intrus")))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    private void assertProblem(MvcTestResult res, HttpStatus status) {
        assertThat(res).hasStatus(status).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.status").isEqualTo(status.value());
    }

    private UUID org(String name) {
        return jdbc.queryForObject("insert into organizations (name) values (?) returning id", UUID.class, name);
    }

    private UUID user(UUID orgId, String email) {
        return jdbc.queryForObject("insert into users (organization_id, email, password_hash) values (?, ?, ?) returning id",
                UUID.class, orgId, email, encoder.encode(PASSWORD));
    }

    private UUID contract(UUID orgId, UUID userId, String title) {
        return jdbc.queryForObject("insert into contracts (organization_id, uploaded_by, title, file_name) values (?, ?, ?, ?) returning id",
                UUID.class, orgId, userId, title, title + ".pdf");
    }

    private void chunk(UUID contractId, UUID orgId, int index, String content) {
        jdbc.update("insert into contract_chunks (contract_id, organization_id, chunk_index, content) values (?, ?, ?, ?)",
                contractId, orgId, index, content);
    }

    private int count(String table, UUID id) {
        return jdbc.queryForObject("select count(*) from " + table + " where id = ?", Integer.class, id);
    }
}
