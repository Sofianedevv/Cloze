package com.cloze.contract;

import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.UUID;

public interface ContractChunkRepository extends JpaRepository<ContractChunk, UUID> {

    List<ContractChunk> findAllByContractIdAndOrganizationIdOrderByChunkIndex(UUID contractId, UUID organizationId);
}
