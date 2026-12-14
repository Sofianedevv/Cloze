package com.cloze.analysis;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Every query takes the organizationId: there is no tenant-blind read on purpose. */
interface RiskRuleRepository extends JpaRepository<RiskRule, UUID> {

    List<RiskRule> findAllByOrganizationIdOrderByCode(UUID organizationId);

    Optional<RiskRule> findByIdAndOrganizationId(UUID id, UUID organizationId);

    long countByOrganizationId(UUID organizationId);

    @Modifying
    @Query("delete from RiskRule r where r.id = :id and r.organizationId = :organizationId")
    int deleteByIdAndOrganizationId(UUID id, UUID organizationId);
}
