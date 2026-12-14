import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { Subscription, catchError, distinctUntilChanged, filter, finalize, of, switchMap } from 'rxjs';
import { ContractAnalysisResponse, ContractSummary, RiskSeverity, errorMessage } from '../api';
import { ContractApi } from '../contracts/contract-api.service';
import { SEVERITIES, SEVERITY_LABEL, formatDate } from '../format';
import { Icon } from '../icon';
import { CitationButton } from './citation';
import { DocTarget } from './doc-target';
import { RunMeta } from './run-meta';

const SECTIONS: readonly { key: keyof ContractSummary; label: string }[] = [
  { key: 'parties', label: 'Parties' },
  { key: 'amounts', label: 'Montants' },
  { key: 'deadlines', label: 'Échéances' },
  { key: 'penalties', label: 'Pénalités' },
  { key: 'termination', label: 'Résiliation' },
  { key: 'intellectualProperty', label: 'Propriété intellectuelle' },
];

@Component({
  selector: 'app-analysis-panel',
  imports: [CitationButton, Icon, RunMeta],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="panel-actions">
      <button class="btn" [class.primary]="!analysis()" type="button" [disabled]="!ready() || running() || loading()" (click)="run()">
        {{ running() ? 'Analyse en cours…' : analysis() ? 'Relancer l’analyse' : 'Lancer l’analyse' }}
      </button>
      @if (analysis(); as a) {
        <span class="muted">Analyse du {{ date(a.createdAt) }}</span>
        <app-run-meta [promptTokens]="a.promptTokens" [completionTokens]="a.completionTokens" [latencyMs]="a.latencyMs"
                      [costUsd]="a.estimatedCostUsd" [attempts]="a.attempts" />
      }
    </div>
    @if (loading()) {
      <p class="muted" role="status">Chargement de la dernière analyse…</p>
    }
    @if (running()) {
      <div class="progress-note" role="status">
        <span class="progress" aria-hidden="true"></span>
        <p class="muted">Lecture du contrat et vérification de chaque citation, jusqu’à une minute</p>
      </div>
    }
    @if (error(); as message) {
      <p class="callout error" role="alert"><app-icon name="alert" />{{ message }}</p>
    }

    @if (analysis()) {
      @if (view() === 'summary') {
        <div class="fact-grid">
          @for (section of sections(); track section.key) {
            <section class="fact">
              <h3>{{ section.label }}</h3>
              @for (item of section.items; track $index) {
                <div class="statement">
                  <p>{{ item.statement }}</p>
                  <app-citation [citation]="item.citation" [current]="current()" (select)="cite.emit($event)" />
                </div>
              } @empty {
                <p class="muted">Non mentionné dans le document</p>
              }
            </section>
          }
        </div>
      } @else {
        <div class="filters" role="group" aria-label="Filtrer par sévérité">
          <button type="button" class="chip" [class.active]="severity() === null" (click)="severity.set(null)">
            Toutes <span class="mono">{{ riskCount() }}</span>
          </button>
          @for (s of severityFilters(); track s.severity) {
            <button type="button" class="chip" [class.active]="severity() === s.severity" [disabled]="s.count === 0"
                    (click)="severity.set(s.severity)">
              <span class="dot" [attr.data-severity]="s.severity"></span>{{ s.label }} <span class="mono">{{ s.count }}</span>
            </button>
          }
        </div>
        @for (risk of risks(); track $index) {
          <article class="risk">
            <header>
              <span class="sev" [attr.data-severity]="risk.severity">{{ risk.severityLabel }}</span>
              <span class="mono muted">{{ risk.ruleCode }}</span>
            </header>
            <p>{{ risk.explanation }}</p>
            <app-citation [citation]="risk.citation" [current]="current()" (select)="cite.emit($event)" />
          </article>
        } @empty {
          <p class="empty-inline muted">{{ riskCount() === 0 ? 'Aucune règle de risque déclenchée' : 'Aucune clause de cette sévérité' }}</p>
        }
      }
    } @else if (running()) {
      <div class="skeleton-grid" aria-hidden="true">
        @for (i of [1, 2, 3, 4]; track i) {
          <div><span class="skeleton short"></span><span class="skeleton"></span><span class="skeleton"></span></div>
        }
      </div>
    } @else {
      <div class="empty-state">
        <app-icon name="file" />
        @if (view() === 'summary') {
          <p class="empty-title">Fiche synthétique</p>
          <p class="muted">Parties, montants, délais, pénalités, résiliation et propriété intellectuelle, chaque point relié à sa ligne dans le contrat</p>
        } @else {
          <p class="empty-title">Clauses à risque</p>
          <p class="muted">Les règles de risque déclenchées, de la plus critique à la plus faible, chacune avec l’extrait qui la justifie</p>
        }
        <p class="muted">Chaque lancement de l’analyse est facturé</p>
      </div>
    }
  `,
})
export class AnalysisPanel {
  private readonly api = inject(ContractApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly contractId = input.required<string>();
  readonly ready = input.required<boolean>();
  /** Both tabs share one analysis: one run, one cost. */
  readonly view = input<'summary' | 'risks'>('summary');
  readonly current = input<DocTarget | null>(null);
  readonly cite = output<DocTarget>();

  readonly analysis = signal<ContractAnalysisResponse | null>(null);
  readonly running = signal(false);
  /** Reading the saved analysis back: free, no model call. */
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly severity = signal<RiskSeverity | null>(null);

  readonly sections = computed(() => {
    const summary = this.analysis()?.summary;
    return summary ? SECTIONS.map((s) => ({ key: s.key, label: s.label, items: summary[s.key] })) : [];
  });
  readonly riskCount = computed(() => this.analysis()?.risks.length ?? 0);
  readonly severityFilters = computed(() => {
    const risks = this.analysis()?.risks ?? [];
    return SEVERITIES.map((severity) => ({
      severity,
      label: SEVERITY_LABEL[severity],
      count: risks.filter((r) => r.severity === severity).length,
    }));
  });
  /** Most severe first, then in document order. */
  readonly risks = computed(() => {
    const selected = this.severity();
    return (this.analysis()?.risks ?? [])
      .filter((r) => selected === null || r.severity === selected)
      .map((r) => ({ ...r, severityLabel: SEVERITY_LABEL[r.severity] }))
      .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
  });
  protected readonly date = formatDate;
  private runSubscription?: Subscription;

  constructor() {
    // once the contract is indexed, show its latest analysis instead of asking to pay for a new one;
    // the run button stays disabled meanwhile, so no run can be overwritten by the saved one
    toObservable(computed(() => (this.ready() ? this.contractId() : null)))
      .pipe(
        filter((id): id is string => id !== null),
        distinctUntilChanged(),
        switchMap((id) => {
          // another contract: a run still pending belongs to the previous one, its result must never show here
          this.runSubscription?.unsubscribe();
          this.running.set(false);
          this.loading.set(true);
          this.error.set(null);
          this.analysis.set(null);
          return this.api.latestAnalysis(id).pipe(
            // handled per contract: a failed read must not stop the next contract from loading
            catchError((e: unknown) => {
              this.error.set(errorMessage(e));
              return of(null);
            }),
            finalize(() => this.loading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((saved) => this.analysis.set(saved));
  }

  run(): void {
    this.running.set(true);
    this.error.set(null);
    this.runSubscription = this.api
      .analyze(this.contractId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (analysis) => {
          this.analysis.set(analysis);
          this.severity.set(null);
          this.running.set(false);
        },
        error: (e: unknown) => {
          this.error.set(errorMessage(e));
          this.running.set(false);
        },
      });
  }
}
