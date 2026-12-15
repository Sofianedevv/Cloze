import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { authInterceptor, errorInterceptor } from '../auth/interceptors';
import { Citation, ContractAnalysisResponse, RiskClause } from '../api';
import { AnalysisPanel } from './analysis-panel';
import { DocTarget } from './doc-target';

const citation = (page: number, quote: string, verified = true): Citation => ({
  chunkId: 'k' + page,
  pageNumber: page,
  quote,
  verificationStatus: verified ? 'VERIFIED' : 'UNVERIFIED',
  similarityScore: verified ? 1 : 0.4,
});
const risk = (ruleCode: string, severity: RiskClause['severity'], page: number): RiskClause => ({
  ruleCode,
  severity,
  explanation: `Explication ${ruleCode}`,
  citation: citation(page, `Clause ${ruleCode}`, severity !== 'LOW'),
});

const ANALYSIS: ContractAnalysisResponse = {
  runId: 'r1',
  summary: {
    parties: [{ statement: 'Acme SAS (fournisseur)', citation: citation(1, 'Acme SAS, ci-après le Fournisseur') }],
    amounts: [],
    deadlines: [],
    penalties: [],
    termination: [],
    intellectualProperty: [],
  },
  risks: [risk('AUTO_RENEWAL', 'MEDIUM', 3), risk('UNLIMITED_LIABILITY', 'CRITICAL', 7), risk('LATE_FEES', 'LOW', 5)],
  attempts: 1,
  promptTokens: 4000,
  completionTokens: 812,
  latencyMs: 12400,
  estimatedCostUsd: 0.0029,
  createdAt: '2026-12-15T09:30:00Z',
};

