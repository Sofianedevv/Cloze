import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { LoginResponse, RegisterRequest } from '../api';

const STORAGE_KEY = 'cloze.session';

/** Holds the login token for this tab (sessionStorage: closing the tab logs out). */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly session = signal<LoginResponse | null>(readSession());

  readonly email = computed(() => this.session()?.email ?? null);

  /** null once expired: the backend would answer 401 anyway. */
  token(): string | null {
    const session = this.session();
    return session && Date.parse(session.expiresAt) > Date.now() ? session.token : null;
  }

  isAuthenticated(): boolean {
    return this.token() !== null;
  }

  login(email: string, password: string): Observable<void> {
    return this.start(this.http.post<LoginResponse>('/api/auth/login', { email, password }));
  }

  /** Creates a new organization with this user as its first member, then signs in. */
  register(request: RegisterRequest): Observable<void> {
    return this.start(this.http.post<LoginResponse>('/api/auth/register', request));
  }

  private start(call: Observable<LoginResponse>): Observable<void> {
    return call.pipe(
      tap((session) => {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
        this.session.set(session);
      }),
      map(() => undefined),
    );
  }

  logout(): void {
    sessionStorage.removeItem(STORAGE_KEY);
    this.session.set(null);
  }
}

function readSession(): LoginResponse | null {
  const raw = sessionStorage.getItem(STORAGE_KEY);
  return raw ? (JSON.parse(raw) as LoginResponse) : null;
}
