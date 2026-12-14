package com.cloze.security;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

/** Principal of every authenticated request: the tenant always comes from here, never from the request. */
public record AuthenticatedUser(UUID id, UUID organizationId, String email, String passwordHash) implements UserDetails {

    @Override
    public String getUsername() { return email; }

    @Override
    public String getPassword() { return passwordHash; }

    @Override
    public Collection<? extends GrantedAuthority> getAuthorities() { return List.of(); }
}
