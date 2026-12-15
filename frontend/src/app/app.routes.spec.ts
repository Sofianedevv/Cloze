import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from './app.routes';
import { LoginPage } from './auth/login.page';
import { RegisterPage } from './auth/register.page';
import { ContractsPage } from './contracts/contracts.page';
import { LandingPage } from './landing/landing.page';
import { LegalPage } from './legal/legal.page';

const SESSION = { token: 't', expiresAt: new Date(Date.now() + 3600_000).toISOString(), email: 'a@b.test' };

describe('routes', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  // AuthService reads the session once, when created: set it before the first inject
  async function harness(signedIn: boolean): Promise<RouterTestingHarness> {
    if (signedIn) sessionStorage.setItem('cloze.session', JSON.stringify(SESSION));
    TestBed.configureTestingModule({
      providers: [provideRouter(routes, withComponentInputBinding()), provideHttpClient(), provideHttpClientTesting()],
    });
    return RouterTestingHarness.create();
  }

  it('serves the public landing at / when signed out', async () => {
    const h = await harness(false);
    expect(await h.navigateByUrl('/')).toBeInstanceOf(LandingPage);
  });

  it('serves the workspace at / once signed in', async () => {
    const h = await harness(true);
    expect(await h.navigateByUrl('/')).toBeInstanceOf(ContractsPage);
    TestBed.inject(HttpTestingController).expectOne('/api/contracts');
  });

  it('sends a signed-out visitor of a private page to login, keeping where they were going', async () => {
    const h = await harness(false);
    expect(await h.navigateByUrl('/contracts/c1')).toBeInstanceOf(LoginPage);
    expect(TestBed.inject(Router).url).toBe('/login?returnUrl=%2Fcontracts%2Fc1');
  });

  it('sends a signed-in user away from the login page to the workspace', async () => {
    const h = await harness(true);
    expect(await h.navigateByUrl('/login')).toBeInstanceOf(ContractsPage);
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('serves the sign-up page to visitors only', async () => {
    expect(await (await harness(false)).navigateByUrl('/register')).toBeInstanceOf(RegisterPage);
    TestBed.resetTestingModule();
    sessionStorage.clear();
    const h = await harness(true);
    expect(await h.navigateByUrl('/register')).toBeInstanceOf(ContractsPage);
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('serves the legal pages signed out and signed in', async () => {
    const page = await (await harness(false)).navigateByUrl('/legal/confidentialite', LegalPage);
    expect(page.doc()).toBe('confidentialite');
    TestBed.resetTestingModule();
    sessionStorage.clear();
    expect(await (await harness(true)).navigateByUrl('/legal/cgu')).toBeInstanceOf(LegalPage);
  });

  it('sends unknown paths to /', async () => {
    const h = await harness(false);
    expect(await h.navigateByUrl('/nope')).toBeInstanceOf(LandingPage);
  });
});
