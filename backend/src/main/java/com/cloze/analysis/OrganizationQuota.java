package com.cloze.analysis;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

/**
 * Rate limit of model-backed requests (uploads, questions, analyses) per organization, in fixed clock-hour windows.
 * One upsert checks and counts atomically, so concurrent requests cannot overshoot the limit.
 * shortcut: past windows are never deleted (one tiny row per organization and active hour); purge them if the table grows.
 */
@Component
public class OrganizationQuota {

    private final JdbcTemplate jdbc;
    private final AnalysisProperties properties;

    public OrganizationQuota(JdbcTemplate jdbc, AnalysisProperties properties) {
        this.jdbc = jdbc;
        this.properties = properties;
    }

    /** Counts one request, or throws 429 when the organization has used its requests for this hour. */
    public void acquire(UUID organizationId) {
        boolean counted = !jdbc.queryForList("""
                        insert into organization_llm_usage (organization_id, window_start, requests)
                        values (?, date_trunc('hour', now()), 1)
                        on conflict (organization_id, window_start) do update set requests = organization_llm_usage.requests + 1
                        where organization_llm_usage.requests < ?
                        returning requests""",
                Integer.class, organizationId, properties.orgRequestsPerHour()).isEmpty();
        if (!counted) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Votre organisation a atteint sa limite horaire d’imports, de questions et d’analyses. Réessayez à l’heure suivante.");
        }
    }
}
