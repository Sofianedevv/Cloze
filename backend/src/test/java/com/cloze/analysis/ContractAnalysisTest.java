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

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static com.cloze.security.BearerAuth.bearer;

/** Structured analysis end to end on the real database: repair loop, grounding, metrics, quota, tenancy. Only the AI clients are doubles. */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@Import({DeterministicEmbeddingModel.class, ScriptedChatModel.class})
class ContractAnalysisTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:pg17").asCompatibleSubstituteFor("postgres"));

    private static final String PASSWORD = "s3cret-pass";
    private static final String PARTIES = "Article 1 - Parties. Le présent contrat est conclu entre la société Alpha SAS et la société Beta SARL.";
    private static final String TERMINATION = "Article 5 - Résiliation. Chaque partie peut résilier le contrat avec un préavis de trois mois.";
    private static final String PENALTIES = "Article 7 - Pénalités. En cas de retard de livraison, une pénalité de 1 % du prix par jour de retard est due, sans plafond.";

    @Autowired MockMvcTester mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired PasswordEncoder encoder;
    @Autowired ScriptedChatModel chatModel;
    @Autowired AnalysisProperties properties;

    // fresh tenants per test: no cleanup, no ordering between tests
    UUID orgA;
    String alice;
    String bob;
    UUID aliceContract;
    UUID bobContract;
    UUID partiesChunk;
    UUID terminationChunk;
    UUID penaltiesChunk;
    UUID bobChunk;
    // in Alice's chunk text, so it reaches the prompt: scripts the model replies of this test only
    String marker;

    @BeforeEach
    void seed() {
        orgA = org();
        UUID orgB = org();
        alice = user(orgA, "alice");
        bob = user(orgB, "bob");
        marker = "MARKER" + UUID.randomUUID().toString().replace("-", "");
        aliceContract = contract(orgA, alice, "READY");
        partiesChunk = chunk(aliceContract, orgA, 0, 1, PARTIES + " " + marker);
        terminationChunk = chunk(aliceContract, orgA, 1, 2, TERMINATION);
        penaltiesChunk = chunk(aliceContract, orgA, 2, 3, PENALTIES);
        rule(orgA, "UNCAPPED_PENALTY", "HIGH", true);
        rule(orgA, "DISABLED_RULE", "LOW", false);
        bobContract = contract(orgB, bob, "READY");
        bobChunk = chunk(bobContract, orgB, 0, 1, "Livraison sous 30 jours. SECRET-BOB");
        rule(orgB, "BOB_RULE", "CRITICAL", true);
    }

    @Test
    void validAnalysisIsGroundedRecordedAndReturned() throws Exception {
        chatModel.script(marker, validReply());

        MvcTestResult res = analyze(alice, aliceContract);

        assertThat(res).hasStatusOk().hasContentTypeCompatibleWith(MediaType.APPLICATION_JSON);
        var json = assertThat(res).bodyJson();
        // case, spacing and punctuation differ from the chunk: still an exact match once normalized
        json.extractingPath("$.summary.parties[0].citation.verificationStatus").isEqualTo("VERIFIED");
        json.extractingPath("$.summary.parties[0].citation.similarityScore").isEqualTo(1.0);
        // the model's page number is replaced by the stored one
        json.extractingPath("$.summary.parties[0].citation.pageNumber").isEqualTo(1);
        // "3" for "trois": 11 words of 12
        json.extractingPath("$.summary.termination[0].citation.verificationStatus").isEqualTo("VERIFIED");
        json.extractingPath("$.summary.termination[0].citation.similarityScore").isEqualTo(11.0 / 12);
        json.extractingPath("$.summary.termination[0].citation.pageNumber").isEqualTo(2);
        // not in the cited chunk
        json.extractingPath("$.summary.amounts[0].citation.verificationStatus").isEqualTo("UNVERIFIED");
        // a real chunk of another organization is never read: unverified, no page
        json.extractingPath("$.summary.deadlines[0].citation.verificationStatus").isEqualTo("UNVERIFIED");
        json.extractingPath("$.summary.deadlines[0].citation.similarityScore").isEqualTo(0.0);
        json.extractingPath("$.summary.deadlines[0].citation.pageNumber").isNull();
        json.extractingPath("$.summary.intellectualProperty").asArray().isEmpty();
        // severity comes from the organization's rule; the model's out-of-schema "Élevée" (and "PENDING") cost no repair
        json.extractingPath("$.risks[0].ruleCode").isEqualTo("UNCAPPED_PENALTY");
        json.extractingPath("$.risks[0].severity").isEqualTo("HIGH");
        json.extractingPath("$.risks[0].citation.verificationStatus").isEqualTo("VERIFIED");
        json.extractingPath("$.attempts").isEqualTo(1);
        json.extractingPath("$.promptTokens").isEqualTo(ScriptedChatModel.PROMPT_TOKENS);
        json.extractingPath("$.completionTokens").isEqualTo(ScriptedChatModel.COMPLETION_TOKENS);
        json.extractingPath("$.estimatedCostUsd").isEqualTo(0.00096);

        String prompt = promptsWithMarker().getFirst();
        assertThat(prompt).contains(partiesChunk.toString(), TERMINATION, PENALTIES, "UNCAPPED_PENALTY", "intellectualProperty")
                .doesNotContain("DISABLED_RULE", "BOB_RULE", "SECRET-BOB");

        Map<String, Object> run = jdbc.queryForMap("select * from analysis_runs where id = ?",
                UUID.fromString(com.jayway.jsonpath.JsonPath.read(res.getResponse().getContentAsString(), "$.runId")));
        assertThat(run).containsEntry("contract_id", aliceContract)
                .containsEntry("organization_id", orgA)
                .containsEntry("kind", "ANALYSIS")
                .containsEntry("outcome", "COMPLETED")
                .containsEntry("attempts", 1)
                .containsEntry("model", ScriptedChatModel.MODEL)
                .containsEntry("prompt_tokens", ScriptedChatModel.PROMPT_TOKENS)
                .containsEntry("completion_tokens", ScriptedChatModel.COMPLETION_TOKENS);
        assertThat((BigDecimal) run.get("estimated_cost")).isEqualByComparingTo("0.000960");
        assertThat(usedRequests(orgA)).isEqualTo(1);
    }

    @Test
    void signedUpAccountGetsRisksFromTheDefaultRules() {
        String email = "signup-" + UUID.randomUUID() + "@test.local";
        String password = "a-longer-s3cret-pass";
        assertThat(mvc.post().uri("/api/auth/register").contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"" + email + "\",\"password\":\"" + password + "\",\"organizationName\":\"Cabinet\"}")
                .exchange()).hasStatus(HttpStatus.CREATED);
        UUID org = jdbc.queryForObject("select organization_id from users where email = ?", UUID.class, email);
        UUID contract = contract(org, email, "READY");
        String signUpMarker = "MARKER" + UUID.randomUUID().toString().replace("-", "");
        chunk(contract, org, 0, 1, PENALTIES + " " + signUpMarker);
        chatModel.script(signUpMarker, validReply().replace("\"UNCAPPED_PENALTY\"", "\"LATE_PENALTIES\""));

        MvcTestResult res = mvc.post().uri("/api/contracts/{id}/analysis", contract).with(bearer(email, password)).exchange();

        assertThat(res).hasStatusOk();
        assertThat(res).bodyJson().extractingPath("$.risks[0].ruleCode").isEqualTo("LATE_PENALTIES");
        assertThat(res).bodyJson().extractingPath("$.risks[0].severity").isEqualTo("HIGH");
        assertThat(res).bodyJson().extractingPath("$.attempts").isEqualTo(1);
        assertThat(chatModel.prompts().stream().filter(p -> p.contains(signUpMarker)).findFirst().orElseThrow())
                .contains("UNLIMITED_LIABILITY", "LATE_PENALTIES", "JURISDICTION")
                .doesNotContain("(aucune règle)");
    }

    @Test
    void invalidOutputsAreSentBackWithTheirErrorsUntilValid() {
        String missingPartiesAndUnknownRule = validReply()
                .replace("\"parties\"", "\"partiesTypo\"")
                .replace("\"UNCAPPED_PENALTY\"", "\"DISABLED_RULE\"");
        chatModel.script(marker, "Voici l'analyse demandée : {pas du json", missingPartiesAndUnknownRule, validReply());

        MvcTestResult res = analyze(alice, aliceContract);

        assertThat(res).hasStatusOk();
        assertThat(res).bodyJson().extractingPath("$.attempts").isEqualTo(3);
        assertThat(res).bodyJson().extractingPath("$.promptTokens").isEqualTo(3 * ScriptedChatModel.PROMPT_TOKENS);
        var prompts = promptsWithMarker();
        assertThat(prompts).hasSize(3);
        assertThat(prompts.get(1)).contains("Ta réponse précédente est invalide", "JSON illisible", "{pas du json");
        assertThat(prompts.get(2)).contains("summary.parties", "« DISABLED_RULE » n'est pas une règle fournie",
                "Codes de règle autorisés : UNCAPPED_PENALTY");
        assertThat(jdbc.queryForObject("select attempts from analysis_runs where contract_id = ? and outcome = 'COMPLETED'",
                Integer.class, aliceContract)).isEqualTo(3);
    }

    @Test
    void repairMessageReportsAtMostTwentyErrorsAndTheAllowedCodesOnce() {
        // citations without pageNumber / verificationStatus / similarityScore: ignored fields, not errors
        String risk = "{\"ruleCode\": \"NOPE\", \"severity\": \"LOW\", \"explanation\": \"x\", \"citation\": "
                + "{\"chunkId\": \"" + penaltiesChunk + "\", \"quote\": \"sans plafond\"}}";
        String thirtyUnknownRules = validReply().replaceFirst("(?s)\"risks\": \\[.*]\\s*}",
                java.util.regex.Matcher.quoteReplacement("\"risks\": [" + String.join(",", java.util.Collections.nCopies(30, risk)) + "]}"));
        chatModel.script(marker, thirtyUnknownRules, validReply());

        assertThat(analyze(alice, aliceContract)).hasStatusOk();

        String repair = promptsWithMarker().get(1);
        assertThat(repair.split("n'est pas une règle fournie", -1)).hasSize(21);
        assertThat(repair).contains("… et 10 autres erreurs");
        assertThat(repair.split("Codes de règle autorisés", -1)).hasSize(2);
    }

    @Test
    void outputStillInvalidAfterMaxAttemptsIsBadGatewayAndRecorded() {
        String[] replies = new String[properties.maxAttempts()];
        java.util.Arrays.fill(replies, "{}");
        chatModel.script(marker, replies);

        MvcTestResult res = analyze(alice, aliceContract);

        assertThat(res).hasStatus(HttpStatus.BAD_GATEWAY).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.detail").asString()
                .isEqualTo("Le modèle de langage n’a pas produit d’analyse valide après " + properties.maxAttempts()
                        + " tentatives. Réessayez plus tard.");
        assertThat(promptsWithMarker()).hasSize(properties.maxAttempts());
        Map<String, Object> run = jdbc.queryForMap("select * from analysis_runs where contract_id = ?", aliceContract);
        assertThat(run).containsEntry("outcome", "INVALID_OUTPUT")
                .containsEntry("attempts", properties.maxAttempts())
                .containsEntry("prompt_tokens", properties.maxAttempts() * ScriptedChatModel.PROMPT_TOKENS);
    }

    @Test
    void providerErrorIsBadGatewayWithoutRun() {
        chatModel.script(marker, ScriptedChatModel.PROVIDER_FAILURE);

        MvcTestResult res = analyze(alice, aliceContract);

        assertThat(res).hasStatus(HttpStatus.BAD_GATEWAY).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.detail").asString().contains("fournisseur du modèle de langage").doesNotContain("503");
        assertThat(runCount(aliceContract)).isZero();
    }

    @Test
    void providerErrorAfterAPaidAttemptRecordsTheTokensAlreadySpent() {
        chatModel.script(marker, "{}", ScriptedChatModel.PROVIDER_FAILURE);

        MvcTestResult res = analyze(alice, aliceContract);

        assertThat(res).hasStatus(HttpStatus.BAD_GATEWAY);
        assertThat(res).bodyJson().extractingPath("$.detail").asString().contains("fournisseur du modèle de langage");
        Map<String, Object> run = jdbc.queryForMap("select * from analysis_runs where contract_id = ?", aliceContract);
        // attempts = calls made, the failed one included; tokens = the one call that answered
        assertThat(run).containsEntry("outcome", "PROVIDER_ERROR")
                .containsEntry("attempts", 2)
                .containsEntry("prompt_tokens", ScriptedChatModel.PROMPT_TOKENS)
                .containsEntry("completion_tokens", ScriptedChatModel.COMPLETION_TOKENS);
        assertThat((BigDecimal) run.get("estimated_cost")).isEqualByComparingTo("0.000960");
    }

    @Test
    void latestCompletedAnalysisIsReadAgainWithoutModelCallNorQuota() throws Exception {
        assertThat(latest(alice, aliceContract)).hasStatus(HttpStatus.NO_CONTENT);
        // a valid analysis, then a re-run whose output stays invalid: the failed run must not hide the valid one
        String[] replies = new String[1 + properties.maxAttempts()];
        java.util.Arrays.fill(replies, "{}");
        replies[0] = validReply();
        chatModel.script(marker, replies);
        MvcTestResult first = analyze(alice, aliceContract);
        assertThat(first).hasStatusOk();
        assertThat(analyze(alice, aliceContract)).hasStatus(HttpStatus.BAD_GATEWAY);
        int prompts = promptsWithMarker().size();

        MvcTestResult saved = latest(alice, aliceContract);

        assertThat(saved).hasStatusOk().hasContentTypeCompatibleWith(MediaType.APPLICATION_JSON);
        String firstBody = first.getResponse().getContentAsString();
        String savedBody = saved.getResponse().getContentAsString();
        for (String path : List.of("$.runId", "$.createdAt", "$.summary", "$.risks", "$.attempts", "$.promptTokens",
                "$.completionTokens", "$.latencyMs")) {
            assertThat((Object) JsonPath.read(savedBody, path)).as(path).isEqualTo(JsonPath.read(firstBody, path));
        }
        assertThat(new BigDecimal(JsonPath.read(savedBody, "$.estimatedCostUsd").toString())).isEqualByComparingTo("0.00096");
        // the grounded values are kept, not recomputed
        assertThat(saved).bodyJson().extractingPath("$.risks[0].severity").isEqualTo("HIGH");
        assertThat(saved).bodyJson().extractingPath("$.summary.termination[0].citation.verificationStatus").isEqualTo("VERIFIED");
        assertThat(promptsWithMarker()).hasSize(prompts);
        assertThat(usedRequests(orgA)).isEqualTo(2);
    }

    @Test
    void otherOrganizationCannotReadTheSavedAnalysis() {
        chatModel.script(marker, validReply());
        assertThat(analyze(alice, aliceContract)).hasStatusOk();

        MvcTestResult res = latest(bob, aliceContract);

        assertThat(res).hasStatus(HttpStatus.NOT_FOUND).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.detail").isEqualTo("Contrat introuvable.");
        assertThat(latest(alice, UUID.randomUUID())).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void otherOrganizationContractIsNotFound() {
        MvcTestResult res = analyze(alice, bobContract);

        assertThat(res).hasStatus(HttpStatus.NOT_FOUND).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(chatModel.prompts()).noneMatch(p -> p.contains(bobChunk.toString()));
        assertThat(runCount(bobContract)).isZero();
        assertThat(usedRequests(orgA)).isZero();
    }

    @Test
    void missingContractIsNotFound() {
        assertThat(analyze(alice, UUID.randomUUID())).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void contractNotIndexedYetIsConflict() {
        assertThat(analyze(alice, contract(orgA, alice, "PROCESSING"))).hasStatus(HttpStatus.CONFLICT)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
    }

    @Test
    void contractTooLongForOnePromptIs422WithoutModelCall() {
        UUID longContract = contract(orgA, alice, "READY");
        String longMarker = "MARKER" + UUID.randomUUID().toString().replace("-", "");
        // three chunks of ~8,000 tokens each: past the test limit (20,000) only once put together
        for (int i = 0; i < 3; i++) {
            chunk(longContract, orgA, i, i + 1, (i == 0 ? longMarker + " " : "") + "clause ".repeat(8_000));
        }
        chatModel.script(longMarker, validReply());

        MvcTestResult res = analyze(alice, longContract);

        assertThat(res).hasStatus(HttpStatus.UNPROCESSABLE_CONTENT).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.detail").asString()
                .startsWith("Ce contrat est trop long pour une analyse complète : environ ")
                .contains("L’assistant Q&A reste disponible");
        assertThat(chatModel.prompts()).noneMatch(p -> p.contains(longMarker));
        // the quota is taken first: the loading and tokenizing work stays rate-limited
        assertThat(usedRequests(orgA)).isEqualTo(1);
        assertThat(runCount(longContract)).isZero();
        // a contract that fits is still analyzed
        chatModel.script(marker, validReply());
        assertThat(analyze(alice, aliceContract)).hasStatusOk();
    }

    @Test
    void organizationOverItsHourlyQuotaGetsTooManyRequestsWithoutModelCall() {
        jdbc.update("insert into organization_llm_usage (organization_id, window_start, requests) values (?, date_trunc('hour', now()), ?)",
                orgA, properties.orgRequestsPerHour());
        chatModel.script(marker, validReply());

        MvcTestResult analysis = analyze(alice, aliceContract);
        MvcTestResult question = mvc.post().uri("/api/contracts/{id}/ask/stream", aliceContract).with(bearer(alice, PASSWORD))
                .contentType(MediaType.APPLICATION_JSON).content("{\"question\":\"Quel est le préavis ?\"}").exchange();

        assertThat(analysis).hasStatus(HttpStatus.TOO_MANY_REQUESTS).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(question).hasStatus(HttpStatus.TOO_MANY_REQUESTS).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(promptsWithMarker()).isEmpty();
        assertThat(usedRequests(orgA)).isEqualTo(properties.orgRequestsPerHour());
        // another organization keeps its own quota
        chatModel.script(bobChunk.toString(), "{}", "{}", "{}");
        assertThat(analyze(bob, bobContract)).hasStatus(HttpStatus.BAD_GATEWAY);
    }

    @Test
    void missingCredentialsAreUnauthorized() {
        assertThat(mvc.post().uri("/api/contracts/{id}/analysis", aliceContract).exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    /** Valid against the schema; quotes chosen to exercise each grounding outcome. */
    private String validReply() {
        return """
                ```json
                {
                  "summary": {
                    "parties": [{"statement": "Alpha SAS et Beta SARL", "citation": {"chunkId": "%s", "pageNumber": 99,
                      "quote": "Conclu entre la Société  ALPHA SAS, et la société Beta SARL", "verificationStatus": "PENDING", "similarityScore": 1}}],
                    "amounts": [{"statement": "50 000 euros par an", "citation": {"chunkId": "%s", "pageNumber": null,
                      "quote": "Le prix annuel est fixé à 50000 euros", "verificationStatus": "UNVERIFIED", "similarityScore": 0}}],
                    "deadlines": [{"statement": "Livraison sous 30 jours", "citation": {"chunkId": "%s", "pageNumber": null,
                      "quote": "Livraison sous 30 jours", "verificationStatus": "UNVERIFIED", "similarityScore": 0}}],
                    "penalties": [{"statement": "1 %% du prix par jour de retard", "citation": {"chunkId": "%s", "pageNumber": null,
                      "quote": "une pénalité de 1 %% du prix par jour de retard est due", "verificationStatus": "UNVERIFIED", "similarityScore": 0}}],
                    "termination": [{"statement": "Préavis de trois mois", "citation": {"chunkId": "%s", "pageNumber": null,
                      "quote": "Chaque partie peut résilier le contrat avec un préavis de 3 mois", "verificationStatus": "UNVERIFIED", "similarityScore": 0}}],
                    "intellectualProperty": []
                  },
                  "risks": [{"ruleCode": "UNCAPPED_PENALTY", "severity": "Élevée", "explanation": "Pénalités de retard sans plafond.",
                    "citation": {"chunkId": "%s", "pageNumber": null, "quote": "sans plafond", "verificationStatus": "UNVERIFIED", "similarityScore": 0}}]
                }
                ```""".formatted(partiesChunk, penaltiesChunk, bobChunk, penaltiesChunk, terminationChunk, penaltiesChunk);
    }

    private MvcTestResult analyze(String email, UUID contractId) {
        return mvc.post().uri("/api/contracts/{id}/analysis", contractId).with(bearer(email, PASSWORD)).exchange();
    }

    private MvcTestResult latest(String email, UUID contractId) {
        return mvc.get().uri("/api/contracts/{id}/analysis", contractId).with(bearer(email, PASSWORD)).exchange();
    }

    private java.util.List<String> promptsWithMarker() {
        return chatModel.prompts().stream().filter(p -> p.contains(marker)).toList();
    }

    private int runCount(UUID contractId) {
        return jdbc.queryForObject("select count(*) from analysis_runs where contract_id = ?", Integer.class, contractId);
    }

    private int usedRequests(UUID orgId) {
        return jdbc.queryForObject("select coalesce(sum(requests), 0) from organization_llm_usage where organization_id = ?", Integer.class, orgId);
    }

    private UUID org() {
        return jdbc.queryForObject("insert into organizations (name) values ('Org') returning id", UUID.class);
    }

    private String user(UUID orgId, String name) {
        String email = name + "-" + UUID.randomUUID() + "@test.local";
        jdbc.update("insert into users (organization_id, email, password_hash) values (?, ?, ?)", orgId, email, encoder.encode(PASSWORD));
        return email;
    }

    private UUID contract(UUID orgId, String email, String status) {
        return jdbc.queryForObject("""
                        insert into contracts (organization_id, uploaded_by, title, file_name, status)
                        select ?, id, 'Contrat', 'contrat.pdf', ? from users where email = ? returning id""",
                UUID.class, orgId, status, email);
    }

    private UUID chunk(UUID contractId, UUID orgId, int index, int page, String content) {
        return jdbc.queryForObject("""
                        insert into contract_chunks (contract_id, organization_id, chunk_index, page_number, content)
                        values (?, ?, ?, ?, ?) returning id""",
                UUID.class, contractId, orgId, index, page, content);
    }

    private void rule(UUID orgId, String code, String severity, boolean enabled) {
        jdbc.update("insert into risk_rules (organization_id, code, title, description, severity, enabled) values (?, ?, ?, ?, ?, ?)",
                orgId, code, "Règle " + code, "Description de " + code, severity, enabled);
    }
}
