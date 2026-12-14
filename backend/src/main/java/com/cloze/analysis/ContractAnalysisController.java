package com.cloze.analysis;

import com.cloze.analysis.ContractAnalysisService.ContractAnalysisResponse;
import com.cloze.contract.Contract;
import com.cloze.contract.ContractRepository;
import com.cloze.contract.ContractStatus;
import com.cloze.security.AuthenticatedUser;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

@RestController
@RequestMapping("/api/contracts")
public class ContractAnalysisController {

    private final ContractRepository contracts;
    private final OrganizationQuota quota;
    private final ContractAnalysisService analyses;

    public ContractAnalysisController(ContractRepository contracts, OrganizationQuota quota, ContractAnalysisService analyses) {
        this.contracts = contracts;
        this.quota = quota;
        this.analyses = analyses;
    }

    /** POST: every call runs (and pays for) a new analysis. Synchronous: answers once the citations are grounded. */
    @PostMapping("/{id}/analysis")
    ContractAnalysisResponse analyze(@PathVariable UUID id, @AuthenticationPrincipal AuthenticatedUser user) {
        Contract contract = contracts.findByIdAndOrganizationId(id, user.organizationId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Contract not found"));
        if (contract.getStatus() != ContractStatus.READY) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The contract is not indexed yet (status " + contract.getStatus() + ")");
        }
        quota.acquire(user.organizationId());
        return analyses.analyze(id, user.organizationId());
    }
}
