package com.cloze.analysis;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "analysis_runs")
public class AnalysisRun {

    @Id
    private UUID id;
    private UUID contractId;
    private UUID organizationId;
    private String model;
    private int promptTokens;
    private int completionTokens;
    private long latencyMs;
    private BigDecimal estimatedCost;
    private Instant createdAt;

    protected AnalysisRun() {
    }

    public UUID getId() { return id; }
    public UUID getContractId() { return contractId; }
    public UUID getOrganizationId() { return organizationId; }
    public String getModel() { return model; }
    public int getPromptTokens() { return promptTokens; }
    public int getCompletionTokens() { return completionTokens; }
    public long getLatencyMs() { return latencyMs; }
    public BigDecimal getEstimatedCost() { return estimatedCost; }
    public Instant getCreatedAt() { return createdAt; }
}
