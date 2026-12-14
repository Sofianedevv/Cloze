package com.cloze.contract;

import com.cloze.security.AuthenticatedUser;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

/** A contract of another organization answers 404, exactly like a missing one. */
@RestController
@RequestMapping("/api/contracts")
public class ContractController {

    private final ContractRepository contracts;
    private final ContractChunkRepository chunks;

    public ContractController(ContractRepository contracts, ContractChunkRepository chunks) {
        this.contracts = contracts;
        this.chunks = chunks;
    }

    @GetMapping
    List<ContractResponse> list(@AuthenticationPrincipal AuthenticatedUser user) {
        return contracts.findAllByOrganizationIdOrderByCreatedAtDesc(user.organizationId()).stream()
                .map(ContractResponse::from).toList();
    }

    @GetMapping("/{id}")
    ContractResponse get(@PathVariable UUID id, @AuthenticationPrincipal AuthenticatedUser user) {
        return contracts.findByIdAndOrganizationId(id, user.organizationId())
                .map(ContractResponse::from)
                .orElseThrow(ContractController::notFound);
    }

    @GetMapping("/{id}/chunks")
    @Transactional(readOnly = true)
    List<ChunkResponse> chunks(@PathVariable UUID id, @AuthenticationPrincipal AuthenticatedUser user) {
        if (!contracts.existsByIdAndOrganizationId(id, user.organizationId())) {
            throw notFound();
        }
        return chunks.findAllByContractIdAndOrganizationIdOrderByChunkIndex(id, user.organizationId()).stream()
                .map(ChunkResponse::from).toList();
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
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Contract not found");
    }
}
