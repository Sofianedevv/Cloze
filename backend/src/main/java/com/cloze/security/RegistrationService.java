package com.cloze.security;

import com.cloze.security.TokenService.IssuedToken;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Self sign-up: every new account gets its own new organization, never an existing one. */
@Service
public class RegistrationService {

    /** BCrypt refuses longer passwords (only the first 72 bytes would count). */
    static final int MAX_PASSWORD_BYTES = 72;

    private final JdbcTemplate jdbc;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokens;

    public RegistrationService(JdbcTemplate jdbc, PasswordEncoder passwordEncoder, TokenService tokens) {
        this.jdbc = jdbc;
        this.passwordEncoder = passwordEncoder;
        this.tokens = tokens;
    }

    /** Creates the organization and its first user, then logs them in. 409 when the email is taken, whatever its case. */
    public IssuedToken register(String email, String password, String organizationName) {
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Mot de passe trop long.");
        }
        String normalizedEmail = email.strip().toLowerCase(Locale.ROOT);
        // hashed before the insert: a taken email costs the same time as a free one
        String hash = passwordEncoder.encode(password);
        try {
            // one statement: a duplicate email rolls the organization and its rules back too
            jdbc.update("""
                            with org as (insert into organizations (name) values (?) returning id),
                                 member as (insert into users (organization_id, email, password_hash) select id, ?, ? from org)
                            insert into risk_rules (organization_id, code, title, description, severity)
                            select org.id, d.code, d.title, d.description, d.severity from org cross join default_risk_rules d""",
                    organizationName.strip(), normalizedEmail, hash);
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Un compte existe déjà pour cet e-mail.");
        }
        return tokens.login(normalizedEmail, password);
    }
}
