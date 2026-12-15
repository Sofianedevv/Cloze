package com.cloze.analysis;

import com.cloze.analysis.ContractAnalysisService.ContractAnalysisResponse;
import com.cloze.contract.Contract;
import com.cloze.contract.ContractRepository;
import com.cloze.contract.ContractStatus;
import com.cloze.security.AuthenticatedUser;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

@RestController
@RequestMapping("/api/contracts")
public class ContractAnalysisController {

    /** 409 of analysis and questions while the contract is UPLOADED, PROCESSING or FAILED. */
    static final String NOT_INDEXED = "Le contrat n’est pas encore indexé : réessayez quand son statut est « Prêt ».";

    private final ContractRepository contracts;
    private final OrganizationQuota quota;
    private final ContractAnalysisService analyses;

    public ContractAnalysisController(ContractRepository contracts, OrganizationQuota quota, ContractAnalysisService analyses) {
        this.contracts = contracts;
        this.quota = quota;
        this.analyses = analyses;
    }

    /** The latest completed analysis, read again without a model call nor quota: 204 when the contract was never analyzed. */
    @GetMapping("/{id}/analysis")
    ResponseEntity<ContractAnalysisResponse> latest(@PathVariable UUID id, @AuthenticationPrincipal AuthenticatedUser user) {
        if (!contracts.existsByIdAndOrganizationId(id, user.organizationId())) {
            throw notFound();
        }
        return analyses.latest(id, user.organizationId())
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().build());
    }

    /** POST: every call runs (and pays for) a new analysis. Synchronous: answers once the citations are grounded. */
    @PostMapping("/{id}/analysis")
    ContractAnalysisResponse analyze(@PathVariable UUID id, @AuthenticationPrincipal AuthenticatedUser user) {
        Contract contract = contracts.findByIdAndOrganizationId(id, user.organizationId())
                .orElseThrow(ContractAnalysisController::notFound);
        if (contract.getStatus() != ContractStatus.READY) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, NOT_INDEXED);
        }
        // before any costly work: loading and tokenizing a whole contract is rate-limited too, even when it ends in 422
        quota.acquire(user.organizationId());
        return analyses.analyze(id, user.organizationId());
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Contrat introuvable.");
    }
}
