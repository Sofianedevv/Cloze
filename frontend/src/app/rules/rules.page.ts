import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { ApiError, RiskRule, errorMessage } from '../api';
import { SEVERITY_LABEL } from '../format';
import { Icon } from '../icon';
import { RiskRuleApi } from './risk-rule-api.service';
import { RuleDraft, RuleForm } from './rule-form';

/** Same limit as RiskRuleController.MAX_RULES: every enabled rule goes into the analysis prompt. */
export const MAX_RULES = 50;

const byCode = (a: RiskRule, b: RiskRule) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

@Component({
  selector: 'app-rules',
  imports: [RouterLink, Icon, RuleForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar">
      <a class="btn ghost icon-only" routerLink="/" aria-label="Retour aux contrats"><app-icon name="back" /></a>
      <a class="wordmark" routerLink="/">Cloze</a>
    </header>

    <main class="page narrow">
      <div class="page-head">
        <h1>Règles de risque</h1>
        @if (loaded()) {
          <span class="mono muted">{{ rules().length }} / {{ max }}</span>
        }
      </div>
      <p class="muted">
        Chaque nouvelle analyse cherche dans le contrat les clauses qui déclenchent une règle active, avec la sévérité de la règle.
        Les analyses déjà faites ne changent pas.
      </p>

      @if (error(); as message) {
        <p class="callout error" role="alert"><app-icon name="alert" />{{ message }}</p>
      }

      @if (creating()) {
        <section class="rule">
          <h2>Nouvelle règle</h2>
          <app-rule-form [busy]="formBusy()" [error]="formError()" (saved)="create($event)" (cancelled)="closeForms()" />
        </section>
      } @else if (loaded()) {
        <div>
          <button class="btn primary" type="button" [disabled]="atLimit() || editing() !== null" (click)="openCreate()">
            Nouvelle règle
          </button>
          @if (atLimit()) {
            <span class="muted small"> Limite de {{ max }} règles atteinte</span>
          }
        </div>
      }

      @if (!loaded() && !error()) {
        <p class="muted" role="status">Chargement des règles…</p>
      } @else if (loaded() && rules().length === 0) {
        <div class="empty-state">
          <app-icon name="alert" />
          <p class="empty-title">Aucune règle</p>
          <p class="muted">Sans règle active, l’analyse ne signale aucune clause à risque</p>
        </div>
      } @else {
        <ul class="rule-list">
          @for (r of rules(); track r.id) {
            <li>
              @if (editing() === r.id) {
                <section class="rule">
                  <h2 class="mono">{{ r.code }}</h2>
                  <app-rule-form [rule]="r" [busy]="formBusy()" [error]="formError()" (saved)="save(r, $event)" (cancelled)="closeForms()" />
                </section>
              } @else {
                <article class="rule" [class.disabled]="!r.enabled">
                  <header>
                    <span class="sev" [attr.data-severity]="r.severity">{{ severityLabel[r.severity] }}</span>
                    <span class="mono muted">{{ r.code }}</span>
                    @if (!r.enabled) {
                      <span class="muted small">Désactivée</span>
                    }
                    <span class="spacer"></span>
                    <!-- a button, not a checkbox: its state is only the stored one, even when the update fails -->
                    <button class="switch" type="button" role="switch" [attr.aria-checked]="r.enabled"
                            [attr.aria-label]="'Règle ' + r.code + ' active'" [disabled]="busyRow()" (click)="toggle(r)">
                      <span class="track" aria-hidden="true"></span>Active
                    </button>
                    <button class="btn ghost" type="button" [disabled]="busyRow()" (click)="openEdit(r)">Modifier</button>
                    <button class="btn ghost icon-only" type="button" [attr.aria-label]="'Supprimer ' + r.code" title="Supprimer"
                            [disabled]="busyRow()" (click)="confirming.set(r.id)">
                      <app-icon name="trash" />
                    </button>
                  </header>
                  <h3>{{ r.title }}</h3>
                  <p class="muted">{{ r.description }}</p>
                  @if (confirming() === r.id) {
                    <div class="rule-confirm" role="group" [attr.aria-label]="'Supprimer ' + r.code + ' ?'">
                      <span>Supprimer cette règle ? Les analyses déjà faites gardent leurs résultats.</span>
                      <button class="btn danger" type="button" [disabled]="pending() === r.id" (click)="remove(r)">
                        {{ pending() === r.id ? 'Suppression…' : 'Supprimer' }}
                      </button>
                      <button class="btn ghost" type="button" [disabled]="pending() === r.id" (click)="confirming.set(null)">Annuler</button>
                    </div>
                  }
                </article>
              }
            </li>
          }
        </ul>
      }
    </main>
  `,
})
export class RulesPage {
  private readonly api = inject(RiskRuleApi);
  private readonly destroyRef = inject(DestroyRef);

  readonly rules = signal<RiskRule[]>([]);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);
  readonly creating = signal(false);
  /** Rule shown as a form instead of a card. */
  readonly editing = signal<string | null>(null);
  readonly formBusy = signal(false);
  readonly formError = signal<string | null>(null);
  /** Rule whose deletion awaits confirmation. */
  readonly confirming = signal<string | null>(null);
  /** Rule with a toggle or a deletion in flight. */
  readonly pending = signal<string | null>(null);

  readonly atLimit = computed(() => this.rules().length >= MAX_RULES);
  /** One change at a time: a form or a request in flight locks the other rows. */
  readonly busyRow = computed(() => this.pending() !== null || this.creating() || this.editing() !== null);

  protected readonly max = MAX_RULES;
  protected readonly severityLabel = SEVERITY_LABEL;

  constructor() {
    this.api
      .list()
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (rules) => {
          this.rules.set(rules);
          this.loaded.set(true);
        },
        error: (e: unknown) => this.error.set(errorMessage(e)),
      });
  }

  openCreate(): void {
    this.closeForms();
    this.creating.set(true);
  }

  openEdit(rule: RiskRule): void {
    this.closeForms();
    this.editing.set(rule.id);
  }

  closeForms(): void {
    this.creating.set(false);
    this.editing.set(null);
    this.confirming.set(null);
    this.formError.set(null);
  }

  create(draft: RuleDraft): void {
    this.formBusy.set(true);
    this.formError.set(null);
    this.api
      .create(draft)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rule) => {
          this.rules.update((rules) => [...rules, rule].sort(byCode));
          this.formBusy.set(false);
          this.closeForms();
        },
        error: (e: unknown) => {
          this.formBusy.set(false);
          this.formError.set(errorMessage(e));
        },
      });
  }

  save(rule: RiskRule, draft: RuleDraft): void {
    this.formBusy.set(true);
    this.formError.set(null);
    this.api
      .update(rule.id, { title: draft.title, description: draft.description, severity: draft.severity, enabled: rule.enabled })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.replace(updated);
          this.formBusy.set(false);
          this.closeForms();
        },
        error: (e: unknown) => {
          this.formBusy.set(false);
          this.formError.set(errorMessage(e));
        },
      });
  }

  toggle(rule: RiskRule): void {
    this.pending.set(rule.id);
    this.error.set(null);
    this.api
      .update(rule.id, { title: rule.title, description: rule.description, severity: rule.severity, enabled: !rule.enabled })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.replace(updated);
          this.pending.set(null);
        },
        error: (e: unknown) => {
          this.pending.set(null);
          this.error.set(errorMessage(e));
        },
      });
  }

  remove(rule: RiskRule): void {
    this.pending.set(rule.id);
    this.error.set(null);
    this.api
      .delete(rule.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => this.drop(rule.id),
        error: (e: unknown) => {
          if (e instanceof ApiError && e.status === 404) {
            this.drop(rule.id); // already deleted, e.g. from another tab
            return;
          }
          this.pending.set(null);
          this.error.set(errorMessage(e));
        },
      });
  }

  private replace(updated: RiskRule): void {
    this.rules.update((rules) => rules.map((r) => (r.id === updated.id ? updated : r)));
  }

  private drop(id: string): void {
    this.rules.update((rules) => rules.filter((r) => r.id !== id));
    this.pending.set(null);
    this.confirming.set(null);
  }
}
