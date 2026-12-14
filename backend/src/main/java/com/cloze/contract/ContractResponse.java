package com.cloze.contract;

import java.time.Instant;
import java.util.UUID;

public record ContractResponse(UUID id, String title, String fileName, ContractStatus status,
                               String failureReason, Instant createdAt, Instant updatedAt) {

    static ContractResponse from(Contract c) {
        return new ContractResponse(c.getId(), c.getTitle(), c.getFileName(), c.getStatus(),
                c.getFailureReason(), c.getCreatedAt(), c.getUpdatedAt());
    }
}
