package com.cloze.organization;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

/** Always called with the organization of the authenticated user (from the token), never with one from the request. */
public interface OrganizationRepository extends JpaRepository<Organization, UUID> {

    @Query("select o.retentionDays from Organization o where o.id = :id")
    int retentionDays(UUID id);

    @Transactional
    @Modifying
    @Query("update Organization o set o.retentionDays = :days where o.id = :id")
    int updateRetentionDays(UUID id, int days);
}
