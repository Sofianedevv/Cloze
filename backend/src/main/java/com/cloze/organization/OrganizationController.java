package com.cloze.organization;

import com.cloze.security.AuthenticatedUser;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * The caller's own organization: its id only ever comes from the token, so there is no other organization to address.
 * No role check: an organization has a single member until invitations exist.
 */
@RestController
@RequestMapping("/api")
public class OrganizationController {

    /** Same bounds as the organizations.retention_days check (V8). */
    static final int MIN_RETENTION_DAYS = 30;
    static final int MAX_RETENTION_DAYS = 3650;

    public record OrganizationResponse(String name, int retentionDays) {}

    public record RetentionRequest(@NotNull @Min(MIN_RETENTION_DAYS) @Max(MAX_RETENTION_DAYS) Integer retentionDays) {}

    /** The name is typed again by the user: a deliberate act, not a double click. */
    public record DeleteOrganizationRequest(@NotBlank @Size(max = 200) String password, @NotBlank @Size(max = 200) String organizationName) {}

    public record DeleteAccountRequest(@NotBlank @Size(max = 200) String password) {}

    private final OrganizationRepository organizations;
    private final ErasureService erasure;

    public OrganizationController(OrganizationRepository organizations, ErasureService erasure) {
        this.organizations = organizations;
        this.erasure = erasure;
    }

    @GetMapping("/organization")
    OrganizationResponse get(@AuthenticationPrincipal AuthenticatedUser user) {
        return organizations.findById(user.organizationId())
                .map(o -> new OrganizationResponse(o.getName(), o.getRetentionDays()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Organisation introuvable."));
    }

    /** Applies to every contract at once: those already older than the new duration go at the next purge. */
    @PutMapping("/organization/retention")
    OrganizationResponse updateRetention(@Valid @RequestBody RetentionRequest request, @AuthenticationPrincipal AuthenticatedUser user) {
        organizations.updateRetentionDays(user.organizationId(), request.retentionDays());
        return get(user);
    }

    /** POST, not DELETE with a body: some proxies drop the body of a DELETE. */
    @PostMapping("/organization/deletion")
    ResponseEntity<Void> deleteOrganization(@Valid @RequestBody DeleteOrganizationRequest request,
                                            @AuthenticationPrincipal AuthenticatedUser user) {
        erasure.deleteOrganization(user, request.password(), request.organizationName());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/account/deletion")
    ResponseEntity<Void> deleteAccount(@Valid @RequestBody DeleteAccountRequest request, @AuthenticationPrincipal AuthenticatedUser user) {
        erasure.deleteAccount(user, request.password());
        return ResponseEntity.noContent().build();
    }
}
