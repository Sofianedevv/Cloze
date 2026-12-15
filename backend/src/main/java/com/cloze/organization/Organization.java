package com.cloze.organization;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "organizations")
public class Organization {

    @Id
    private UUID id;
    private String name;
    private Instant createdAt;
    /** Days a contract is kept after its upload (30 to 3650, V8). */
    private int retentionDays;

    protected Organization() {
    }

    public UUID getId() { return id; }
    public String getName() { return name; }
    public Instant getCreatedAt() { return createdAt; }
    public int getRetentionDays() { return retentionDays; }
}
