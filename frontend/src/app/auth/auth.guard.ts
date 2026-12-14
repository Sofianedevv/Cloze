import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthService).isAuthenticated() ||
  inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });

/** `/` is the workspace once signed in; otherwise the router falls through to the public landing. */
export const signedInMatch: CanMatchFn = () => inject(AuthService).isAuthenticated();

/** A signed-in user has nothing to do on the login page. */
export const guestGuard: CanActivateFn = () => !inject(AuthService).isAuthenticated() || inject(Router).createUrlTree(['/']);
