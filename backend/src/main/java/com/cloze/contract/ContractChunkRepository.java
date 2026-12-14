package com.cloze.contract;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface ContractChunkRepository extends JpaRepository<ContractChunk, UUID> {

    Page<ContractChunk> findByContractIdAndOrganizationId(UUID contractId, UUID organizationId, Pageable pageable);

    List<ContractChunk> findByContractIdAndOrganizationIdOrderByChunkIndex(UUID contractId, UUID organizationId);
}
