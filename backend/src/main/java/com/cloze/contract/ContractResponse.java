package com.cloze.contract;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

/** expiresAt: upload + the organization's retention; the daily purge deletes the contract after it. */
public record ContractResponse(UUID id, String title, String fileName, ContractStatus status,
                               String failureReason, Instant createdAt, Instant updatedAt, Instant expiresAt) {

    static ContractResponse from(Contract c, int retentionDays) {
        return new ContractResponse(c.getId(), c.getTitle(), c.getFileName(), c.getStatus(),
                c.getFailureReason(), c.getCreatedAt(), c.getUpdatedAt(), c.getCreatedAt().plus(Duration.ofDays(retentionDays)));
    }
}
