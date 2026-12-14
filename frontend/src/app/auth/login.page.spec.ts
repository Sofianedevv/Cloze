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
});
