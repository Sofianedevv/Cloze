package com.cloze.contract;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Deletes the contracts kept longer than their organization's retention. The file, chunks (embeddings included) and
 * analyses go with them (ON DELETE CASCADE); only organization_llm_usage stays, which holds counters, no document data.
 */
@Component
public class ContractRetentionPurge {

    private static final Logger log = LoggerFactory.getLogger(ContractRetentionPurge.class);

    private final JdbcTemplate jdbc;

    public ContractRetentionPurge(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** cloze.retention.purge-cron, "-" turns it off. Returns the number of contracts deleted. */
    @Scheduled(cron = "${cloze.retention.purge-cron}")
    public int purgeExpired() {
        // shortcut: one statement for every expired contract; batch it if a purge ever has to delete millions of rows
        int deleted = jdbc.update("""
                delete from contracts c using organizations o
                where o.id = c.organization_id and c.created_at + make_interval(days => o.retention_days) <= now()""");
        // counts only: titles and file names may contain personal data
        log.info("Retention purge: {} expired contract(s) deleted", deleted);
        return deleted;
    }
}
