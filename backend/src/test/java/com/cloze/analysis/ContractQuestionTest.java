package com.cloze.analysis;

import com.cloze.contract.DeterministicEmbeddingModel;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.ai.embedding.EmbeddingModel;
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
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.httpBasic;

/** Hybrid retrieval + guard + SSE + analysis_runs, against the real database; only the AI clients are doubles. */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@Import({DeterministicEmbeddingModel.class, ScriptedChatModel.class})
class ContractQuestionTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:pg17").asCompatibleSubstituteFor("postgres"));

    private static final String PASSWORD = "s3cret-pass";
    private static final String NOTICE_CLAUSE = "Article 5 - Résiliation. Chaque partie peut résilier le contrat avec un préavis de trois mois.";
    private static final String PRICE_CLAUSE = "Article 2 - Prix. Le prix annuel est fixé à 12000 euros payables par trimestre.";
    private static final String NOTICE_QUESTION = "Quel est le préavis de résiliation du contrat ?";

    record Event(String name, String data) {}

    @Autowired MockMvcTester mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired PasswordEncoder encoder;
    @Autowired EmbeddingModel embeddingModel;
    @Autowired ScriptedChatModel chatModel;
    @Autowired HybridChunkSearch search;

    // fresh tenants per test: no cleanup, no ordering between tests
    String alice;
    String bob;
    UUID aliceContract;
    UUID bobContract;
    UUID noticeChunk;

    @BeforeEach
    void seed() {
        UUID orgA = org();
        UUID orgB = org();
        alice = user(orgA, "alice");
        bob = user(orgB, "bob");
        aliceContract = contract(orgA, alice, "READY");
        noticeChunk = chunk(aliceContract, orgA, 0, NOTICE_CLAUSE);
        chunk(aliceContract, orgA, 1, PRICE_CLAUSE);
        // same words as the question: would be retrieved if the tenant filter leaked
        bobContract = contract(orgB, bob, "READY");
        chunk(bobContract, orgB, 0, "Le préavis de résiliation du contrat est de six mois. SECRET-BOB");
    }

    @Test
    void sourcedQuestionStreamsCitationsThenTokensAndRecordsTheRun() {
        List<Event> events = ask(alice, aliceContract, NOTICE_QUESTION);

        assertThat(events).extracting(Event::name)
                .containsExactly("status", "citations", "status", "token", "token", "token", "done");
        assertThat(JsonPath.<String>read(events.get(0).data(), "$.stage")).isEqualTo("retrieving");
        // only the relevant clause passes the threshold; the price clause and the other tenant's chunk do not
        assertThat(JsonPath.<List<String>>read(events.get(1).data(), "$[*].chunkId")).containsExactly(noticeChunk.toString());
        assertThat(JsonPath.<Integer>read(events.get(1).data(), "$[0].ref")).isEqualTo(1);
        assertThat(JsonPath.<String>read(events.get(1).data(), "$[0].content")).isEqualTo(NOTICE_CLAUSE);
        assertThat(JsonPath.<Double>read(events.get(1).data(), "$[0].score")).isGreaterThanOrEqualTo(0.35);
        assertThat(events.subList(3, 6)).extracting(e -> JsonPath.<String>read(e.data(), "$.text"))
                .containsExactlyElementsOf(ScriptedChatModel.ANSWER_TOKENS);

        String prompt = promptContaining(NOTICE_QUESTION);
        assertThat(prompt).contains("[1]", NOTICE_CLAUSE, ContractQuestionService.INSUFFICIENT_EVIDENCE_MESSAGE)
                .doesNotContain(PRICE_CLAUSE, "SECRET-BOB");

        String done = events.getLast().data();
        assertThat(JsonPath.<String>read(done, "$.status")).isEqualTo("ANSWERED");
        Map<String, Object> run = jdbc.queryForMap("select * from analysis_runs where id = ?",
                UUID.fromString(JsonPath.read(done, "$.runId")));
        assertThat(run).containsEntry("contract_id", aliceContract)
                .containsEntry("model", ScriptedChatModel.MODEL)
                .containsEntry("prompt_tokens", ScriptedChatModel.PROMPT_TOKENS)
                .containsEntry("completion_tokens", ScriptedChatModel.COMPLETION_TOKENS);
        // 1200 * 0.40 / 1M + 300 * 1.60 / 1M
        assertThat((BigDecimal) run.get("estimated_cost")).isEqualByComparingTo("0.000960");
        assertThat((Long) run.get("latency_ms")).isGreaterThanOrEqualTo(0L)
                .isEqualTo(JsonPath.<Number>read(done, "$.latencyMs").longValue());
    }

    @Test
    void offTopicQuestionIsRefusedWithoutCallingTheModel() {
        String question = "Quelle est la recette de la tarte aux pommes " + UUID.randomUUID() + " ?";

        List<Event> events = ask(alice, aliceContract, question);

        assertThat(events).extracting(Event::name).containsExactly("status", "refusal", "done");
        assertThat(JsonPath.<String>read(events.get(1).data(), "$.status")).isEqualTo("INSUFFICIENT_EVIDENCE");
        assertThat(JsonPath.<String>read(events.get(1).data(), "$.message"))
                .isEqualTo("Information absente ou insuffisamment étayée dans le document.");
        assertThat(JsonPath.<String>read(events.get(2).data(), "$.status")).isEqualTo("INSUFFICIENT_EVIDENCE");
        assertThat(chatModel.prompts()).noneMatch(p -> p.contains(question));
        assertThat(runCount(aliceContract)).isZero();
    }

    @Test
    void modelRefusalOnRetrievedExcerptsIsTypedAsInsufficientEvidence() {
        List<Event> events = ask(alice, aliceContract, NOTICE_QUESTION + " " + ScriptedChatModel.REFUSES);

        assertThat(events).extracting(Event::name)
                .containsExactly("status", "citations", "status", "token", "token", "refusal", "done");
        assertThat(JsonPath.<String>read(events.get(5).data(), "$.status")).isEqualTo("INSUFFICIENT_EVIDENCE");
        String done = events.getLast().data();
        assertThat(JsonPath.<String>read(done, "$.status")).isEqualTo("INSUFFICIENT_EVIDENCE");
        // the model was called and paid for: the run is recorded anyway
        assertThat(jdbc.queryForObject("select prompt_tokens from analysis_runs where id = ?", Integer.class,
                UUID.fromString(JsonPath.read(done, "$.runId")))).isEqualTo(ScriptedChatModel.PROMPT_TOKENS);
    }

    @Test
    void shortWordsDoNotCountInTextScoreButNumbersDo() {
        UUID orgA = jdbc.queryForObject("select organization_id from contracts where id = ?", UUID.class, aliceContract);
        UUID contract = contract(orgA, alice, "READY");
        // no embedding: the score of these chunks is the text part only
        jdbc.update("insert into contract_chunks (contract_id, organization_id, chunk_index, content) values (?, ?, 0, ?), (?, ?, 1, ?)",
                contract, orgA, "Si le ou la de du un a à y en", contract, orgA, "Voir annexe 12");
        String question = "le la de du un a à y en 12 ?";

        List<HybridChunkSearch.ScoredChunk> found = search.search(contract, orgA, embeddingModel.embed(question), question, 0.000001, 10);

        assertThat(found).extracting(HybridChunkSearch.ScoredChunk::content).containsExactly("Voir annexe 12");
    }

    @Test
    void otherOrganizationContractIsNotFound() {
        String question = NOTICE_QUESTION + " " + UUID.randomUUID();

        MvcTestResult res = post(alice, bobContract, question);

        assertThat(res).hasStatus(HttpStatus.NOT_FOUND).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.status").isEqualTo(404);
        assertThat(chatModel.prompts()).noneMatch(p -> p.contains(question));
        assertThat(runCount(bobContract)).isZero();
    }

    @Test
    void missingContractIsNotFound() {
        assertThat(post(alice, UUID.randomUUID(), NOTICE_QUESTION)).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    void contractNotIndexedYetIsConflict() {
        UUID orgA = jdbc.queryForObject("select organization_id from contracts where id = ?", UUID.class, aliceContract);
        UUID processing = contract(orgA, alice, "PROCESSING");

        MvcTestResult res = post(alice, processing, NOTICE_QUESTION);

        assertThat(res).hasStatus(HttpStatus.CONFLICT).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
    }

    @Test
    void blankQuestionIsBadRequest() {
        assertThat(post(alice, aliceContract, " ")).hasStatus(HttpStatus.BAD_REQUEST)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
    }

    @Test
    void missingCredentialsAreUnauthorized() {
        assertThat(mvc.post().uri("/api/contracts/{id}/ask/stream", aliceContract)
                .contentType(MediaType.APPLICATION_JSON).content("{\"question\":\"x\"}").exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void chatProviderErrorEndsWithErrorEventAndNoRun() {
        List<Event> events = ask(alice, aliceContract, NOTICE_QUESTION + " " + ScriptedChatModel.PROVIDER_FAILURE);

        assertThat(events).extracting(Event::name).containsExactly("status", "citations", "status", "token", "error");
        assertThat(JsonPath.<String>read(events.getLast().data(), "$.detail")).contains("language model provider")
                .doesNotContain("503");
        assertThat(runCount(aliceContract)).isZero();
    }

    @Test
    void embeddingProviderErrorEndsWithErrorEvent() {
        List<Event> events = ask(alice, aliceContract, NOTICE_QUESTION + " " + DeterministicEmbeddingModel.PROVIDER_FAILURE);

        assertThat(events).extracting(Event::name).containsExactly("status", "error");
        assertThat(JsonPath.<String>read(events.getLast().data(), "$.detail")).contains("embedding provider");
    }

    private List<Event> ask(String email, UUID contractId, String question) {
        MvcTestResult res = post(email, contractId, question);
        assertThat(res).hasStatusOk().hasContentTypeCompatibleWith(MediaType.TEXT_EVENT_STREAM);
        return parse(res.getResponse().getContentAsByteArray());
    }

    private MvcTestResult post(String email, UUID contractId, String question) {
        return mvc.post().uri("/api/contracts/{id}/ask/stream", contractId)
                .with(httpBasic(email, PASSWORD))
                .accept(MediaType.TEXT_EVENT_STREAM)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"question\":\"" + question + "\"}")
                .exchange();
    }

    private static List<Event> parse(byte[] body) {
        return Arrays.stream(new String(body, StandardCharsets.UTF_8).split("\n\n"))
                .filter(block -> !block.isBlank())
                .map(block -> {
                    String name = null;
                    StringBuilder data = new StringBuilder();
                    for (String line : block.split("\n")) {
                        if (line.startsWith("event:")) name = line.substring(6).trim();
                        if (line.startsWith("data:")) data.append(line.substring(5));
                    }
                    return new Event(name, data.toString());
                }).toList();
    }

    private String promptContaining(String text) {
        return chatModel.prompts().stream().filter(p -> p.contains(text)).reduce((a, b) -> b).orElseThrow();
    }

    private int runCount(UUID contractId) {
        return jdbc.queryForObject("select count(*) from analysis_runs where contract_id = ?", Integer.class, contractId);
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

    private UUID chunk(UUID contractId, UUID orgId, int index, String content) {
        return jdbc.queryForObject("""
                        insert into contract_chunks (contract_id, organization_id, chunk_index, page_number, content, embedding)
                        values (?, ?, ?, 1, ?, cast(? as vector)) returning id""",
                UUID.class, contractId, orgId, index, content, Arrays.toString(embeddingModel.embed(content)));
    }
}
