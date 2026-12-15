package com.cloze.contract;

import com.jayway.jsonpath.JsonPath;
import com.cloze.analysis.ScriptedChatModel;
import com.cloze.security.TokenService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

import java.time.Duration;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static com.cloze.security.BearerAuth.bearer;

/** Upload -> async ingestion -> chunks and embeddings in Postgres -> paged chunks, with the real parsers and database. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "spring.servlet.multipart.max-file-size=1MB")
@AutoConfigureMockMvc
@Testcontainers
@Import({DeterministicEmbeddingModel.class, ScriptedChatModel.class})
class ContractIngestionTest {

    @Container
    @ServiceConnection
    static PostgreSQLContainer postgres = new PostgreSQLContainer(
            DockerImageName.parse("pgvector/pgvector:pg17").asCompatibleSubstituteFor("postgres"));

    private static final String PASSWORD = "s3cret-pass";

    @Autowired MockMvcTester mvc;
    @Autowired JdbcTemplate jdbc;
    @Autowired PasswordEncoder encoder;
    @Autowired TokenService tokens;
    @Autowired ContractIngestionService ingestion;
    @LocalServerPort int port;

    // fresh tenants per test: no cleanup, no ordering between tests
    UUID aliceOrg;
    String alice;
    String bob;

    @BeforeEach
    void seed() {
        aliceOrg = org("Org A");
        UUID bobOrg = org("Org B");
        alice = user(aliceOrg, "alice");
        bob = user(bobOrg, "bob");
    }

    @Test
    void pdfIsIndexedPerPageWithSectionsAndEmbeddings() {
        byte[] pdf = ContractFiles.pdf(
                new ContractFiles.Page("Article 1 - Objet", List.of("Le present contrat a pour objet la vente du bien.")),
                new ContractFiles.Page(null, List.of("Le bien est livre en l'etat.")),
                new ContractFiles.Page("Article 2 - Prix", List.of("Le prix est de 1000 euros.")));

        MvcTestResult upload = upload(alice, "contrat-vente.pdf", pdf);

        assertThat(upload).hasStatus(HttpStatus.ACCEPTED);
        assertThat(upload).bodyJson().extractingPath("$.status").isEqualTo("UPLOADED");
        assertThat(upload).bodyJson().extractingPath("$.title").isEqualTo("contrat-vente");
        UUID id = id(upload);
        assertThat(upload.getResponse().getHeader("Location")).isEqualTo("/api/contracts/" + id);
        assertThat(jdbc.queryForObject("select organization_id from contracts where id = ?", UUID.class, id)).isEqualTo(aliceOrg);

        awaitStatus(id, "READY");

        MvcTestResult file = mvc.get().uri("/api/contracts/{id}/file", id).with(bearer(alice, PASSWORD)).exchange();
        assertThat(file).hasStatusOk().hasContentType(MediaType.APPLICATION_PDF);
        assertThat(file.getResponse().getContentAsByteArray()).isEqualTo(pdf);
        assertThat(file.getResponse().getHeader("Content-Disposition")).startsWith("inline").contains("contrat-vente.pdf");
        // an uploaded file opened straight from the API origin can run nothing, be framed by no one, and leaks no referrer
        assertThat(file.getResponse().getHeader("Content-Security-Policy")).contains("default-src 'none'", "frame-ancestors 'none'", "sandbox");
        assertThat(file.getResponse().getHeader("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(file.getResponse().getHeader("Referrer-Policy")).isEqualTo("no-referrer");
        assertThat(file.getResponse().getHeader("Permissions-Policy")).contains("camera=()");

        MvcTestResult chunks = chunks(alice, id, "");
        assertThat(chunks).hasStatusOk();
        assertThat(chunks).bodyJson().extractingPath("$.content[*].pageNumber").asArray().containsExactly(1, 2, 3);
        assertThat(chunks).bodyJson().extractingPath("$.content[*].sectionTitle").asArray()
                .containsExactly("Article 1 - Objet", "Article 1 - Objet", "Article 2 - Prix");
        assertThat(chunks).bodyJson().extractingPath("$.content[2].content").asString().contains("Le prix est de 1000 euros.");
        assertThat(jdbc.queryForList("select vector_dims(embedding) from contract_chunks where contract_id = ?", Integer.class, id))
                .hasSize(3).containsOnly(1536);
    }

    @Test
    void docxSectionsAreSplitWithOverlapAndPaged() {
        byte[] docx = ContractFiles.docx(
                "Article 1 - Obligations", ContractFiles.sentences("Obligation", 120),
                "Article 2 - Resiliation", "Chaque partie peut resilier avec un preavis de trois mois.");

        UUID id = id(upload(alice, "contrat.docx", docx));
        awaitStatus(id, "READY");

        List<ChunkRow> rows = jdbc.query("""
                        select chunk_index, page_number, section_title, content from contract_chunks
                        where contract_id = ? order by chunk_index""",
                (rs, i) -> new ChunkRow(rs.getInt(1), (Integer) rs.getObject(2), rs.getString(3), rs.getString(4)), id);
        assertThat(rows.size()).isGreaterThanOrEqualTo(3);
        assertThat(rows).extracting(ChunkRow::pageNumber).containsOnlyNulls();
        assertThat(rows.getLast().sectionTitle()).isEqualTo("Article 2 - Resiliation");
        // the long first section spans several chunks, and each one repeats the end of the previous one
        assertThat(rows.get(0).sectionTitle()).isEqualTo(rows.get(1).sectionTitle()).isEqualTo("Article 1 - Obligations");
        String secondStart = rows.get(1).content().substring(0, 40);
        assertThat(rows.get(0).content()).contains(secondStart);

        MvcTestResult page = chunks(alice, id, "?page=1&size=1");
        assertThat(page).hasStatusOk();
        assertThat(page).bodyJson().extractingPath("$.content[0].chunkIndex").isEqualTo(1);
        assertThat(page).bodyJson().extractingPath("$.page.totalElements").isEqualTo(rows.size());
        assertThat(page).bodyJson().extractingPath("$.page.totalPages").isEqualTo(rows.size());
    }

    @Test
    void otherOrganizationCannotSeeUploadedContractOrItsChunks() {
        UUID id = id(upload(alice, "contrat.pdf", ContractFiles.pdf(new ContractFiles.Page(null, List.of("Clause.")))));
        awaitStatus(id, "READY");

        assertProblem(mvc.get().uri("/api/contracts/{id}", id).with(bearer(bob, PASSWORD)).exchange(), HttpStatus.NOT_FOUND);
        assertProblem(chunks(bob, id, ""), HttpStatus.NOT_FOUND);
        assertProblem(mvc.get().uri("/api/contracts/{id}/file", id).with(bearer(bob, PASSWORD)).exchange(), HttpStatus.NOT_FOUND);
    }

    @Test
    void unreadableFileEndsFailedWithReason() {
        UUID id = id(upload(alice, "casse.pdf", "%PDF-1.7 truncated".getBytes()));

        awaitStatus(id, "FAILED");
        assertThat(contract(alice, id)).bodyJson().extractingPath("$.failureReason").asString().contains("Le PDF est illisible");
        assertThat(chunkCount(id)).isZero();
    }

    @Test
    void documentWithoutTextEndsFailed() {
        UUID id = id(upload(alice, "scan.pdf", ContractFiles.pdf(new ContractFiles.Page(null, List.of()))));

        awaitStatus(id, "FAILED");
        assertThat(contract(alice, id)).bodyJson().extractingPath("$.failureReason").asString().contains("Aucun texte trouvé");
    }

    @Test
    void embeddingProviderErrorEndsFailedWithoutPartialChunks() {
        byte[] pdf = ContractFiles.pdf(
                new ContractFiles.Page(null, List.of("Premiere page correcte.")),
                new ContractFiles.Page(null, List.of(DeterministicEmbeddingModel.PROVIDER_FAILURE)));

        UUID id = id(upload(alice, "contrat.pdf", pdf));

        awaitStatus(id, "FAILED");
        assertThat(contract(alice, id)).bodyJson().extractingPath("$.failureReason").asString().contains("service d’indexation");
        assertThat(chunkCount(id)).isZero();
    }

    @Test
    void contractsLeftUploadedOrProcessingByARestartAreIndexedAgain() {
        // as a stop leaves them: row and stored file committed, ingestion never finished
        UUID uploaded = stuckContract("UPLOADED", "Clause apres redemarrage.");
        UUID processing = stuckContract("PROCESSING", "Autre clause interrompue.");

        ingestion.resumePending();

        awaitStatus(uploaded, "READY");
        awaitStatus(processing, "READY");
        assertThat(chunks(alice, processing, "")).bodyJson().extractingPath("$.content[0].content").asString()
                .contains("Autre clause interrompue.");
    }

    @Test
    void unsupportedTypeIsRejectedWithoutCreatingContract() {
        assertProblem(upload(alice, "notes.txt", "hello".getBytes()), HttpStatus.UNSUPPORTED_MEDIA_TYPE);
        assertProblem(upload(alice, "faux.pdf", ContractFiles.docx("Titre", "Corps")), HttpStatus.UNSUPPORTED_MEDIA_TYPE);
        assertProblem(upload(alice, "vide.pdf", new byte[0]), HttpStatus.BAD_REQUEST);
        assertThat(upload(alice, "notes.txt", "hello".getBytes())).bodyJson().extractingPath("$.detail")
                .isEqualTo("Seuls les fichiers PDF et DOCX sont acceptés.");
        MvcTestResult noFile = mvc.post().uri("/api/contracts").multipart().param("other", "x").with(bearer(alice, PASSWORD)).exchange();
        assertProblem(noFile, HttpStatus.BAD_REQUEST);
        assertThat(noFile).bodyJson().extractingPath("$.detail").isEqualTo("Aucun fichier n’a été envoyé.");
        assertThat(jdbc.queryForObject("select count(*) from contracts where organization_id = ?", Integer.class, aliceOrg)).isZero();
    }

    @Test
    void uploadOverTheOrganizationHourlyQuotaIsTooManyRequestsWithoutCreatingContract() {
        // far above any configured limit
        jdbc.update("insert into organization_llm_usage (organization_id, window_start, requests) values (?, date_trunc('hour', now()), ?)",
                aliceOrg, Integer.MAX_VALUE);

        assertProblem(upload(alice, "contrat.pdf", ContractFiles.pdf(new ContractFiles.Page(null, List.of("Clause.")))),
                HttpStatus.TOO_MANY_REQUESTS);
        assertThat(jdbc.queryForObject("select count(*) from contracts where organization_id = ?", Integer.class, aliceOrg)).isZero();
    }

    @Test
    void oversizedFileIsRejectedByTheServer() {
        var form = new LinkedMultiValueMap<String, Object>();
        form.add("file", new ByteArrayResource(new byte[1_200_000]) {
            @Override
            public String getFilename() {
                return "gros.pdf";
            }
        });

        record Answer(HttpStatusCode status, String body) {}
        Answer answer = RestClient.create("http://localhost:" + port).post().uri("/api/contracts")
                .headers(h -> h.setBearerAuth(tokens.login(alice, PASSWORD).token()))
                .contentType(MediaType.MULTIPART_FORM_DATA)
                .body(form)
                .exchange((req, res) -> new Answer(res.getStatusCode(), res.bodyTo(String.class)));

        assertThat(answer.status()).isEqualTo(HttpStatus.CONTENT_TOO_LARGE);
        assertThat(JsonPath.<String>read(answer.body(), "$.detail")).isEqualTo("Fichier trop volumineux : 20 Mo au plus.");
    }

    @Test
    void invalidPageParametersAreBadRequest() {
        UUID id = id(upload(alice, "contrat.pdf", ContractFiles.pdf(new ContractFiles.Page(null, List.of("Clause.")))));

        assertProblem(chunks(alice, id, "?size=101"), HttpStatus.BAD_REQUEST);
        assertProblem(chunks(alice, id, "?page=-1"), HttpStatus.BAD_REQUEST);
        assertThat(chunks(alice, id, "?size=101")).bodyJson().extractingPath("$.detail").isEqualTo("Paramètres de requête invalides.");
        assertThat(chunks(alice, id, "?page=abc")).bodyJson().extractingPath("$.detail").isEqualTo("Paramètre de requête invalide.");
    }

    record ChunkRow(int index, Integer pageNumber, String sectionTitle, String content) {
    }

    private MvcTestResult upload(String email, String fileName, byte[] bytes) {
        return mvc.post().uri("/api/contracts").multipart()
                .file(new MockMultipartFile("file", fileName, MediaType.APPLICATION_OCTET_STREAM_VALUE, bytes))
                .with(bearer(email, PASSWORD)).exchange();
    }

    private MvcTestResult contract(String email, UUID id) {
        return mvc.get().uri("/api/contracts/{id}", id).with(bearer(email, PASSWORD)).exchange();
    }

    private MvcTestResult chunks(String email, UUID id, String query) {
        return mvc.get().uri("/api/contracts/" + id + "/chunks" + query).with(bearer(email, PASSWORD)).exchange();
    }

    private void awaitStatus(UUID id, String expected) {
        await().atMost(Duration.ofSeconds(30)).until(() -> {
            String status = JsonPath.read(contract(alice, id).getResponse().getContentAsString(), "$.status");
            return status.equals("READY") || status.equals("FAILED");
        });
        assertThat(contract(alice, id)).bodyJson().extractingPath("$.status").isEqualTo(expected);
    }

    private static UUID id(MvcTestResult res) {
        try {
            return UUID.fromString(JsonPath.read(res.getResponse().getContentAsString(), "$.id"));
        } catch (java.io.UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }

    private UUID stuckContract(String status, String text) {
        UUID id = jdbc.queryForObject("""
                        insert into contracts (organization_id, uploaded_by, title, file_name, status)
                        select ?, id, 'Contrat', 'contrat.pdf', ? from users where email = ? returning id""",
                UUID.class, aliceOrg, status, alice);
        jdbc.update("insert into contract_files (contract_id, organization_id, content) values (?, ?, ?)",
                id, aliceOrg, ContractFiles.pdf(new ContractFiles.Page(null, List.of(text))));
        return id;
    }

    private int chunkCount(UUID id) {
        return jdbc.queryForObject("select count(*) from contract_chunks where contract_id = ?", Integer.class, id);
    }

    private void assertProblem(MvcTestResult res, HttpStatus status) {
        assertThat(res).hasStatus(status).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(res).bodyJson().extractingPath("$.status").isEqualTo(status.value());
    }

    private UUID org(String name) {
        return jdbc.queryForObject("insert into organizations (name) values (?) returning id", UUID.class, name);
    }

    private String user(UUID orgId, String name) {
        String email = name + "-" + UUID.randomUUID() + "@test.local";
        jdbc.update("insert into users (organization_id, email, password_hash) values (?, ?, ?)", orgId, email, encoder.encode(PASSWORD));
        return email;
    }
}
