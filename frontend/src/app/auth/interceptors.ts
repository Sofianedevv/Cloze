import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { toApiError } from '../api';
import { AuthService } from './auth.service';

export const LOGIN_URL = '/api/auth/login';

/** Adds the bearer token to API calls, the Q&A stream included (it goes through HttpClient too). */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).token();
  if (!token || !req.url.startsWith('/api/') || req.url === LOGIN_URL) {
    return next(req);
  }
  return next(req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};

/** Turns every HTTP failure into an ApiError carrying the ProblemDetail message; 401 ends the session. */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return next(req).pipe(
    catchError((e: unknown) => {
      if (!(e instanceof HttpErrorResponse)) {
        return throwError(() => e);
      }
      // a failed login is a wrong password, not an expired session
      if (e.status === 401 && req.url !== LOGIN_URL) {
        auth.logout();
        router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
      }
      return throwError(() => toApiError(e));
    }),
  );
};
