import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FindState, NgxExtendedPdfViewerModule, NgxExtendedPdfViewerService } from 'ngx-extended-pdf-viewer';
import { Icon } from '../icon';
import { DocTarget } from './doc-target';

/** Words tried when the full quote is not found: the model's quote may differ in punctuation or line breaks. */
const FALLBACK_WORDS = 6;

@Component({
  selector: 'app-pdf-pane',
  imports: [NgxExtendedPdfViewerModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="viewer-note" [class.warn]="found() === false" [class.hit]="found() === true" role="status">
      <app-icon [name]="found() === false ? 'alert' : 'search'" />{{ note() }}
    </p>
    <div class="viewer">
      <ngx-extended-pdf-viewer
        [src]="src()"
        [(page)]="page"
        [textLayer]="true"
        [showOpenFileButton]="false"
        [showPresentationModeButton]="false"
        [showEditorButtons]="false"
        [showSecondaryToolbarButton]="false"
        [showSidebarButton]="false"
        [showPrintButton]="false"
        [showRotateCwButton]="false"
        [showRotateCcwButton]="false"
        [showHandToolButton]="false"
        [showScrollingButtons]="false"
        [showSpreadButton]="false"
        [showPropertiesButton]="false"
        language="fr-FR"
        height="100%"
        (pdfLoaded)="loaded.set(true)"
        (pdfLoadingFailed)="failed.set(true)"
        (updateFindState)="onFindState($event)"
      />
    </div>
  `,
})
export class PdfPane {
  private readonly viewer = inject(NgxExtendedPdfViewerService);

  readonly src = input.required<Blob>();
  readonly target = input<DocTarget | null>(null);

  readonly page = signal(1);
  readonly loaded = signal(false);
  readonly failed = signal(false);
  /** null: nothing searched yet or search running */
  readonly found = signal<boolean | null>(null);
  private fallbackQuote: string | null = null;
  /** Only our citation searches update the note: searches typed in the viewer's own find bar are left alone. */
  private searching = false;

  readonly note = computed(() => {
    const target = this.target();
    if (this.failed()) return 'Le PDF n’a pas pu être affiché';
    if (!target) return 'Cliquez une citation pour l’afficher dans le document';
    switch (this.found()) {
      case true:
        // the page the viewer scrolled to: pdf.js may find the quote elsewhere than the cited chunk's page
        return this.page() === target.page
          ? `Page ${target.page} · extrait surligné`
          : `Page ${this.page()} · extrait surligné (cité page ${target.page})`;
      case false:
        return `Page ${target.page} · extrait introuvable tel quel dans le texte du PDF`;
      default:
        return `Page ${target.page}`;
    }
  });

  constructor() {
    // runs on each new target, and once the document is loaded for a click made before
    effect(() => {
      const target = this.target();
      if (!target || !this.loaded()) return;
      untracked(() => {
        // the page first: pdf.js searches from the current page, so the cited occurrence wins over earlier ones
        this.page.set(target.page);
        this.found.set(null);
        const words = target.quote.split(/\s+/).filter(Boolean);
        this.fallbackQuote = words.length > FALLBACK_WORDS ? words.slice(0, FALLBACK_WORDS).join(' ') : null;
        this.searching = true;
        this.find(target.quote);
      });
    });
  }

  onFindState(state: FindState): void {
    if (!this.searching || state === FindState.PENDING) return;
    if (state === FindState.NOT_FOUND && this.fallbackQuote) {
      const retry = this.fallbackQuote;
      this.fallbackQuote = null;
      this.find(retry);
      return;
    }
    this.searching = false;
    this.found.set(state !== FindState.NOT_FOUND);
  }

  private find(text: string): void {
    this.viewer.find(text, { highlightAll: true, matchDiacritics: false, useSecondaryFindcontroller: false });
  }
}
