package com.cloze.contract;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "contracts")
public class Contract {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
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

    Contract(UUID organizationId, UUID uploadedBy, String title, String fileName) {
        this.organizationId = organizationId;
        this.uploadedBy = uploadedBy;
        this.title = title;
        this.fileName = fileName;
        this.status = ContractStatus.UPLOADED;
        this.createdAt = Instant.now();
        this.updatedAt = this.createdAt;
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
