package com.cloze.analysis;

import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

/** A rule the analysis checks the contract against. The code is fixed once created: saved analyses refer to it. */
@Entity
@Table(name = "risk_rules")
public class RiskRule {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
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

    RiskRule(UUID organizationId, String code, String title, String description, RiskSeverity severity) {
        this.organizationId = organizationId;
        this.code = code;
        this.title = title;
        this.description = description;
        this.severity = severity;
        this.enabled = true;
        this.createdAt = Instant.now();
    }

    void update(String title, String description, RiskSeverity severity, boolean enabled) {
        this.title = title;
        this.description = description;
        this.severity = severity;
        this.enabled = enabled;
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
