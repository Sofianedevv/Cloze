package com.cloze.organization;

import com.cloze.analysis.OrganizationQuota;
import com.cloze.security.AuthenticatedUser;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.UUID;

/**
 * Right to erasure: deletes an organization and everything attached to it, in one transaction. Always the organization
 * of the authenticated user, confirmed by their password: a stolen token alone cannot erase an account.
 */
@Service
public class ErasureService {
    // noRollbackFor: a refused attempt (403, 400, 409) wrote nothing but its quota count, which must stay counted

    private static final Logger log = LoggerFactory.getLogger(ErasureService.class);

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final OrganizationQuota quota;

    public ErasureService(JdbcTemplate jdbc, PasswordEncoder passwordEncoder, OrganizationQuota quota) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.quota = quota;
    }

    /** 403 on a wrong password, 400 when the typed name is not the organization's. */
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void deleteOrganization(AuthenticatedUser user, String password, String organizationName) {
        checkPassword(user, password);
        if (!lockOrganization(user.organizationId()).equals(organizationName.strip())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Le nom saisi ne correspond pas à celui de l'organisation.");
        }
        erase(user.organizationId());
    }

    /**
     * The last member takes the organization with them: its contracts would otherwise belong to nobody. With other
     * members left, 409: their contracts reference uploaders, so removing one member needs a transfer that does not exist yet.
     */
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public void deleteAccount(AuthenticatedUser user, String password) {
        checkPassword(user, password);
        lockOrganization(user.organizationId());
        Integer others = jdbc.queryForObject("select count(*) from users where organization_id = ? and id <> ?",
                Integer.class, user.organizationId(), user.id());
        if (others != null && others > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "D'autres membres utilisent cette organisation : le compte ne peut pas être supprimé seul.");
        }
        erase(user.organizationId());
    }

    /** Every attempt counts in the hourly quota (429 beyond): a stolen token cannot brute-force the password here. */
    private void checkPassword(AuthenticatedUser user, String password) {
        quota.acquire(user.organizationId());
        String hash = jdbc.query("select password_hash from users where id = ? and organization_id = ?",
                rs -> rs.next() ? rs.getString(1) : null, user.id(), user.organizationId());
        if (hash == null || !passwordEncoder.matches(password, hash)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Mot de passe incorrect.");
        }
    }

    /** Row lock: an upload or a quota count of this organization waits, then fails on the foreign key once it is gone. */
    private String lockOrganization(UUID organizationId) {
        return jdbc.queryForObject("select name from organizations where id = ? for update", String.class, organizationId);
    }

    /** Contracts first (file, chunks with their embeddings, analyses cascade), then rules, members, organization (quota cascades). */
    private void erase(UUID organizationId) {
        int contracts = jdbc.update("delete from contracts where organization_id = ?", organizationId);
        jdbc.update("delete from risk_rules where organization_id = ?", organizationId);
        int members = jdbc.update("delete from users where organization_id = ?", organizationId);
        jdbc.update("delete from organizations where id = ?", organizationId);
        // identifiers and counts only: no name, email or title in the logs
        log.info("Organization {} erased: {} contract(s), {} member(s)", organizationId, contracts, members);
    }
}
