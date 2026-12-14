package com.cloze.security;

import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.UUID;

/** Checks email + password against the users table and issues the bearer token every other request carries. */
@Service
public class TokenService {

    static final String ORGANIZATION_CLAIM = "org";
    static final String EMAIL_CLAIM = "email";

    public record IssuedToken(String token, Instant expiresAt, String email) {}

    private final ProviderManager authentication;
    private final JwtEncoder encoder;
    private final JwtProperties properties;

    public TokenService(UserDetailsService users, PasswordEncoder passwordEncoder, JwtEncoder encoder, JwtProperties properties) {
        // DaoAuthenticationProvider also hashes for unknown emails, so response time does not reveal which emails exist
        DaoAuthenticationProvider provider = new DaoAuthenticationProvider(users);
        provider.setPasswordEncoder(passwordEncoder);
        this.authentication = new ProviderManager(provider);
        this.encoder = encoder;
        this.properties = properties;
    }

    /** Throws BadCredentialsException (401) when the email or the password is wrong. */
    public IssuedToken login(String email, String password) {
        AuthenticatedUser user = (AuthenticatedUser) authentication
                .authenticate(UsernamePasswordAuthenticationToken.unauthenticated(email, password)).getPrincipal();
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .subject(user.id().toString())
                .claim(ORGANIZATION_CLAIM, user.organizationId().toString())
                .claim(EMAIL_CLAIM, user.email())
                .issuedAt(now)
                .expiresAt(now.plus(properties.tokenTtl()))
                .build();
        Jwt jwt = encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims));
        return new IssuedToken(jwt.getTokenValue(), jwt.getExpiresAt(), user.email());
    }

    /** The token was signed by us: its claims are the identity, the request body never is. */
    static AuthenticatedUser principal(Jwt jwt) {
        return new AuthenticatedUser(UUID.fromString(jwt.getSubject()),
                UUID.fromString(jwt.getClaimAsString(ORGANIZATION_CLAIM)), jwt.getClaimAsString(EMAIL_CLAIM), null);
    }
}
