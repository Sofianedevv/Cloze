package com.cloze.contract;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.Optional;
import java.util.UUID;

/** Original files in contract_files; every read is filtered by organization in the query. */
@Repository
class ContractFileStore {

    private final JdbcTemplate jdbc;

    ContractFileStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    void save(UUID contractId, UUID organizationId, byte[] content) {
        jdbc.update("insert into contract_files (contract_id, organization_id, content) values (?, ?, ?)",
                contractId, organizationId, content);
    }

    Optional<byte[]> find(UUID contractId, UUID organizationId) {
        return jdbc.query("select content from contract_files where contract_id = ? and organization_id = ?",
                (rs, i) -> rs.getBytes(1), contractId, organizationId).stream().findFirst();
    }
}
