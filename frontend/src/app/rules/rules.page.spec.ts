import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RiskRule } from '../api';
import { authInterceptor, errorInterceptor } from '../auth/interceptors';
import { MAX_RULES, RulesPage } from './rules.page';

const rule = (code: string, severity: RiskRule['severity'] = 'HIGH', enabled = true): RiskRule => ({
  id: 'id-' + code,
  code,
  title: `Titre ${code}`,
  description: `Description ${code}`,
  severity,
  enabled,
});

describe('RulesPage', () => {
  let fixture: ComponentFixture<RulesPage>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RulesPage);
    fixture.detectChanges();
    el = fixture.nativeElement;
  });

  afterEach(() => backend.verify());

  function load(rules: RiskRule[]): void {
    backend.expectOne({ method: 'GET', url: '/api/risk-rules' }).flush(rules);
    fixture.detectChanges();
  }

  const codes = () => Array.from(el.querySelectorAll('article.rule header .mono')).map((n) => n.textContent?.trim());
  const button = (label: string, scope: ParentNode = el) =>
    Array.from(scope.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.getAttribute('aria-label') === label || b.textContent?.trim() === label,
    )!;
  const card = (code: string) => Array.from(el.querySelectorAll('article.rule')).find((a) => a.textContent?.includes(code))!;

  async function type(selector: string, value: string): Promise<void> {
    const field = el.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('lists the rules with their severity, and warns when there is none', () => {
    load([rule('JURISDICTION', 'LOW'), rule('UNLIMITED_LIABILITY', 'CRITICAL', false)]);

    expect(codes()).toEqual(['JURISDICTION', 'UNLIMITED_LIABILITY']);
    expect(card('UNLIMITED_LIABILITY').querySelector('.sev')?.textContent).toContain('Critique');
    expect(card('UNLIMITED_LIABILITY').textContent).toContain('Désactivée');
    expect(el.textContent).toContain('2 / 50');
  });

  it('says an analysis flags nothing without rules', () => {
    load([]);

    expect(el.querySelector('.empty-state')?.textContent).toContain('l’analyse ne signale aucune clause à risque');
  });

  it('creates a rule from the form, with the code written as the API expects', async () => {
    load([rule('JURISDICTION'), rule('UNLIMITED_LIABILITY')]);
    button('Nouvelle règle').click();
    fixture.detectChanges();
    await fixture.whenStable();

    await type('input[name=code]', 'clause exclusivité');
    expect(el.querySelector<HTMLInputElement>('input[name=code]')!.value).toBe('CLAUSE_EXCLUSIVITE');
    await type('input[name=title]', '  Exclusivité  ');
    await type('textarea[name=description]', 'Le client ne peut traiter avec aucun autre fournisseur.');
    await type('select[name=severity]', 'HIGH');
    button('Créer la règle').click();

    const req = backend.expectOne({ method: 'POST', url: '/api/risk-rules' });
    expect(req.request.body).toEqual({
      code: 'CLAUSE_EXCLUSIVITE',
      title: 'Exclusivité',
      description: 'Le client ne peut traiter avec aucun autre fournisseur.',
      severity: 'HIGH',
    });
    req.flush({ ...req.request.body, id: 'new', enabled: true });
    fixture.detectChanges();

    expect(codes()).toEqual(['CLAUSE_EXCLUSIVITE', 'JURISDICTION', 'UNLIMITED_LIABILITY']);
    expect(el.querySelector('form')).toBeNull();
  });

  it('keeps the form open with the server refusal', async () => {
    load([rule('JURISDICTION')]);
    button('Nouvelle règle').click();
    fixture.detectChanges();
    await fixture.whenStable();
    await type('input[name=code]', 'JURISDICTION');
    await type('input[name=title]', 'Doublon');
    await type('textarea[name=description]', 'Doublon');
    button('Créer la règle').click();

    backend
      .expectOne('/api/risk-rules')
      .flush({ status: 409, detail: 'Une règle de risque avec ce code existe déjà.' }, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();

    expect(el.querySelector('form [role=alert]')?.textContent).toContain('existe déjà');
    expect(button('Créer la règle').disabled).toBe(false);
  });

  it('edits a rule in place without touching its code nor its state', async () => {
    load([rule('JURISDICTION', 'LOW', false)]);
    button('Modifier').click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('input[name=code]')).toBeNull();
    expect(el.querySelector<HTMLInputElement>('input[name=title]')!.value).toBe('Titre JURISDICTION');
    await type('input[name=title]', 'Tribunal éloigné');
    button('Enregistrer').click();

    const req = backend.expectOne({ method: 'PUT', url: '/api/risk-rules/id-JURISDICTION' });
    expect(req.request.body).toEqual({ title: 'Tribunal éloigné', description: 'Description JURISDICTION', severity: 'LOW', enabled: false });
    req.flush({ ...rule('JURISDICTION', 'LOW', false), title: 'Tribunal éloigné' });
    fixture.detectChanges();

    expect(card('JURISDICTION').querySelector('h3')?.textContent).toBe('Tribunal éloigné');
  });

  it('switches a rule off, and shows the stored state when that fails', () => {
    load([rule('JURISDICTION')]);
    const toggle = () => el.querySelector<HTMLButtonElement>('[role=switch]')!;

    toggle().click();
    fixture.detectChanges();
    const req = backend.expectOne({ method: 'PUT', url: '/api/risk-rules/id-JURISDICTION' });
    expect(req.request.body.enabled).toBe(false);
    req.flush(rule('JURISDICTION', 'HIGH', false));
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-checked')).toBe('false');

    toggle().click();
    backend.expectOne('/api/risk-rules/id-JURISDICTION').flush({ status: 500, detail: 'Erreur inattendue.' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Erreur inattendue.');
  });

  it('deletes a rule only once confirmed', () => {
    load([rule('JURISDICTION'), rule('UNLIMITED_LIABILITY')]);

    button('Supprimer JURISDICTION').click();
    fixture.detectChanges();
    backend.expectNone('/api/risk-rules/id-JURISDICTION');
    const confirm = el.querySelector('[role=group]')!;
    expect(confirm.getAttribute('aria-label')).toBe('Supprimer JURISDICTION ?');

    button('Supprimer', confirm).click();
    const req = backend.expectOne('/api/risk-rules/id-JURISDICTION');
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();

    expect(codes()).toEqual(['UNLIMITED_LIABILITY']);
  });

  it('stops adding rules at the limit', () => {
    load(Array.from({ length: MAX_RULES }, (_, i) => rule(`RULE_${String(i).padStart(2, '0')}`)));

    expect(button('Nouvelle règle').disabled).toBe(true);
    expect(el.textContent).toContain(`Limite de ${MAX_RULES} règles atteinte`);
  });
});
