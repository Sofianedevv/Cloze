import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

export const NOT_LEGAL_ADVICE =
  'Cloze est un outil d’aide à l’analyse documentaire, pas un conseil juridique. Vérifiez chaque point dans le document et consultez un professionnel du droit avant toute décision.';

export type LegalDoc = 'mentions-legales' | 'confidentialite' | 'cgu' | 'sous-traitance-ia';

export const LEGAL_PAGES: readonly { doc: LegalDoc; label: string }[] = [
  { doc: 'mentions-legales', label: 'Mentions légales' },
  { doc: 'confidentialite', label: 'Confidentialité' },
  { doc: 'cgu', label: 'Conditions d’utilisation' },
  { doc: 'sous-traitance-ia', label: 'DPA et conservation IA' },
];

/** The four legal pages, linked from the landing, the workspace, the settings and the legal pages themselves. */
@Component({
  selector: 'app-legal-links',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="legal-links" aria-label="Informations légales">
      @for (p of pages; track p.doc) {
        <a [routerLink]="['/legal', p.doc]">{{ p.label }}</a>
      }
    </nav>
  `,
})
export class LegalLinks {
  protected readonly pages = LEGAL_PAGES;
}
