import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { exhaustMap, retry, switchMap, takeWhile, throwError, timer } from 'rxjs';
import { ApiError, ContractResponse, errorMessage } from '../api';
import { ContractApi } from '../contracts/contract-api.service';
import { STATUS_LABEL, isPending } from '../format';
import { Icon } from '../icon';
import { AnalysisPanel } from './analysis-panel';
import { AskPanel } from './ask-panel';
import { DocTarget } from './doc-target';
import { PdfPane } from './pdf-pane';

const POLL_MS = 2000;

type Tab = 'summary' | 'risks' | 'ask';

@Component({
  selector: 'app-audit',
  imports: [RouterLink, AnalysisPanel, AskPanel, PdfPane, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar">
      <a class="btn ghost icon-only" routerLink="/" aria-label="Retour aux contrats"><app-icon name="back" /></a>
      <a class="wordmark" routerLink="/">Cloze</a>
      <span class="crumb muted">/</span>
      <span class="crumb title">{{ contract()?.title }}</span>
      @if (contract(); as c) {
        <span class="status" [attr.data-status]="c.status">{{ statusLabel() }}</span>
      }
    </header>

    @if (error(); as message) {
      <p class="callout error page" role="alert"><app-icon name="alert" />{{ message }}</p>
    }

    @if (contract(); as c) {
      <div class="audit">
        <section class="side" aria-label="Audit">
          <div class="side-head">
            @switch (c.status) {
              @case ('FAILED') {
                <p class="callout error" role="alert"><app-icon name="alert" />{{ c.failureReason ?? 'L’indexation a échoué' }}</p>
              }
              @case ('READY') {}
              @default {
                <div class="callout notice" role="status">
                  <p>Indexation en cours : l’analyse et les questions seront disponibles ensuite</p>
                  <span class="progress" aria-hidden="true"></span>
                </div>
              }
            }
            <p class="disclaimer small">Aide à l’analyse, pas un conseil juridique : vérifiez chaque point dans le document.</p>
            <div class="tabs" role="tablist">
              @for (t of tabs; track t.id) {
                <button type="button" role="tab" [attr.aria-selected]="tab() === t.id" (click)="tab.set(t.id)">{{ t.label }}</button>
              }
            </div>
          </div>
          <div class="side-body">
            <!-- hidden, not removed: switching tab must not abort a running analysis or answer -->
            <app-analysis-panel [hidden]="tab() === 'ask'" [view]="tab() === 'risks' ? 'risks' : 'summary'" [contractId]="c.id"
                                [ready]="ready()" [current]="target()" (cite)="target.set($event)" />
            <app-ask-panel [hidden]="tab() !== 'ask'" [contractId]="c.id" [ready]="ready()" (cite)="target.set($event)" />
          </div>
        </section>

        <section class="doc-pane" aria-label="Document">
          @if (!isPdf()) {
            <div class="empty-state">
              <app-icon name="file" />
              <p class="empty-title">Aperçu réservé aux PDF</p>
              <p class="muted">Les citations de ce document Word renvoient à sa section, sans numéro de page</p>
            </div>
          } @else if (pdf(); as blob) {
            <app-pdf-pane [src]="blob" [target]="target()" />
          } @else if (fileError(); as message) {
            <p class="callout error" role="alert"><app-icon name="alert" />{{ message }}</p>
          } @else {
            <div class="doc-skeleton" role="status">
              <span class="sr-only">Chargement du document</span>
              <div class="sheet" aria-hidden="true">
                @for (i of [1, 2, 3, 4, 5, 6, 7]; track i) {
                  <span class="skeleton"></span>
                }
              </div>
            </div>
          }
        </section>
      </div>
    }
  `,
})
export class AuditPage {
  private readonly api = inject(ContractApi);
  private readonly destroyRef = inject(DestroyRef);

  /** Route parameter :id */
  readonly id = input.required<string>();

  readonly contract = signal<ContractResponse | null>(null);
  readonly error = signal<string | null>(null);
  readonly pdf = signal<Blob | null>(null);
  readonly fileError = signal<string | null>(null);
  readonly tab = signal<Tab>('summary');
  protected readonly tabs: readonly { id: Tab; label: string }[] = [
    { id: 'summary', label: 'Fiche synthétique' },
    { id: 'risks', label: 'Clauses à risque' },
    { id: 'ask', label: 'Assistant Q&A' },
  ];
  readonly target = signal<DocTarget | null>(null);

  readonly ready = computed(() => this.contract()?.status === 'READY');
  readonly isPdf = computed(() => this.contract()?.fileName.toLowerCase().endsWith('.pdf') ?? false);
  readonly statusLabel = computed(() => {
    const c = this.contract();
    return c ? STATUS_LABEL[c.status] : '';
  });

  private fileRequested = false;

  constructor() {
    // status until READY or FAILED; exhaustMap: a slow answer is never overtaken by the next poll
    toObservable(this.id)
      .pipe(
        switchMap((id) =>
          timer(0, POLL_MS).pipe(
            // a network blip (status 0) must not stop the tracking for good; a 404 or 401 must
            exhaustMap(() =>
              this.api.get(id).pipe(
                retry({
                  count: 3,
                  delay: (e: unknown) => (e instanceof ApiError && e.status === 0 ? timer(POLL_MS) : throwError(() => e)),
                }),
              ),
            ),
            takeWhile((c) => isPending(c.status), true),
          ),
        ),
        takeUntilDestroyed(),
      )
      .subscribe({
        next: (c) => {
          this.contract.set(c);
          if (!this.fileRequested && this.isPdf()) {
            this.fileRequested = true;
            this.loadFile(c.id);
          }
        },
        error: (e: unknown) => this.error.set(errorMessage(e)),
      });
  }

  private loadFile(id: string): void {
    this.api
      .file(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (blob) => this.pdf.set(blob),
        error: (e: unknown) => this.fileError.set(errorMessage(e)),
      });
  }
}
