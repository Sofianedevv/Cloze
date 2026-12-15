import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { ApiError } from '../api';
import { AuthService } from './auth.service';
import { authGuard } from './auth.guard';
import { authInterceptor, errorInterceptor } from './interceptors';

const SESSION = { token: 'jwt-123', expiresAt: new Date(Date.now() + 3600_000).toISOString(), email: 'a@b.test' };

describe('auth and error interceptors', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let auth: AuthService;
  let router: Router;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
  });

  afterEach(() => backend.verify());

  function logIn(): void {
    auth.login('a@b.test', 'pw').subscribe();
    backend.expectOne('/api/auth/login').flush(SESSION);
  }

  it('sends the token on API calls once logged in, never on the login call', () => {
    auth.login('a@b.test', 'pw').subscribe();
    const login = backend.expectOne('/api/auth/login');
    expect(login.request.headers.has('Authorization')).toBe(false);
    expect(login.request.body).toEqual({ email: 'a@b.test', password: 'pw' });
    login.flush(SESSION);

    http.get('/api/contracts').subscribe();
    expect(backend.expectOne('/api/contracts').request.headers.get('Authorization')).toBe('Bearer jwt-123');
  });

  it('turns a ProblemDetail into an ApiError with its detail', () => {
    logIn();
    let error: unknown;
    http.get('/api/contracts/x').subscribe({ error: (e) => (error = e) });
    backend.expectOne('/api/contracts/x').flush(
      { status: 404, title: 'Not Found', detail: 'Contrat introuvable.' },
      { status: 404, statusText: 'Not Found' },
    );

    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(404);
    expect((error as ApiError).message).toBe('Contrat introuvable.');
    expect(auth.isAuthenticated()).toBe(true);
  });

  it('reads the ProblemDetail of a text request (the Q&A stream)', () => {
    let error: unknown;
    http.post('/api/contracts/x/ask/stream', {}, { responseType: 'text' }).subscribe({ error: (e) => (error = e) });
    backend.expectOne('/api/contracts/x/ask/stream').flush('{"status":429,"detail":"Quota reached"}', {
      status: 429,
      statusText: 'Too Many Requests',
    });

    expect((error as ApiError).message).toBe('Quota reached');
  });

  it('ends the session and goes to login on 401', () => {
    logIn();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    http.get('/api/contracts').subscribe({ error: () => undefined });
    backend.expectOne('/api/contracts').flush({ status: 401, detail: 'Authentication required' }, { status: 401, statusText: 'Unauthorized' });

    expect(auth.isAuthenticated()).toBe(false);
    expect(sessionStorage.getItem('cloze.session')).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login'], expect.anything());
  });

  it('keeps the login page on a wrong password', () => {
    const navigate = vi.spyOn(router, 'navigate');
    let error: unknown;
    auth.login('a@b.test', 'bad').subscribe({ error: (e) => (error = e) });
    backend.expectOne('/api/auth/login').flush({ status: 401, detail: 'E-mail ou mot de passe incorrect.' }, { status: 401, statusText: 'Unauthorized' });

    expect((error as ApiError).message).toBe('E-mail ou mot de passe incorrect.');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('guard redirects to login without a valid token', () => {
    const run = () => TestBed.runInInjectionContext(() => authGuard({} as never, { url: '/contracts/1' } as never));

    expect(router.serializeUrl(run() as never)).toBe('/login?returnUrl=%2Fcontracts%2F1');
    logIn();
    expect(run()).toBe(true);
  });

  it('treats an expired session as logged out', () => {
    auth.login('a@b.test', 'pw').subscribe();
    backend.expectOne('/api/auth/login').flush({ ...SESSION, expiresAt: new Date(Date.now() - 1000).toISOString() });

    expect(auth.isAuthenticated()).toBe(false);
    http.get('/api/contracts').subscribe();
    expect(backend.expectOne('/api/contracts').request.headers.has('Authorization')).toBe(false);
  });
});
