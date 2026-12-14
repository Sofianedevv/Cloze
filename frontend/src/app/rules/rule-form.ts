import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RiskRule, RiskSeverity } from '../api';
import { SEVERITIES, SEVERITY_LABEL } from '../format';
import { Icon } from '../icon';

/** Same rule as CreateRiskRuleRequest.code on the backend. */
const CODE = /^[A-Z][A-Z0-9_]{1,49}$/;

export interface RuleDraft {
  code: string;
  title: string;
  description: string;
  severity: RiskSeverity;
}

/** Creates a rule, or edits one when `rule` is given: the code is then shown, not editable. */
@Component({
  selector: 'app-rule-form',
  imports: [FormsModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="rule-form" (ngSubmit)="submit()" [attr.aria-busy]="busy()"
          [attr.aria-label]="rule() ? 'Modifier ' + rule()!.code : 'Nouvelle règle'">
      @if (!rule()) {
        <label class="field">
          <span>Code</span>
          <input name="code" required maxlength="50" autocomplete="off" placeholder="CLAUSE_EXCLUSIVITE"
                 [ngModel]="code()" (ngModelChange)="code.set(toCode($event))"
                 [attr.aria-invalid]="codeError() ? true : null" aria-describedby="rule-code-hint" />
          <small id="rule-code-hint" [class.invalid]="codeError()">
            {{ codeError() ? 'Majuscules, chiffres et _, de 2 à 50 caractères, en commençant par une lettre' : 'Affiché dans les analyses ; il ne pourra plus changer' }}
          </small>
        </label>
      }
      <label class="field">
        <span>Titre</span>
        <input name="title" required maxlength="200" [(ngModel)]="title" />
      </label>
      <label class="field">
        <span>Ce que l’analyse doit repérer</span>
        <textarea name="description" required maxlength="2000" rows="3" [(ngModel)]="description"></textarea>
      </label>
      <label class="field">
        <span>Sévérité</span>
        <select name="severity" [(ngModel)]="severity">
          @for (s of severities; track s) {
            <option [value]="s">{{ label[s] }}</option>
          }
        </select>
      </label>
      @if (error(); as message) {
        <p class="callout error" role="alert"><app-icon name="alert" />{{ message }}</p>
      }
      <div class="form-actions">
        <button class="btn primary" type="submit" [disabled]="busy() || !valid()">
          {{ busy() ? 'Enregistrement…' : rule() ? 'Enregistrer' : 'Créer la règle' }}
        </button>
        <button class="btn ghost" type="button" [disabled]="busy()" (click)="cancelled.emit()">Annuler</button>
      </div>
    </form>
  `,
})
export class RuleForm {
  readonly rule = input<RiskRule | null>(null);
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly saved = output<RuleDraft>();
  readonly cancelled = output<void>();

  readonly code = linkedSignal(() => this.rule()?.code ?? '');
  readonly title = linkedSignal(() => this.rule()?.title ?? '');
  readonly description = linkedSignal(() => this.rule()?.description ?? '');
  readonly severity = linkedSignal<RiskSeverity>(() => this.rule()?.severity ?? 'MEDIUM');

  readonly codeError = computed(() => this.code() !== '' && !CODE.test(this.code()));
  readonly valid = computed(
    () => CODE.test(this.code()) && this.title().trim() !== '' && this.description().trim() !== '',
  );

  protected readonly severities = SEVERITIES;
  protected readonly label = SEVERITY_LABEL;

  /** Typing "clause exclusivité" gives CLAUSE_EXCLUSIVITE: no accents, capitals, spaces as _, nothing else. */
  protected toCode(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toUpperCase()
      .replace(/\s+/g, '_')
      .replace(/[^A-Z0-9_]/g, '');
  }

  submit(): void {
    if (!this.valid() || this.busy()) return;
    this.saved.emit({
      code: this.code(),
      title: this.title().trim(),
      description: this.description().trim(),
      severity: this.severity(),
    });
  }
}
