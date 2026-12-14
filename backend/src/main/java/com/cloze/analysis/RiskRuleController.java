package com.cloze.analysis;

import com.cloze.security.AuthenticatedUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.net.URI;
import java.util.List;
import java.util.UUID;

/**
 * The organization's risk rules, read by every new analysis. A rule of another organization answers 404, like a missing one.
 * Saved analyses keep the rules they were run with: changing or deleting a rule never rewrites them.
 */
@RestController
@RequestMapping("/api/risk-rules")
public class RiskRuleController {

    /** Every enabled rule goes into the analysis prompt: the list must stay bounded. */
    static final int MAX_RULES = 50;

    public record CreateRiskRuleRequest(
            @NotBlank @Pattern(regexp = "[A-Z][A-Z0-9_]{1,49}", message = "must be 2 to 50 capital letters, digits or _, starting with a letter")
            String code,
            @NotBlank @Size(max = 200) String title,
            @NotBlank @Size(max = 2000) String description,
            @NotNull RiskSeverity severity) {}

    public record UpdateRiskRuleRequest(
            @NotBlank @Size(max = 200) String title,
            @NotBlank @Size(max = 2000) String description,
            @NotNull RiskSeverity severity,
            @NotNull Boolean enabled) {}

    public record RiskRuleResponse(UUID id, String code, String title, String description, RiskSeverity severity, boolean enabled) {

        static RiskRuleResponse from(RiskRule r) {
            return new RiskRuleResponse(r.getId(), r.getCode(), r.getTitle(), r.getDescription(), r.getSeverity(), r.isEnabled());
        }
    }

    private final RiskRuleRepository rules;

    public RiskRuleController(RiskRuleRepository rules) {
        this.rules = rules;
    }

    @GetMapping
    List<RiskRuleResponse> list(@AuthenticationPrincipal AuthenticatedUser user) {
        return rules.findAllByOrganizationIdOrderByCode(user.organizationId()).stream().map(RiskRuleResponse::from).toList();
    }

    /** 409 when the code is already used in the organization, or when it already has MAX_RULES rules. */
    @PostMapping
    ResponseEntity<RiskRuleResponse> create(@Valid @RequestBody CreateRiskRuleRequest request,
                                            @AuthenticationPrincipal AuthenticatedUser user) {
        if (rules.countByOrganizationId(user.organizationId()) >= MAX_RULES) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "An organization can have at most " + MAX_RULES + " risk rules");
        }
        RiskRule saved;
        try {
            saved = rules.saveAndFlush(new RiskRule(user.organizationId(), request.code(), request.title().strip(),
                    request.description().strip(), request.severity()));
        } catch (DataIntegrityViolationException e) {
            // UNIQUE (organization_id, code): the only constraint a valid request can break
            throw new ResponseStatusException(HttpStatus.CONFLICT, "A risk rule with this code already exists");
        }
        return ResponseEntity.created(URI.create("/api/risk-rules/" + saved.getId())).body(RiskRuleResponse.from(saved));
    }

    @PutMapping("/{id}")
    @Transactional
    RiskRuleResponse update(@PathVariable UUID id, @Valid @RequestBody UpdateRiskRuleRequest request,
                            @AuthenticationPrincipal AuthenticatedUser user) {
        RiskRule rule = rules.findByIdAndOrganizationId(id, user.organizationId()).orElseThrow(RiskRuleController::notFound);
        rule.update(request.title().strip(), request.description().strip(), request.severity(), request.enabled());
        return RiskRuleResponse.from(rule);
    }

    @DeleteMapping("/{id}")
    @Transactional
    ResponseEntity<Void> delete(@PathVariable UUID id, @AuthenticationPrincipal AuthenticatedUser user) {
        if (rules.deleteByIdAndOrganizationId(id, user.organizationId()) == 0) {
            throw notFound();
        }
        return ResponseEntity.noContent().build();
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Risk rule not found");
    }
}
