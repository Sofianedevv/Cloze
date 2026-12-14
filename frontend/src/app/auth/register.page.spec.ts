import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { authInterceptor, errorInterceptor } from './interceptors';
import { RegisterPage } from './register.page';

const SESSION = { token: 't', expiresAt: new Date(Date.now() + 3600_000).toISOString(), email: 'a@b.test' };

describe('RegisterPage', () => {
  let backend: HttpTestingController;
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  });

  afterEach(() => backend.verify());

  function filled(password = 'a-long-password'): ComponentFixture<RegisterPage> {
    const fixture = TestBed.createComponent(RegisterPage);
    fixture.componentInstance.organizationName.set(' Cabinet Martin ');
    fixture.componentInstance.email.set(' a@b.test ');
    fixture.componentInstance.password.set(password);
    fixture.detectChanges();
    return fixture;
  }

  it('creates the account, keeps the session and opens the workspace', () => {
    filled().componentInstance.submit();

    const req = backend.expectOne('/api/auth/register');
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(req.request.body).toEqual({ email: 'a@b.test', password: 'a-long-password', organizationName: 'Cabinet Martin' });
    req.flush(SESSION, { status: 201, statusText: 'Created' });

    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it.each([
    ['a short password', 'short', '12 caractères minimum (5 saisis)'],
    ['a password over 72 bytes', 'é'.repeat(37), 'Mot de passe trop long'],
  ])('blocks %s before calling the API', (_name, password, hint) => {
    const fixture = filled(password);
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('#password-hint')?.textContent).toBe(hint);
    expect(el.querySelector('input[name=password]')?.getAttribute('aria-invalid')).toBe('true');
    expect(el.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
  });

  it('says when the email is taken, links to login, and lets the user retry', () => {
    const fixture = filled();
    fixture.componentInstance.submit();
    expect(fixture.componentInstance.busy()).toBe(true);

    backend
      .expectOne('/api/auth/register')
      .flush({ status: 409, detail: 'An account already exists for this email' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    const alert = el.querySelector('#register-error[role=alert]');
    expect(alert?.textContent).toContain('Un compte existe déjà pour cet e-mail.');
    expect(alert?.querySelector('a')?.getAttribute('href')).toBe('/login');
    expect(el.querySelector('input[name=email]')?.getAttribute('aria-invalid')).toBe('true');
    expect(fixture.componentInstance.busy()).toBe(false);
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows any other server error as sent', () => {
    const fixture = filled();
    fixture.componentInstance.submit();
    backend.expectOne('/api/auth/register').flush({ status: 400, detail: 'Invalid request content.' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('#register-error')?.textContent).toContain('Invalid request content.');
  });
});
