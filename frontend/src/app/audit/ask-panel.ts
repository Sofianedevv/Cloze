import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { EMPTY, Subject, catchError, finalize, switchMap } from 'rxjs';
import { AnswerDone, AnswerSource, AskEvent, errorMessage } from '../api';
import { ContractApi } from '../contracts/contract-api.service';
import { formatSeconds, runMeta } from '../format';
import { DocTarget } from './doc-target';

const STAGE_LABEL: Record<string, string> = {
  retrieving: 'Recherche des passages pertinents',
  generating: 'Rédaction de la réponse',
};

/** Words of a source used to find it in the PDF: a whole chunk rarely matches the text layer verbatim. */
const SOURCE_QUOTE_WORDS = 10;

type AnswerPart = { text: string; ref: null } | { text: string; ref: number };

@Component({
  selector: 'app-ask-panel',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="ask" (ngSubmit)="ask()">
      <textarea name="question" rows="3" maxlength="2000" placeholder="Quel est le préavis de résiliation ?"
                aria-label="Question sur le contrat" [(ngModel)]="question" [disabled]="!ready()"
                (keydown.control.enter)="ask()"></textarea>
      <div class="ask-actions">
        <span class="muted">Réponses tirées du contrat seul</span>
        <button class="btn primary" type="submit" [disabled]="!canAsk()">Demander</button>
      </div>
    </form>

    @if (asked(); as q) {
      <p class="asked">{{ q }}</p>
    }
    @if (stageLabel(); as label) {
      <p class="muted live" role="status">{{ label }}</p>
    }
    @if (error(); as message) {
      <p class="error" role="alert">{{ message }}</p>
    }

    @if (refusal(); as message) {
      <div class="refusal" role="status">
        <p class="refusal-title">Information absente du document</p>
        <p>{{ message }}</p>
      </div>
    } @else if (parts().length) {
      <!-- one line: .answer keeps the model's line breaks (pre-wrap), so template whitespace would show -->
      <p class="answer">@for (part of parts(); track $index) {@if (part.ref === null) {{{ part.text }}} @else {<button type="button" class="ref mono" (click)="openSource(part.ref)">{{ part.text }}</button>}}</p>
      @if (sources().length) {
        <ol class="sources">
          @for (source of sources(); track source.ref) {
            <li>
              <button type="button" class="source" [disabled]="source.pageNumber === null" (click)="openSource(source.ref)">
                <span class="mono">[{{ source.ref }}]</span>
                <span class="mono muted">{{ source.pageNumber === null ? '§' : 'p. ' + source.pageNumber }}</span>
                <span class="muted">{{ source.sectionTitle ?? 'Sans titre de section' }}</span>
              </button>
            </li>
          }
        </ol>
      }
    }

    @if (doneMeta(); as meta) {
      <p class="mono muted">{{ meta }}</p>
    }
  `,
})
export class AskPanel {
  private readonly api = inject(ContractApi);

  readonly contractId = input.required<string>();
  readonly ready = input.required<boolean>();
  readonly cite = output<DocTarget>();

  readonly question = signal('');
  readonly asked = signal<string | null>(null);
  readonly streaming = signal(false);
  readonly stage = signal<string | null>(null);
  readonly sources = signal<AnswerSource[]>([]);
  readonly answer = signal('');
  readonly refusal = signal<string | null>(null);
  readonly done = signal<AnswerDone | null>(null);
  readonly error = signal<string | null>(null);

  readonly canAsk = computed(() => this.ready() && !this.streaming() && this.question().trim().length > 0);
  readonly stageLabel = computed(() => {
    const stage = this.stage();
    return stage === null ? null : (STAGE_LABEL[stage] ?? stage);
  });
  /** The answer split on its [n] markers, so each marker opens its source. */
  readonly parts = computed<AnswerPart[]>(() => {
    const refs = new Set(this.sources().map((s) => s.ref));
    return this.answer()
      .split(/(\[\d+\])/)
      .filter((text) => text.length > 0)
      .map((text) => {
        const ref = Number(text.match(/^\[(\d+)\]$/)?.[1]);
        return refs.has(ref) ? { text, ref } : { text, ref: null };
      });
  });
  readonly doneMeta = computed(() => {
    const done = this.done();
    if (!done) return null;
    // no run: the relevance guard refused before any model call
    return done.runId === null
      ? `Aucun appel au modèle · ${formatSeconds(done.latencyMs)}`
      : runMeta(done.promptTokens + done.completionTokens, done.latencyMs, done.estimatedCost);
  });

  private readonly questions = new Subject<string>();

  constructor() {
    // switchMap: a new question aborts the previous stream; takeUntilDestroyed aborts the current one with the component
    this.questions
      .pipe(
        switchMap((question) => {
          this.start(question);
          return this.api.ask(this.contractId(), question).pipe(
            catchError((e: unknown) => {
              this.error.set(errorMessage(e));
              return EMPTY;
            }),
            finalize(() => {
              this.streaming.set(false);
              this.stage.set(null);
            }),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((event) => this.apply(event));
  }

  ask(): void {
    if (this.canAsk()) this.questions.next(this.question().trim());
  }

  openSource(ref: number): void {
    const source = this.sources().find((s) => s.ref === ref);
    if (source?.pageNumber == null) return;
    const quote = source.content.split(/\s+/).filter(Boolean).slice(0, SOURCE_QUOTE_WORDS).join(' ');
    this.cite.emit({ page: source.pageNumber, quote });
  }

  private start(question: string): void {
    this.asked.set(question);
    this.question.set('');
    this.streaming.set(true);
    this.stage.set(null);
    this.sources.set([]);
    this.answer.set('');
    this.refusal.set(null);
    this.done.set(null);
    this.error.set(null);
  }

  private apply(event: AskEvent): void {
    switch (event.event) {
      case 'status':
        this.stage.set(event.data.stage);
        break;
      case 'citations':
        this.sources.set(event.data);
        break;
      case 'token':
        this.answer.update((text) => text + event.data.text);
        break;
      case 'refusal':
        this.refusal.set(event.data.message);
        break;
      case 'done':
        this.done.set(event.data);
        break;
      case 'error':
        this.error.set(event.data.detail);
        break;
    }
  }
}