describe('AnalysisPanel', () => {
  let fixture: ComponentFixture<AnalysisPanel>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  beforeEach(() => {
    // the app's own HTTP setup: errors reach the component as ApiError
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AnalysisPanel);
    fixture.componentRef.setInput('contractId', 'c1');
    fixture.componentRef.setInput('ready', true);
    el = fixture.nativeElement;
  });

  afterEach(() => backend.verify());

  /** Opens the panel; the server answers the read of the latest analysis (204 when there is none). */
  function open(saved: ContractAnalysisResponse | null = null): void {
    fixture.detectChanges();
    const req = backend.expectOne('/api/contracts/c1/analysis');
    expect(req.request.method).toBe('GET');
    if (saved) {
      req.flush(saved);
    } else {
      req.flush(null, { status: 204, statusText: 'No Content' });
    }
    fixture.detectChanges();
  }

  function runAnalysis(): void {
    open();
    (el.querySelector('.panel-actions button') as HTMLButtonElement).click();
    const req = backend.expectOne('/api/contracts/c1/analysis');
    expect(req.request.method).toBe('POST');
    req.flush(ANALYSIS);
    fixture.detectChanges();
  }

  const riskCodes = () => Array.from(el.querySelectorAll('.risk header .mono')).map((n) => n.textContent?.trim());

  function showRisks(): void {
    fixture.componentRef.setInput('view', 'risks');
    fixture.detectChanges();
  }

  it('shows the summary, the run tokens, latency and cost, and the risks most severe first', () => {
    runAnalysis();

    expect(el.textContent).toContain('Acme SAS (fournisseur)');
    expect(el.textContent).toContain('Non mentionné dans le document');
    const finops = Array.from(el.querySelectorAll('.finops div'))
      .map((d) => `${d.querySelector('dt')!.textContent} ${d.querySelector('dd')!.textContent!.replace(/\s+/g, ' ')}`)
      .join(' · ');
    expect(finops).toContain('Prompt 4 000');
    expect(finops).toContain('Complétion 812');
    expect(finops).toContain('Latence 12,4 s');
    expect(finops).toContain('Coût estimé 0,0029 $US');
    expect(el.querySelector('.risk')).toBeNull();

    showRisks();
    expect(riskCodes()).toEqual(['UNLIMITED_LIABILITY', 'AUTO_RENEWAL', 'LATE_FEES']);
    expect(el.textContent).not.toContain('Acme SAS (fournisseur)');
  });

  it('filters risks by severity', () => {
    runAnalysis();
    showRisks();
    const chip = (label: string) =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('.chip')).find((b) => b.textContent?.includes(label))!;

    chip('Critique').click();
    fixture.detectChanges();
    expect(riskCodes()).toEqual(['UNLIMITED_LIABILITY']);
    expect(chip('Élevée').disabled).toBe(true);

    chip('Toutes').click();
    fixture.detectChanges();
    expect(riskCodes()).toHaveLength(3);
  });

  it('badges each citation and sends its page and quote to the viewer', () => {
    const cited: DocTarget[] = [];
    fixture.componentInstance.cite.subscribe((t) => cited.push(t));
    runAnalysis();
    showRisks();

    const badges = Array.from(el.querySelectorAll('.risk .badge')).map((b) => b.textContent?.trim());
    expect(badges).toEqual(['Vérifiée', 'Vérifiée', 'Non vérifiée']);

    (el.querySelector('.risk .cite') as HTMLButtonElement).click();
    expect(cited).toEqual([{ page: 7, quote: 'Clause UNLIMITED_LIABILITY' }]);

    // the viewer now shows that passage: its citation is marked, the others are not
    fixture.componentRef.setInput('current', cited[0]);
    fixture.detectChanges();
    const active = Array.from(el.querySelectorAll('.risk .cite')).map((b) => b.classList.contains('active'));
    expect(active).toEqual([true, false, false]);
  });

  it('shows the error of a failed analysis', () => {
    open();
    (el.querySelector('.panel-actions button') as HTMLButtonElement).click();
    backend
      .expectOne('/api/contracts/c1/analysis')
      .flush({ status: 502, detail: 'Le modèle de langage n’a pas produit d’analyse valide après 3 tentatives. Réessayez plus tard.' }, { status: 502, statusText: 'Bad Gateway' });
    fixture.detectChanges();

    expect(el.querySelector('[role=alert]')?.textContent).toContain('n’a pas produit d’analyse valide');
    expect(fixture.componentInstance.running()).toBe(false);
  });

  it('shows the latest saved analysis without running a new one', () => {
    open(ANALYSIS);

    expect(el.textContent).toContain('Acme SAS (fournisseur)');
    expect(el.textContent).toContain('Analyse du');
    expect(el.querySelector('.panel-actions button')?.textContent).toContain('Relancer l’analyse');
    backend.expectNone({ method: 'POST', url: '/api/contracts/c1/analysis' });
  });

  it('offers a first analysis when none was saved', () => {
    open();

    const button = el.querySelector('.panel-actions button') as HTMLButtonElement;
    expect(button.textContent).toContain('Lancer l’analyse');
    expect(button.disabled).toBe(false);
    expect(el.textContent).toContain('Fiche synthétique');
  });

  it('keeps the run button disabled while the saved analysis loads, and shows a failed read', () => {
    fixture.detectChanges();
    expect((el.querySelector('.panel-actions button') as HTMLButtonElement).disabled).toBe(true);

    backend.expectOne('/api/contracts/c1/analysis').flush({ status: 500, detail: 'Erreur inattendue.' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();

    expect(el.querySelector('[role=alert]')?.textContent).toContain('Erreur inattendue.');
    expect((el.querySelector('.panel-actions button') as HTMLButtonElement).disabled).toBe(false);
  });

  it('reads nothing until the contract is indexed', () => {
    fixture.componentRef.setInput('ready', false);
    fixture.detectChanges();
    backend.expectNone('/api/contracts/c1/analysis');

    fixture.componentRef.setInput('ready', true);
    open(ANALYSIS);
    expect(el.textContent).toContain('Acme SAS (fournisseur)');
  });

  it('drops a pending run when another contract is shown', () => {
    open();
    (el.querySelector('.panel-actions button') as HTMLButtonElement).click();
    const pending = backend.expectOne({ method: 'POST', url: '/api/contracts/c1/analysis' });

    fixture.componentRef.setInput('contractId', 'c2');
    fixture.detectChanges();
    backend.expectOne({ method: 'GET', url: '/api/contracts/c2/analysis' }).flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();

    expect(pending.cancelled).toBe(true);
    expect(fixture.componentInstance.running()).toBe(false);
    expect(fixture.componentInstance.analysis()).toBeNull();
    expect(el.textContent).not.toContain('Acme SAS (fournisseur)');
  });
});
