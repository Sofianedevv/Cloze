import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { exhaustMap, retry, switchMap, takeWhile, throwError, timer } from 'rxjs';
import { ApiError, ContractResponse, errorMessage } from '../api';
import { ContractApi } from '../contracts/contract-api.service';
import { STATUS_LABEL, isPending } from '../format';
import { AnalysisPanel } from './analysis-panel';
import { AskPanel } from './ask-panel';
import { DocTarget } from './doc-target';
import { PdfPane } from './pdf-pane';

const POLL_MS = 2000;

@Component({
  selector: 'app-audit',
  imports: [RouterLink, AnalysisPanel, AskPanel, PdfPane],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar">
      <a class="wordmark" routerLink="/">Cloze</a>
      <span class="crumb muted">/</span>
      <span class="crumb title">{{ contract()?.title }}</span>
      @if (contract(); as c) {
        <span class="status" [attr.data-status]="c.status">{{ statusLabel() }}</span>
      }
    </header>

    @if (error(); as message) {
      <p class="error page" role="alert">{{ message }}</p>
    }

    @if (contract(); as c) {
      <div class="audit">
        <section class="doc-pane" aria-label="Document">
          @if (!isPdf()) {
            <div class="empty">
              <p>Aperçu réservé aux PDF</p>
              <p class="muted">Les citations de ce document Word renvoient à sa section, sans numéro de page</p>
            </div>
          } @else if (pdf(); as blob) {
            <app-pdf-pane [src]="blob" [target]="target()" />
          } @else if (fileError(); as message) {
            <p class="error" role="alert">{{ message }}</p>
          } @else {
            <p class="muted empty">Chargement du document</p>
          }
        </section>

        <section class="side">
          @switch (c.status) {
            @case ('FAILED') {
              <p class="error" role="alert">{{ c.failureReason ?? 'L’indexation a échoué' }}</p>
            }
            @case ('READY') {}
            @default {
              <p class="notice live" role="status">Indexation en cours : l’analyse et les questions seront disponibles ensuite</p>
            }
          }

          <div class="tabs" role="tablist">
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'analysis'" (click)="tab.set('analysis')">Analyse</button>
            <button type="button" role="tab" [attr.aria-selected]="tab() === 'ask'" (click)="tab.set('ask')">Questions</button>
          </div>
          <!-- hidden, not removed: switching tab must not abort a running analysis or answer -->
          <app-analysis-panel [hidden]="tab() !== 'analysis'" [contractId]="c.id" [ready]="ready()" (cite)="target.set($event)" />
          <app-ask-panel [hidden]="tab() !== 'ask'" [contractId]="c.id" [ready]="ready()" (cite)="target.set($event)" />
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
  readonly tab = signal<'analysis' | 'ask'>('analysis');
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
