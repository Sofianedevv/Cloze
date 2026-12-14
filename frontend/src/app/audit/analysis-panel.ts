import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ContractAnalysisResponse, ContractSummary, RiskSeverity, errorMessage } from '../api';
import { ContractApi } from '../contracts/contract-api.service';
import { SEVERITIES, SEVERITY_LABEL, runMeta } from '../format';
import { CitationButton } from './citation';
import { DocTarget } from './doc-target';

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
  imports: [CitationButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="panel-actions">
      <button class="btn" [class.primary]="!analysis()" type="button" [disabled]="!ready() || running()" (click)="run()">
        {{ running() ? 'Analyse en cours…' : analysis() ? 'Relancer l’analyse' : 'Lancer l’analyse' }}
      </button>
      @if (meta(); as text) {
        <span class="mono muted">{{ text }}</span>
      }
    </div>
    @if (running()) {
      <p class="muted live">Lecture du contrat et vérification de chaque citation, jusqu’à une minute</p>
    }
    @if (error(); as message) {
      <p class="error" role="alert">{{ message }}</p>
    }

    @if (analysis()) {
      <section>
        <h2>Fiche</h2>
        @for (section of sections(); track section.key) {
          <div class="summary-section">
            <h3>{{ section.label }}</h3>
            @for (item of section.items; track $index) {
              <div class="statement">
                <p>{{ item.statement }}</p>
                <app-citation [citation]="item.citation" (select)="cite.emit($event)" />
              </div>
            } @empty {
              <p class="muted">Non mentionné dans le document</p>
            }
          </div>
        }
      </section>

      <section>
        <div class="section-head">
          <h2>Clauses à risque</h2>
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
        </div>
        @for (risk of risks(); track $index) {
          <article class="risk">
            <header>
              <span class="dot" [attr.data-severity]="risk.severity"></span>
              <span class="severity">{{ risk.severityLabel }}</span>
              <span class="mono muted">{{ risk.ruleCode }}</span>
            </header>
            <p>{{ risk.explanation }}</p>
            <app-citation [citation]="risk.citation" (select)="cite.emit($event)" />
          </article>
        } @empty {
          <p class="muted">{{ riskCount() === 0 ? 'Aucune règle de risque déclenchée' : 'Aucune clause de cette sévérité' }}</p>
        }
      </section>
    } @else if (!running()) {
      <p class="muted">L’analyse produit la fiche du contrat et ses clauses à risque, chaque point cité. Chaque lancement est facturé</p>
    }
  `,
})
export class AnalysisPanel {
  private readonly api = inject(ContractApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly contractId = input.required<string>();
  readonly ready = input.required<boolean>();
  readonly cite = output<DocTarget>();

  readonly analysis = signal<ContractAnalysisResponse | null>(null);
  readonly running = signal(false);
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
  readonly meta = computed(() => {
    const a = this.analysis();
    if (!a) return null;
    const attempts = a.attempts > 1 ? ` · ${a.attempts} tentatives` : '';
    return runMeta(a.promptTokens + a.completionTokens, a.latencyMs, a.estimatedCostUsd) + attempts;
  });

  run(): void {
    this.running.set(true);
    this.error.set(null);
    this.api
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
