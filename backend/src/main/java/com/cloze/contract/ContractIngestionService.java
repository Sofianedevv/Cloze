package com.cloze.contract;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.ai.document.Document;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.embedding.EmbeddingOptions;
import org.springframework.ai.embedding.TokenCountBatchingStrategy;
import org.springframework.ai.transformer.splitter.TokenTextSplitter;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Async;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.stream.IntStream;

/** Extracts, chunks, embeds and stores a contract off the HTTP thread: UPLOADED -> PROCESSING -> READY | FAILED. */
@Service
public class ContractIngestionService {

    private static final Logger log = LoggerFactory.getLogger(ContractIngestionService.class);

    // ~a clause per chunk; the overlap keeps a sentence cut at a chunk boundary whole in one of the two chunks
    private final TokenTextSplitter splitter = TokenTextSplitter.builder().withChunkSize(500).withChunkOverlap(80).build();
    private final TokenCountBatchingStrategy batching = new TokenCountBatchingStrategy();

    private final ContractRepository contracts;
    private final ContractFileStore files;
    private final ContractTextExtractor extractor;
    private final EmbeddingModel embeddingModel;
    private final JdbcTemplate jdbc;
    private final TransactionTemplate tx;

    public ContractIngestionService(ContractRepository contracts, ContractFileStore files, ContractTextExtractor extractor,
                                    EmbeddingModel embeddingModel, JdbcTemplate jdbc, TransactionTemplate tx) {
        this.contracts = contracts;
        this.files = files;
        this.extractor = extractor;
        this.embeddingModel = embeddingModel;
        this.jdbc = jdbc;
        this.tx = tx;
    }

    /**
     * Only ids are queued: the file is read back from contract_files when the task runs, so pending uploads cost no memory
     * and at most one file per executor thread (spring.task.execution.pool.max-size) is held at a time.
     */
    @Async
    public void ingest(UUID contractId, UUID organizationId) {
        process(contractId, organizationId);
    }

    /**
     * Contracts left UPLOADED or PROCESSING by a stop or crash are indexed again, one after the other, off the startup thread.
     * shortcut: assumes a single backend instance; with several, a starting instance would also take the contracts another
     * one is processing (claim them with a lease column before scaling out).
     */
    @Async
    @EventListener(ApplicationReadyEvent.class)
    public void resumePending() {
        // system task across tenants: each contract is then processed with its own organization id
        jdbc.query("select id, organization_id from contracts where status in ('UPLOADED', 'PROCESSING') order by created_at",
                        (rs, i) -> new UUID[] {rs.getObject(1, UUID.class), rs.getObject(2, UUID.class)})
                .forEach(c -> {
                    log.info("Resuming ingestion of contract {}", c[0]);
                    process(c[0], c[1]);
                });
    }

    private void process(UUID contractId, UUID organizationId) {
        contracts.updateStatus(contractId, organizationId, ContractStatus.PROCESSING, null);
        try {
            Contract contract = contracts.findByIdAndOrganizationId(contractId, organizationId).orElse(null);
            if (contract == null) {
                log.info("Contract {} was deleted before its ingestion", contractId);
                return;
            }
            byte[] bytes = files.find(contractId, organizationId)
                    .orElseThrow(() -> new IngestionException("Le fichier importé est introuvable. Importez à nouveau le contrat.", null));
            ContractFileType type = ContractFileType.detect(contract.getFileName(), bytes)
                    .orElseThrow(() -> new IngestionException("Seuls les fichiers PDF et DOCX sont acceptés.", null));
            List<Document> chunks = splitter.apply(extractor.extract(bytes, type));
            if (chunks.isEmpty()) {
                throw new IngestionException("Aucun texte trouvé dans le fichier : les documents scannés (images) ne sont pas pris en charge.", null);
            }
            List<float[]> embeddings = embed(chunks);
            tx.executeWithoutResult(status -> {
                insertChunks(contractId, organizationId, chunks, embeddings);
                contracts.updateStatus(contractId, organizationId, ContractStatus.READY, null);
            });
        } catch (IngestionException e) {
            log.warn("Ingestion of contract {} failed: {}", contractId, e.getMessage(), e.getCause());
            fail(contractId, organizationId, e.getMessage());
        } catch (RuntimeException e) {
            log.error("Ingestion of contract {} failed", contractId, e);
            fail(contractId, organizationId, "Erreur interne pendant l’indexation du contrat. Importez-le à nouveau ; contactez le support si l’erreur persiste.");
        }
    }

    private List<float[]> embed(List<Document> chunks) {
        try {
            return embeddingModel.embed(chunks, EmbeddingOptions.builder().build(), batching);
        } catch (RuntimeException e) {
            throw new IngestionException("Le service d’indexation a renvoyé une erreur. Importez à nouveau le contrat plus tard.", e);
        }
    }

    private void insertChunks(UUID contractId, UUID organizationId, List<Document> chunks, List<float[]> embeddings) {
        jdbc.batchUpdate("""
                        insert into contract_chunks (contract_id, organization_id, chunk_index, page_number, section_title, content, embedding)
                        values (?, ?, ?, ?, ?, ?, ?::vector)""",
                IntStream.range(0, chunks.size()).mapToObj(i -> new Object[] {
                        contractId, organizationId, i,
                        chunks.get(i).getMetadata().get(ContractTextExtractor.PAGE_NUMBER),
                        chunks.get(i).getMetadata().get(ContractTextExtractor.SECTION_TITLE),
                        chunks.get(i).getText().replace("\u0000", ""), // PDFs may contain NUL, rejected by Postgres text
                        Arrays.toString(embeddings.get(i))
                }).toList());
    }

    private void fail(UUID contractId, UUID organizationId, String reason) {
        contracts.updateStatus(contractId, organizationId, ContractStatus.FAILED, reason);
    }
}
