package com.cloze.security;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.time.Duration;

/**
 * @param jwtSecret HMAC-SHA256 key: 32 bytes at least, the minimum HS256 accepts
 * @param tokenTtl  lifetime of a login token; there is no refresh, the user logs in again
 */
@Validated
@ConfigurationProperties("cloze.security")
public record JwtProperties(@NotNull @Size(min = 32) String jwtSecret, @NotNull Duration tokenTtl) {

    SecretKey key() {
        return new SecretKeySpec(jwtSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
    }
}
