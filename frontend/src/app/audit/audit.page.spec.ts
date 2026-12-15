import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ContractResponse } from '../api';
import { authInterceptor, errorInterceptor } from '../auth/interceptors';
import { AuditPage } from './audit.page';
import { DocTarget } from './doc-target';
import { PdfPane } from './pdf-pane';

// pdf.js does not run in jsdom: the pane is replaced, its inputs are what this page owns
@Component({ selector: 'app-pdf-pane', template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class FakePdfPane {
  readonly src = input.required<Blob>();
  readonly target = input<DocTarget | null>(null);
}

const contract = (status: ContractResponse['status'], fileName = 'bail.pdf'): ContractResponse => ({
  id: 'c1',
  title: 'Bail commercial',
  fileName,
  status,
  failureReason: status === 'FAILED' ? 'Aucun texte trouvé dans le fichier' : null,
  createdAt: '2026-12-14T10:00:00Z',
  updatedAt: '2026-12-14T10:00:00Z',
  expiresAt: '2027-12-14T10:00:00Z',
});

describe('AuditPage', () => {
  let fixture: ComponentFixture<AuditPage>;
  let backend: HttpTestingController;
  let el: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(withInterceptors([authInterceptor, errorInterceptor])), provideHttpClientTesting()],
    });
    TestBed.overrideComponent(AuditPage, { remove: { imports: [PdfPane] }, add: { imports: [FakePdfPane] } });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AuditPage);
    fixture.componentRef.setInput('id', 'c1');
    el = fixture.nativeElement;
  });

  afterEach(() => {
    backend.verify();
    vi.useRealTimers();
  });

  /** First render: toObservable(id) emits, then timer(0) fires the first status request. */
  function start(): void {
    fixture.detectChanges();
    vi.advanceTimersByTime(0);
  }

  function poll(c: ContractResponse): void {
    vi.advanceTimersByTime(2000);
    fixture.detectChanges();
    backend.expectOne('/api/contracts/c1').flush(c);
    fixture.detectChanges();
  }

  /** Once READY, the analysis panel reads the latest saved analysis: none here. */
  function noSavedAnalysis(): void {
    backend.expectOne({ method: 'GET', url: '/api/contracts/c1/analysis' }).flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();
  }

  it('follows indexing until READY, then enables analysis and questions', () => {
    start();
    backend.expectOne('/api/contracts/c1').flush(contract('PROCESSING'));
    fixture.detectChanges();
    backend.expectOne('/api/contracts/c1/file').flush(new Blob(['%PDF-']));
    fixture.detectChanges();

    expect(el.textContent).toContain('Indexation en cours');
    expect((el.querySelector('.panel-actions button') as HTMLButtonElement).disabled).toBe(true);

    poll(contract('READY'));
    noSavedAnalysis();
    expect(el.textContent).not.toContain('Indexation en cours');
    expect(el.querySelector('.topbar .status')?.textContent).toContain('Prêt');
    expect((el.querySelector('.panel-actions button') as HTMLButtonElement).disabled).toBe(false);

    // READY is final: polling stops
    vi.advanceTimersByTime(10_000);
    backend.expectNone('/api/contracts/c1');
  });

  it('shows the failure reason and stops polling', () => {
    start();
    backend.expectOne('/api/contracts/c1').flush(contract('FAILED'));
    fixture.detectChanges();
    backend.expectOne('/api/contracts/c1/file').flush(new Blob(['%PDF-']));
    fixture.detectChanges();

    expect(el.querySelector('.side [role=alert]')?.textContent).toContain('Aucun texte trouvé dans le fichier');
    vi.advanceTimersByTime(10_000);
    backend.expectNone('/api/contracts/c1');
  });

  it('does not download a DOCX it cannot display', () => {
    start();
    backend.expectOne('/api/contracts/c1').flush(contract('READY', 'contrat.docx'));
    fixture.detectChanges();
    noSavedAnalysis();

    backend.expectNone('/api/contracts/c1/file');
    expect(el.textContent).toContain('Aperçu réservé aux PDF');
  });

  it('keeps polling through a network blip', () => {
    start();
    backend.expectOne('/api/contracts/c1').flush(contract('PROCESSING'));
    backend.expectOne('/api/contracts/c1/file').flush(new Blob(['%PDF-']));

    vi.advanceTimersByTime(2000);
    backend.expectOne('/api/contracts/c1').error(new ProgressEvent('error'));
    poll(contract('READY')); // the retry, POLL_MS later
    noSavedAnalysis();

    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(el.querySelector('.topbar .status')?.textContent).toContain('Prêt');
  });

  it('shows 404 for a contract of another organization', () => {
    start();
    backend.expectOne('/api/contracts/c1').flush({ status: 404, detail: 'Contrat introuvable.' }, { status: 404, statusText: 'Not Found' });
    fixture.detectChanges();

    expect(el.querySelector('[role=alert]')?.textContent).toContain('Contrat introuvable.');
  });

  it('stops polling when the page is destroyed', () => {
    start();
    backend.expectOne('/api/contracts/c1').flush(contract('PROCESSING'));
    backend.expectOne('/api/contracts/c1/file').flush(new Blob(['%PDF-']));

    fixture.destroy();
    vi.advanceTimersByTime(10_000);
    backend.expectNone('/api/contracts/c1');
  });
});
