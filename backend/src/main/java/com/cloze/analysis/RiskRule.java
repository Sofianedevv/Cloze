package com.cloze.analysis;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "risk_rules")
public class RiskRule {

    @Id
    private UUID id;
    private UUID organizationId;
    private String code;
    private String title;
    private String description;
    @Enumerated(EnumType.STRING)
    private RiskSeverity severity;
    private boolean enabled;
    private Instant createdAt;

    protected RiskRule() {
    }

    public UUID getId() { return id; }
    public UUID getOrganizationId() { return organizationId; }
    public String getCode() { return code; }
    public String getTitle() { return title; }
    public String getDescription() { return description; }
    public RiskSeverity getSeverity() { return severity; }
    public boolean isEnabled() { return enabled; }
    public Instant getCreatedAt() { return createdAt; }
}
