package com.cloze.contract;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "contracts")
public class Contract {

    @Id
    private UUID id;
    private UUID organizationId;
    private UUID uploadedBy;
    private String title;
    private String fileName;
    @Enumerated(EnumType.STRING)
    private ContractStatus status;
    private String failureReason;
    private Instant createdAt;
    private Instant updatedAt;

    protected Contract() {
    }

    public UUID getId() { return id; }
    public UUID getOrganizationId() { return organizationId; }
    public UUID getUploadedBy() { return uploadedBy; }
    public String getTitle() { return title; }
    public String getFileName() { return fileName; }
    public ContractStatus getStatus() { return status; }
    public String getFailureReason() { return failureReason; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
