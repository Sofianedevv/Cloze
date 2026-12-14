import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { toApiError } from '../api';
import { AuthService } from './auth.service';

/** Login and sign-up: public calls, where a 401 means wrong credentials, not an expired session. */
const isAuthCall = (url: string): boolean => url.startsWith('/api/auth/');

/** Adds the bearer token to API calls, the Q&A stream included (it goes through HttpClient too). */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(AuthService).token();
  if (!token || !req.url.startsWith('/api/') || isAuthCall(req.url)) {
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
      if (e.status === 401 && !isAuthCall(req.url)) {
        auth.logout();
        router.navigate(['/login'], { queryParams: { returnUrl: router.url } });
      }
      return throwError(() => toApiError(e));
    }),
  );
};
