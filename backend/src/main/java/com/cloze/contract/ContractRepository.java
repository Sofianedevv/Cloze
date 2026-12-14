package com.cloze.contract;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Every query takes the organizationId: there is no tenant-blind read on purpose. */
public interface ContractRepository extends JpaRepository<Contract, UUID> {

    List<Contract> findAllByOrganizationIdOrderByCreatedAtDesc(UUID organizationId);

    Optional<Contract> findByIdAndOrganizationId(UUID id, UUID organizationId);

    boolean existsByIdAndOrganizationId(UUID id, UUID organizationId);

    @Modifying
    @Query("delete from Contract c where c.id = :id and c.organizationId = :organizationId")
    int deleteByIdAndOrganizationId(UUID id, UUID organizationId);

    @Transactional
    @Modifying
    @Query("""
            update Contract c set c.status = :status, c.failureReason = :failureReason, c.updatedAt = instant
            where c.id = :id and c.organizationId = :organizationId""")
    int updateStatus(UUID id, UUID organizationId, ContractStatus status, String failureReason);
}
