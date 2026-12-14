import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { formatInteger, formatSeconds, formatUsd } from '../format';

/** What one model call cost: tokens in and out, latency and the estimated price. */
@Component({
  selector: 'app-run-meta',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dl class="finops" aria-label="Consommation de l’appel au modèle">
      <div><dt>Prompt</dt><dd>{{ integer(promptTokens()) }}</dd></div>
      <div><dt>Complétion</dt><dd>{{ integer(completionTokens()) }}</dd></div>
      <div><dt>Latence</dt><dd>{{ seconds(latencyMs()) }}</dd></div>
      <div><dt>Coût estimé</dt><dd>{{ usd(costUsd()) }}</dd></div>
      @if (attempts() > 1) {
        <div><dt>Tentatives</dt><dd>{{ attempts() }}</dd></div>
      }
    </dl>
  `,
})
export class RunMeta {
  readonly promptTokens = input.required<number>();
  readonly completionTokens = input.required<number>();
  readonly latencyMs = input.required<number>();
  readonly costUsd = input.required<number>();
  readonly attempts = input(1);

  protected readonly integer = formatInteger;
  protected readonly seconds = formatSeconds;
  protected readonly usd = formatUsd;
}
