package com.cloze.analysis;

import com.cloze.contract.Contract;
import com.cloze.contract.ContractRepository;
import com.cloze.contract.ContractStatus;
import com.cloze.security.AuthenticatedUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.codec.ServerSentEvent;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import reactor.core.publisher.Flux;

import java.util.UUID;

/** POST, not GET: the question stays out of URLs and access logs. Read it with fetch streaming, not EventSource. */
@RestController
@RequestMapping("/api/contracts")
public class ContractQuestionController {

    public record AskRequest(@NotBlank @Size(max = 2000) String question) {}

    private final ContractRepository contracts;
    private final OrganizationQuota quota;
    private final ContractQuestionService questions;

    public ContractQuestionController(ContractRepository contracts, OrganizationQuota quota, ContractQuestionService questions) {
        this.contracts = contracts;
        this.quota = quota;
        this.questions = questions;
    }

    /** Ownership, readiness and the organization's quota are checked before the stream starts, so they fail as a plain ProblemDetail. */
    @PostMapping(path = "/{id}/ask/stream", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    Flux<ServerSentEvent<Object>> ask(@PathVariable UUID id, @Valid @RequestBody AskRequest request,
                                      @AuthenticationPrincipal AuthenticatedUser user) {
        Contract contract = contracts.findByIdAndOrganizationId(id, user.organizationId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Contract not found"));
        if (contract.getStatus() != ContractStatus.READY) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The contract is not indexed yet (status " + contract.getStatus() + ")");
        }
        quota.acquire(user.organizationId());
        return questions.ask(id, user.organizationId(), request.question());
    }
}
