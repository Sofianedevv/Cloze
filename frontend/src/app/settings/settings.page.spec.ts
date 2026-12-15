import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { authInterceptor, errorInterceptor } from '../auth/interceptors';
import { SettingsPage } from './settings.page';

const SESSION = { token: 't', expiresAt: new Date(Date.now() + 3600_000).toISOString(), email: 'a@b.test' };

describe('SettingsPage', () => {
  let fixture: ComponentFixture<SettingsPage>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  beforeEach(async () => {
    sessionStorage.setItem('cloze.session', JSON.stringify(SESSION));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SettingsPage);
    fixture.detectChanges();
    el = fixture.nativeElement;
    backend.expectOne({ method: 'GET', url: '/api/organization' }).flush({ name: 'Cabinet Alpha', retentionDays: 365 });
    await settle();
  });

  afterEach(() => {
    backend.verify();
    sessionStorage.clear();
  });

  async function settle(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function type(selector: string, value: string): Promise<void> {
    const input = el.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  const button = (label: string) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === label)!;

  it('shows the organization retention and saves a new one', async () => {
    expect(el.textContent).toContain('Cabinet Alpha');
    expect(el.querySelector<HTMLInputElement>('input[name=retentionDays]')!.value).toBe('365');

    await type('input[name=retentionDays]', '90');
    button('Enregistrer').click();

    const req = backend.expectOne({ method: 'PUT', url: '/api/organization/retention' });
    expect(req.request.body).toEqual({ retentionDays: 90 });
    req.flush({ name: 'Cabinet Alpha', retentionDays: 90 });
    await settle();
    expect(el.textContent).toContain('Durée enregistrée : 90 jours');
  });

  it('refuses a duration out of bounds without any request', async () => {
    await type('input[name=retentionDays]', '10');
    expect(button('Enregistrer').disabled).toBe(true);
  });

  it('deletes the organization only after the password and its name, then ends the session', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button('Supprimer l’organisation…').click();
    await settle();
    expect(button('Supprimer définitivement').disabled).toBe(true);

    await type('input[name=organizationName]', 'Cabinet Alpha');
    await type('input[name=password]', 'my-password');
    button('Supprimer définitivement').click();

    const req = backend.expectOne({ method: 'POST', url: '/api/organization/deletion' });
    expect(req.request.body).toEqual({ password: 'my-password', organizationName: 'Cabinet Alpha' });
    req.flush(null, { status: 204, statusText: 'No Content' });
    expect(sessionStorage.getItem('cloze.session')).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/']);
  });

  it('shows a wrong password and keeps the session', async () => {
    button('Supprimer mon compte…').click();
    await settle();
    await type('input[name=password]', 'wrong');
    button('Supprimer définitivement').click();

    backend.expectOne({ method: 'POST', url: '/api/account/deletion' }).flush(
      { status: 403, detail: 'Mot de passe incorrect.' },
      { status: 403, statusText: 'Forbidden' },
    );
    await settle();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Mot de passe incorrect.');
    expect(sessionStorage.getItem('cloze.session')).not.toBeNull();
  });

  it('cancels the deletion without any request', async () => {
    button('Supprimer mon compte…').click();
    await settle();
    button('Annuler').click();
    await settle();
    expect(el.querySelector('input[name=password]')).toBeNull();
  });
});
