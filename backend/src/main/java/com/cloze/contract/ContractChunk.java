package com.cloze.contract;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.util.UUID;

/** embedding and content_tsv are written and queried in SQL; they are not mapped here. */
@Entity
@Table(name = "contract_chunks")
public class ContractChunk {

    @Id
    private UUID id;
    private UUID contractId;
    private UUID organizationId;
    private int chunkIndex;
    private Integer pageNumber;
    private String sectionTitle;
    private String content;

    protected ContractChunk() {
    }

    public UUID getId() { return id; }
    public UUID getContractId() { return contractId; }
    public UUID getOrganizationId() { return organizationId; }
    public int getChunkIndex() { return chunkIndex; }
    public Integer getPageNumber() { return pageNumber; }
    public String getSectionTitle() { return sectionTitle; }
    public String getContent() { return content; }
}
