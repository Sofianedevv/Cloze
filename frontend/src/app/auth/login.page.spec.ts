import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { authInterceptor, errorInterceptor } from './interceptors';
import { LoginPage } from './login.page';

const SESSION = { token: 't', expiresAt: new Date(Date.now() + 3600_000).toISOString(), email: 'a@b.test' };

describe('LoginPage', () => {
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

  function login(returnUrl?: string): HTMLElement {
    const fixture = TestBed.createComponent(LoginPage);
    if (returnUrl) fixture.componentRef.setInput('returnUrl', returnUrl);
    fixture.componentInstance.email.set(' a@b.test ');
    fixture.componentInstance.password.set('pw');
    fixture.componentInstance.submit();
    return fixture.nativeElement;
  }

  it('logs in and goes back to the page that required it', () => {
    login('/contracts/c1');
    const req = backend.expectOne('/api/auth/login');
    expect(req.request.body).toEqual({ email: 'a@b.test', password: 'pw' });
    req.flush(SESSION);

    expect(navigate).toHaveBeenCalledWith('/contracts/c1');
  });

  it.each(['//evil.example', 'https://evil.example', '/login?returnUrl=/x'])('ignores the return URL %s', (url) => {
    login(url);
    backend.expectOne('/api/auth/login').flush(SESSION);

    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('shows a failed login next to the fields and lets the user retry', () => {
    const fixture = TestBed.createComponent(LoginPage);
    fixture.componentInstance.email.set('a@b.test');
    fixture.componentInstance.password.set('wrong');
    fixture.componentInstance.submit();
    expect(fixture.componentInstance.busy()).toBe(true);

    backend
      .expectOne('/api/auth/login')
      .flush({ status: 401, detail: 'E-mail ou mot de passe incorrect.' }, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('#login-error[role=alert]')?.textContent).toContain('E-mail ou mot de passe incorrect.');
    expect(el.querySelector('input[name=password]')?.getAttribute('aria-invalid')).toBe('true');
    expect(el.querySelector('input[name=password]')?.getAttribute('aria-describedby')).toBe('login-error');
    expect(fixture.componentInstance.busy()).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
  });
});
