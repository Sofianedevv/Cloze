package com.cloze.analysis;

import com.cloze.contract.DeterministicEmbeddingModel;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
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

import java.util.Map;
import java.util.UUID;

import static com.cloze.security.BearerAuth.bearer;
import static org.assertj.core.api.Assertions.assertThat;

/** Risk rules API on the real database: CRUD, validation, limits, and tenancy on every endpoint. */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@Import({DeterministicEmbeddingModel.class, ScriptedChatModel.class})
class RiskRuleTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:pg17").asCompatibleSubstituteFor("postgres"));

    private static final String PASSWORD = "s3cret-pass";

    @Autowired MockMvcTester mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired PasswordEncoder encoder;

    // fresh tenants per test: no cleanup, no ordering between tests
    UUID orgA;
    String alice;
    String bob;
    UUID aliceRule;

    @BeforeEach
    void seed() {
        orgA = org();
        UUID orgB = org();
        alice = user(orgA, "alice");
        bob = user(orgB, "bob");
        aliceRule = rule(orgA, "UNLIMITED_LIABILITY", "CRITICAL");
        rule(orgA, "JURISDICTION", "LOW");
        rule(orgB, "BOB_ONLY", "HIGH");
    }

    @Test
    void listsOnlyTheOrganizationRulesByCode() {
        MvcTestResult res = mvc.get().uri("/api/risk-rules").with(bearer(alice, PASSWORD)).exchange();

        assertThat(res).hasStatusOk();
        assertThat(res).bodyJson().extractingPath("$[*].code").asArray().containsExactly("JURISDICTION", "UNLIMITED_LIABILITY");
        assertThat(res).bodyJson().extractingPath("$[1].severity").isEqualTo("CRITICAL");
        assertThat(res).bodyJson().extractingPath("$[1].enabled").isEqualTo(true);
    }

    @Test
    void createsAnEnabledRuleInTheCallerOrganization() throws Exception {
        MvcTestResult res = create(alice, """
                {"code": "TACIT_RENEWAL", "title": "  Reconduction tacite ", "description": "Renouvellement automatique.",
                 "severity": "MEDIUM", "organizationId": "%s"}""".formatted(UUID.randomUUID()));

        assertThat(res).hasStatus(HttpStatus.CREATED);
        String id = JsonPath.read(res.getResponse().getContentAsString(), "$.id");
        assertThat(res.getResponse().getHeader("Location")).isEqualTo("/api/risk-rules/" + id);
        assertThat(res).bodyJson().extractingPath("$.title").isEqualTo("Reconduction tacite");
        assertThat(res).bodyJson().extractingPath("$.enabled").isEqualTo(true);
        // the organization comes from the token, never from the body
        assertThat(jdbc.queryForObject("select organization_id from risk_rules where id = ?::uuid", UUID.class, id)).isEqualTo(orgA);
    }

    @Test
    void aCodeAlreadyUsedInTheOrganizationIs409ButFreeInAnother() {
        assertProblem(create(alice, body("UNLIMITED_LIABILITY")), HttpStatus.CONFLICT);
        assertThat(create(alice, body("UNLIMITED_LIABILITY"))).bodyJson().extractingPath("$.detail")
                .isEqualTo("Une règle de risque avec ce code existe déjà.");
        assertThat(create(bob, body("UNLIMITED_LIABILITY"))).hasStatus(HttpStatus.CREATED);
    }

    @Test
    void invalidRulesAre400() {
        assertProblem(create(alice, body("lowercase")), HttpStatus.BAD_REQUEST);
        assertThat(create(alice, body("lowercase"))).bodyJson().extractingPath("$.detail")
                .isEqualTo("Requête invalide : vérifiez les champs envoyés.");
        assertThat(create(alice, "{not json")).bodyJson().extractingPath("$.detail").isEqualTo("Le corps de la requête est illisible.");
        assertProblem(create(alice, body("X")), HttpStatus.BAD_REQUEST);
        assertProblem(create(alice, """
                {"code": "NO_SEVERITY", "title": "Titre", "description": "Description"}"""), HttpStatus.BAD_REQUEST);
        assertProblem(create(alice, """
                {"code": "BLANK_TITLE", "title": " ", "description": "Description", "severity": "LOW"}"""), HttpStatus.BAD_REQUEST);
        assertProblem(create(alice, """
                {"code": "BAD_SEVERITY", "title": "Titre", "description": "Description", "severity": "URGENT"}"""), HttpStatus.BAD_REQUEST);
        assertThat(ruleCount(orgA)).isEqualTo(2);
    }

    @Test
    void anOrganizationCannotGoOverTheRuleLimit() {
        for (int i = ruleCount(orgA); i < RiskRuleController.MAX_RULES; i++) {
            rule(orgA, "RULE_" + i, "LOW");
        }

        assertProblem(create(alice, body("ONE_TOO_MANY")), HttpStatus.CONFLICT);
        assertThat(ruleCount(orgA)).isEqualTo(RiskRuleController.MAX_RULES);
    }

    @Test
    void updatesEverythingButTheCode() {
        MvcTestResult res = update(alice, aliceRule, """
                {"code": "RENAMED", "title": "Plafond absent", "description": "Aucun plafond.", "severity": "HIGH", "enabled": false}""");

        assertThat(res).hasStatusOk();
        assertThat(res).bodyJson().extractingPath("$.code").isEqualTo("UNLIMITED_LIABILITY");
        Map<String, Object> row = jdbc.queryForMap("select * from risk_rules where id = ?", aliceRule);
        assertThat(row).containsEntry("code", "UNLIMITED_LIABILITY").containsEntry("title", "Plafond absent")
                .containsEntry("description", "Aucun plafond.").containsEntry("severity", "HIGH").containsEntry("enabled", false);
    }

    @Test
    void deletesARule() {
        assertThat(mvc.delete().uri("/api/risk-rules/{id}", aliceRule).with(bearer(alice, PASSWORD)).exchange())
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(ruleCount(orgA)).isEqualTo(1);
        assertProblem(mvc.delete().uri("/api/risk-rules/{id}", aliceRule).with(bearer(alice, PASSWORD)).exchange(), HttpStatus.NOT_FOUND);
    }

    @Test
    void anotherOrganizationGets404AndChangesNothing() {
        MvcTestResult list = mvc.get().uri("/api/risk-rules").with(bearer(bob, PASSWORD)).exchange();
        assertThat(list).bodyJson().extractingPath("$[*].code").asArray().containsExactly("BOB_ONLY");

        assertProblem(update(bob, aliceRule, body("IGNORED").replace("}", ", \"enabled\": false}")), HttpStatus.NOT_FOUND);
        assertProblem(mvc.delete().uri("/api/risk-rules/{id}", aliceRule).with(bearer(bob, PASSWORD)).exchange(), HttpStatus.NOT_FOUND);
        // same answer as a rule that does not exist
        assertProblem(mvc.delete().uri("/api/risk-rules/{id}", UUID.randomUUID()).with(bearer(bob, PASSWORD)).exchange(), HttpStatus.NOT_FOUND);

        Map<String, Object> row = jdbc.queryForMap("select * from risk_rules where id = ?", aliceRule);
        assertThat(row).containsEntry("enabled", true).containsEntry("severity", "CRITICAL");
    }

    @Test
    void missingCredentialsAreUnauthorized() {
        assertProblem(mvc.get().uri("/api/risk-rules").exchange(), HttpStatus.UNAUTHORIZED);
    }

    private static String body(String code) {
        return """
                {"code": "%s", "title": "Titre", "description": "Description", "severity": "LOW"}""".formatted(code);
    }

    private MvcTestResult create(String email, String json) {
        return mvc.post().uri("/api/risk-rules").contentType(MediaType.APPLICATION_JSON).content(json)
                .with(bearer(email, PASSWORD)).exchange();
    }

    private MvcTestResult update(String email, UUID id, String json) {
        return mvc.put().uri("/api/risk-rules/{id}", id).contentType(MediaType.APPLICATION_JSON).content(json)
                .with(bearer(email, PASSWORD)).exchange();
    }

    private void assertProblem(MvcTestResult res, HttpStatus status) {
        assertThat(res).hasStatus(status).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.status").isEqualTo(status.value());
    }

    private int ruleCount(UUID orgId) {
        return jdbc.queryForObject("select count(*) from risk_rules where organization_id = ?", Integer.class, orgId);
    }

    private UUID org() {
        return jdbc.queryForObject("insert into organizations (name) values ('Org') returning id", UUID.class);
    }

    private String user(UUID orgId, String name) {
        String email = name + "-" + UUID.randomUUID() + "@test.local";
        jdbc.update("insert into users (organization_id, email, password_hash) values (?, ?, ?)", orgId, email, encoder.encode(PASSWORD));
        return email;
    }

    private UUID rule(UUID orgId, String code, String severity) {
        return jdbc.queryForObject("""
                        insert into risk_rules (organization_id, code, title, description, severity)
                        values (?, ?, ?, ?, ?) returning id""",
                UUID.class, orgId, code, "Règle " + code, "Description de " + code, severity);
    }
}
