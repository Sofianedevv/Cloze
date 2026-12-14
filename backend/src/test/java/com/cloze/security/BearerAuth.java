package com.cloze.security;

import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.web.context.support.WebApplicationContextUtils;

/** Logs in through the real TokenService and sends the token as Authorization: Bearer, like the Angular client. */
public final class BearerAuth {

    private BearerAuth() {
    }

    public static RequestPostProcessor bearer(String email, String password) {
        return request -> {
            TokenService tokens = WebApplicationContextUtils.getRequiredWebApplicationContext(request.getServletContext())
                    .getBean(TokenService.class);
            request.addHeader(HttpHeaders.AUTHORIZATION, "Bearer " + tokens.login(email, password).token());
            return request;
        };
    }
}
