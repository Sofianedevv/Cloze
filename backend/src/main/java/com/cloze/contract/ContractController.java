package com.cloze.contract;

import com.cloze.analysis.OrganizationQuota;
import com.cloze.organization.OrganizationRepository;
import com.cloze.security.AuthenticatedUser;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PagedModel;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

/** A contract of another organization answers 404, exactly like a missing one. */
@RestController
@RequestMapping("/api/contracts")
public class ContractController {

    private static final int MAX_FILE_NAME = 300;

    private final ContractRepository contracts;
    private final ContractChunkRepository chunks;
    private final ContractIngestionService ingestion;
    private final ContractFileStore files;
    private final TransactionTemplate tx;
    private final OrganizationQuota quota;
    private final OrganizationRepository organizations;

    public ContractController(ContractRepository contracts, ContractChunkRepository chunks, ContractIngestionService ingestion,
                              ContractFileStore files, TransactionTemplate tx, OrganizationQuota quota,
                              OrganizationRepository organizations) {
        this.contracts = contracts;
        this.chunks = chunks;
        this.ingestion = ingestion;
        this.files = files;
        this.tx = tx;
        this.quota = quota;
        this.organizations = organizations;
    }

    /** Size limit: spring.servlet.multipart.max-file-size (413 before reaching here). Processing continues asynchronously. */
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    ResponseEntity<ContractResponse> upload(@RequestParam MultipartFile file,
                                            @AuthenticationPrincipal AuthenticatedUser user) throws IOException {
        String fileName = StringUtils.getFilename(StringUtils.cleanPath(String.valueOf(file.getOriginalFilename())));
        if (file.isEmpty() || !StringUtils.hasText(fileName) || fileName.length() > MAX_FILE_NAME) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Un fichier non vide, dont le nom fait au plus " + MAX_FILE_NAME + " caractères, est requis.");
        }
        byte[] bytes = file.getBytes();
        ContractFileType.detect(fileName, bytes).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Seuls les fichiers PDF et DOCX sont acceptés."));
        // an upload is parsed, embedded (paid) and stored: it counts against the same hourly quota as questions and analyses
        quota.acquire(user.organizationId());
        // committed before ingestion starts: the async task must see the contract row
        Contract contract = tx.execute(status -> {
            Contract saved = contracts.saveAndFlush(new Contract(user.organizationId(), user.id(),
                    StringUtils.stripFilenameExtension(fileName), fileName));
            files.save(saved.getId(), user.organizationId(), bytes);
            return saved;
        });
        ingestion.ingest(contract.getId(), user.organizationId());
        return ResponseEntity.accepted()
                .location(URI.create("/api/contracts/" + contract.getId()))
                .body(ContractResponse.from(contract, organizations.retentionDays(user.organizationId())));
    }

    @GetMapping
    List<ContractResponse> list(@AuthenticationPrincipal AuthenticatedUser user) {
        int retentionDays = organizations.retentionDays(user.organizationId());
        return contracts.findAllByOrganizationIdOrderByCreatedAtDesc(user.organizationId()).stream()
                .map(c -> ContractResponse.from(c, retentionDays)).toList();
    }

    /** Status endpoint: status and failureReason tell the client when ingestion is done. */
    @GetMapping("/{id}")
    ContractResponse get(@PathVariable UUID id, @AuthenticationPrincipal AuthenticatedUser user) {
        return contracts.findByIdAndOrganizationId(id, user.organizationId())
                .map(c -> ContractResponse.from(c, organizations.retentionDays(user.organizationId())))
                .orElseThrow(ContractController::notFound);
    }

    /** The original upload, for the document viewer. Content type from the type detected at upload, never from the client. */
    @GetMapping("/{id}/file")
    ResponseEntity<byte[]> file(@PathVariable UUID id, @AuthenticationPrincipal AuthenticatedUser user) {
        Contract contract = contracts.findByIdAndOrganizationId(id, user.organizationId()).orElseThrow(ContractController::notFound);
        byte[] content = files.find(id, user.organizationId()).orElseThrow(ContractController::notFound);
        MediaType type = ContractFileType.detect(contract.getFileName(), content).map(ContractFileType::mediaType)
                .orElse(MediaType.APPLICATION_OCTET_STREAM);
        return ResponseEntity.ok()
                .contentType(type)
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.inline().filename(contract.getFileName(), StandardCharsets.UTF_8).build().toString())
                .body(content);
    }

    @GetMapping("/{id}/chunks")
    @Transactional(readOnly = true)
    PagedModel<ChunkResponse> chunks(@PathVariable UUID id,
                                     @RequestParam(defaultValue = "0") @Min(0) int page,
                                     @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size,
                                     @AuthenticationPrincipal AuthenticatedUser user) {
        if (!contracts.existsByIdAndOrganizationId(id, user.organizationId())) {
            throw notFound();
        }
        return new PagedModel<>(chunks.findByContractIdAndOrganizationId(id, user.organizationId(),
                PageRequest.of(page, size, Sort.by("chunkIndex"))).map(ChunkResponse::from));
    }

    @DeleteMapping("/{id}")
    @Transactional
    ResponseEntity<Void> delete(@PathVariable UUID id, @AuthenticationPrincipal AuthenticatedUser user) {
        if (contracts.deleteByIdAndOrganizationId(id, user.organizationId()) == 0) {
            throw notFound();
        }
        return ResponseEntity.noContent().build();
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Contrat introuvable.");
    }
}
