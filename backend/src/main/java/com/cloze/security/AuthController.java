package com.cloze.security;

import com.cloze.security.TokenService.IssuedToken;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    public record LoginRequest(@NotBlank @Size(max = 320) String email, @NotBlank @Size(max = 200) String password) {}

    /** No organizationId nor role: the server creates the organization, the client never picks one. */
    public record RegisterRequest(@NotBlank @Email @Size(max = 320) String email,
                                  @NotBlank @Size(min = 12, max = RegistrationService.MAX_PASSWORD_BYTES) String password,
                                  @NotBlank @Size(max = 200) String organizationName) {}

    private final TokenService tokens;
    private final RegistrationService registration;

    public AuthController(TokenService tokens, RegistrationService registration) {
        this.tokens = tokens;
        this.registration = registration;
    }

    @PostMapping("/login")
    IssuedToken login(@Valid @RequestBody LoginRequest request) {
        return tokens.login(request.email(), request.password());
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    IssuedToken register(@Valid @RequestBody RegisterRequest request) {
        return registration.register(request.email(), request.password(), request.organizationName());
    }
}
