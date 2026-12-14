import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Citation } from '../api';
import { Icon } from '../icon';
import { DocTarget } from './doc-target';

const percent = new Intl.NumberFormat('fr-FR', { style: 'percent' });

/** The quote that backs a statement, its page and whether the backend found it in the document. */
@Component({
  selector: 'app-citation',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="cite"
      [class.active]="active()"
      [attr.aria-pressed]="active()"
      [disabled]="target() === null"
      [attr.title]="target() ? 'Afficher dans le document' : 'Pas de numéro de page pour ce document'"
      (click)="open()"
    >
      <q class="cite-quote">{{ citation().quote }}</q>
      <span class="cite-page mono">{{ pageLabel() }}</span>
      <span class="badge" [class.verified]="verified()" [attr.title]="badgeTitle()">
        <app-icon [name]="verified() ? 'check' : 'alert'" />
        {{ verified() ? 'Vérifiée' : 'Non vérifiée' }}
      </span>
    </button>
  `,
})
export class CitationButton {
  readonly citation = input.required<Citation>();
  /** What the viewer shows now: the citation that sent it there is marked like the passage in the PDF. */
  readonly current = input<DocTarget | null>(null);
  readonly select = output<DocTarget>();

  protected readonly verified = computed(() => this.citation().verificationStatus === 'VERIFIED');
  protected readonly pageLabel = computed(() => {
    const page = this.citation().pageNumber;
    return page === null ? '§' : `p. ${page}`;
  });
  protected readonly target = computed<DocTarget | null>(() => {
    const { pageNumber, quote } = this.citation();
    return pageNumber === null ? null : { page: pageNumber, quote };
  });
  protected readonly active = computed(() => {
    const current = this.current();
    const target = this.target();
    return !!current && !!target && current.page === target.page && current.quote === target.quote;
  });
  protected readonly badgeTitle = computed(() =>
    this.verified()
      ? `Extrait retrouvé dans le document (similarité ${percent.format(this.citation().similarityScore)})`
      : 'Extrait non retrouvé tel quel dans le document : à vérifier avant de s’y fier',
  );

  protected open(): void {
    const target = this.target();
    if (target) this.select.emit({ ...target });
  }
}
