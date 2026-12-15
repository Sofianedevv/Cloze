import { ChangeDetectionStrategy, Component, ElementRef, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../icon';
import { LegalLinks, NOT_LEGAL_ADVICE } from '../legal/legal-links';

// Facts below come from the backend defaults (application.yml): change them together.
const GUARDS: readonly { marker: string; title: string; text: string }[] = [
  {
    marker: 'pgvector + BM25',
    title: 'Recherche hybride avec seuil de refus',
    text: 'Chaque question est cherchée à la fois par sens et par mots exacts. Sous le seuil de pertinence (0,35 par défaut), la réponse est INSUFFICIENT_EVIDENCE et le modèle n’est même pas appelé.',
  },
  {
    marker: 'schéma · 3 essais',
    title: 'Sorties typées, validées et réparées',
    text: 'L’analyse doit respecter un schéma strict. Une réponse invalide repart au modèle avec l’erreur, jusqu’à trois tentatives, puis l’échec est affiché tel quel.',
  },
  {
    marker: 'VERIFIED ≥ 0,85',
    title: 'Citations vérifiées de façon déterministe',
    text: 'Chaque extrait cité est recherché dans le texte du document. En dessous de 0,85 de similarité, il est marqué UNVERIFIED : vous savez lequel relire.',
  },
  {
    marker: 'tokens · ms · $',
    title: 'Coût et latence de chaque appel',
    text: 'Tokens de prompt et de complétion, latence et coût estimé sont enregistrés à chaque analyse et chaque réponse, et affichés à côté du résultat.',
  },
];

// Facts from the backend: V8 + application.yml (retention, purge, OpenAI options), ErasureService, SecurityConfig.
const SECURITY: readonly { marker: string; title: string; text: string }[] = [
  {
    marker: 'organization_id',
    title: 'Isolation stricte par organisation',
    text: 'Chaque lecture, recherche vectorielle comprise, est filtrée par organisation dans la requête elle-même. Le document d’un autre client n’existe pas pour vous : 404.',
  },
  {
    marker: '365 j · purge',
    title: 'Durée de conservation choisie par l’organisation',
    text: 'Chaque contrat est supprimé, avec son fichier, son texte indexé et ses analyses, à la fin de la durée que vous fixez (365 jours par défaut, de 30 à 3 650). Une purge passe chaque jour.',
  },
  {
    marker: 'effacement',
    title: 'Suppression immédiate et complète',
    text: 'Un contrat se supprime depuis la liste ; le compte ou toute l’organisation, depuis les paramètres, après le mot de passe. Les sessions encore ouvertes sont refusées aussitôt après.',
  },
  {
    marker: 'store: false',
    title: 'Fournisseur IA sous contrat, sans stockage demandé',
    text: 'Le texte du contrat part chez OpenAI (États-Unis) pour l’indexation et l’analyse, encadré par son accord de traitement des données. Cloze lui demande de ne pas conserver les réponses, et seuls les extraits utiles partent pour une question.',
  },
  {
    marker: 'PDF · DOCX',
    title: 'Fichiers contrôlés à l’entrée',
    text: 'Le type est vérifié par la signature du fichier, pas par son nom, avec 20 Mo au plus. Le document est renvoyé sans pouvoir exécuter de script.',
  },
  {
    marker: 'bcrypt · 8 h',
    title: 'Comptes protégés',
    text: 'Mots de passe hachés, jamais stockés en clair. La session reste dans l’onglet et expire après 8 heures ; aucun cookie de suivi.',
  },
];

const SECTIONS: readonly { id: string; label: string }[] = [
  { id: 'workflow', label: 'Workflow' },
  { id: 'garde-fous', label: 'Garde-fous' },
  { id: 'securite', label: 'Sécurité' },
  { id: 'architecture', label: 'Architecture' },
];

const PIPELINE: readonly { step: string; detail: string }[] = [
  { step: 'Extraction', detail: 'PDF · DOCX, 20 Mo' },
  { step: 'Découpage', detail: 'sections et pages' },
  { step: 'Indexation', detail: 'pgvector + plein texte' },
  { step: 'Génération', detail: 'Spring AI, sortie typée' },
  { step: 'Vérification', detail: 'citation ↔ texte source' },
];

@Component({
  selector: 'app-landing',
  imports: [RouterLink, Icon, LegalLinks],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closeMenu()', '(document:click)': 'closeOnOutsideClick($event)' },
  template: `
    <div class="public">
      <header class="site-header">
        <a class="wordmark" routerLink="/" aria-label="Cloze, accueil"><span class="mark" aria-hidden="true"></span>Cloze</a>
        <nav class="desktop-nav" aria-label="Sections">
          @for (s of sections; track s.id) {
            <a [href]="'#' + s.id">{{ s.label }}</a>
          }
        </nav>
        <span class="spacer"></span>
        <a class="btn ghost header-login" routerLink="/login">Connexion</a>
        <a class="btn primary" routerLink="/login">Auditer un contrat</a>
        <button #burger class="btn ghost icon-only burger" type="button" aria-label="Menu"
                [attr.aria-expanded]="menuOpen()" [attr.aria-controls]="menuOpen() ? 'mobile-menu' : null"
                (click)="menuOpen.set(!menuOpen())">
          <app-icon [name]="menuOpen() ? 'close' : 'menu'" />
        </button>
        @if (menuOpen()) {
          <nav #menu id="mobile-menu" class="mobile-menu" aria-label="Menu">
            @for (s of sections; track s.id) {
              <a [href]="'#' + s.id" (click)="menuOpen.set(false)">{{ s.label }}</a>
            }
            <a class="btn large" routerLink="/login">Connexion</a>
          </nav>
        }
      </header>

      <main>
        <section class="hero">
          <div class="hero-copy">
            <p class="eyebrow mono">Pour freelances, cabinets et PME</p>
            <h1>L’audit de contrats qui cite chaque ligne</h1>
            <p class="lede">
              Déposez un PDF ou un DOCX. Cloze en tire une fiche structurée, signale les clauses à risque selon les règles de
              votre organisation et répond à vos questions en renvoyant au passage exact du document. Quand l’information n’y
              est pas, il le dit.
            </p>
            <div class="hero-actions">
              <a class="btn primary large" routerLink="/login">Auditer un contrat</a>
              <a class="btn ghost large" href="#garde-fous">Voir les garde-fous</a>
            </div>
            <p class="disclaimer small">{{ notLegalAdvice }}</p>
          </div>

          <!-- the one rich moment: a real-looking report next to the page it cites -->
          <figure class="preview" aria-label="Aperçu d’un rapport d’audit Cloze">
            <div class="preview-bar mono"><span>prestation-acme.pdf</span><span>Clauses à risque · 4</span></div>
            <div class="preview-body">
              <div class="paper" aria-hidden="true">
                <p class="paper-head">Article 7 — Responsabilité</p>
                <p><mark>La responsabilité du Fournisseur n’est pas plafonnée</mark> au titre des dommages directs et indirects.</p>
                <p class="paper-head">Article 8 — Résiliation</p>
                <p>Chaque partie peut résilier le contrat avec un préavis de trois mois.</p>
                <span class="paper-folio mono">p. 2</span>
              </div>
              <div class="report">
                <div class="report-risk">
                  <div class="report-head"><span class="tag">Critique</span><span class="mono muted">UNLIMITED_LIABILITY</span></div>
                  <p>Responsabilité du fournisseur sans plafond : exposition financière illimitée.</p>
                  <div class="report-cite">
                    <q>La responsabilité du Fournisseur n’est pas plafonnée</q>
                    <span class="mono muted">p. 2</span>
                    <span class="verified mono"><app-icon name="check" />VERIFIED 0,97</span>
                  </div>
                </div>
                <div class="report-refusal">
                  <p class="mono">INSUFFICIENT_EVIDENCE</p>
                  <p class="muted">« Quelle est la loi applicable ? » — absente du document, aucune réponse inventée</p>
                </div>
                <p class="report-meta mono">7 602 tokens · 14,2 s · 0,024 $</p>
              </div>
            </div>
          </figure>
        </section>

        <section id="workflow" class="band">
          <div class="band-head">
            <p class="eyebrow mono">Workflow</p>
            <h2><span class="hl">Trois lectures d’un même contrat</span></h2>
            <p class="muted">Un dépôt, une indexation, puis trois vues qui renvoient toutes au document</p>
          </div>
          <ol class="pillars">
            <li>
              <span class="mono index">01</span>
              <h3>Fiche structurée</h3>
              <p>Parties, montants, délais, pénalités, résiliation, propriété intellectuelle. Chaque point porte sa citation : un clic ouvre la page et surligne le passage.</p>
            </li>
            <li>
              <span class="mono index">02</span>
              <h3>Grille de risques</h3>
              <p>Les règles de votre organisation, classées de Critique à Faible. Chaque clause relevée explique la règle déclenchée et montre l’extrait qui la justifie.</p>
            </li>
            <li>
              <span class="mono index">03</span>
              <h3>Questions sourcées</h3>
              <p>Une réponse en continu, chaque affirmation numérotée vers sa source. Si le contrat ne contient pas la réponse, Cloze refuse au lieu de deviner.</p>
            </li>
          </ol>
        </section>

        <section id="garde-fous" class="band">
          <div class="band-head">
            <p class="eyebrow mono">Garde-fous</p>
            <h2><span class="hl">Ce qui empêche une réponse inventée</span></h2>
            <p class="muted">Pas de promesse : des contrôles exécutés à chaque appel, et visibles dans l’interface</p>
          </div>
          <dl class="guards">
            @for (g of guards; track g.marker) {
              <div class="guard">
                <dt><span class="mono marker">{{ g.marker }}</span>{{ g.title }}</dt>
                <dd>{{ g.text }}</dd>
              </div>
            }
          </dl>
        </section>

        <section id="securite" class="band">
          <div class="band-head">
            <p class="eyebrow mono">Sécurité</p>
            <h2><span class="hl">Ce que deviennent vos contrats</span></h2>
            <p class="muted">Où ils vont, combien de temps ils restent, et comment les effacer</p>
          </div>
          <div class="security">
            <dl class="guards">
              @for (g of security; track g.marker) {
                <div class="guard">
                  <dt><span class="mono marker">{{ g.marker }}</span>{{ g.title }}</dt>
                  <dd>{{ g.text }}</dd>
                </div>
              }
            </dl>
            <p class="muted small">
              Le détail de ce qui est envoyé, et pour combien de temps :
              <a class="inline" routerLink="/legal/sous-traitance-ia">DPA et conservation IA</a> ·
              <a class="inline" routerLink="/legal/confidentialite">politique de confidentialité</a>
            </p>
          </div>
        </section>

        <section id="architecture" class="band">
          <div class="band-head">
            <p class="eyebrow mono">Architecture</p>
            <h2><span class="hl">Du fichier déposé à la citation vérifiée</span></h2>
            <p class="muted">Spring Boot, Spring AI et PostgreSQL avec pgvector, interface Angular</p>
          </div>
          <ol class="pipeline">
            @for (p of pipeline; track p.step; let i = $index) {
              <li><span class="mono muted">{{ i + 1 }}</span><strong>{{ p.step }}</strong><span class="mono muted">{{ p.detail }}</span></li>
            }
          </ol>
        </section>

        <section class="cta">
          <h2>Ouvrez votre premier audit</h2>
          <p class="muted">Déposez un contrat, lisez sa fiche, puis vérifiez chaque point dans le document</p>
          <a class="btn primary large" routerLink="/login">Auditer un contrat</a>
        </section>
      </main>

      <footer class="site-footer">
        <span class="wordmark"><span class="mark" aria-hidden="true"></span>Cloze</span>
        <app-legal-links />
        <span class="mono muted">Audit de contrats sourcé</span>
      </footer>
    </div>
  `,
})
export class LandingPage {
  /** Mobile only: the header keeps the logo and the main action, the rest goes behind the burger. */
  readonly menuOpen = signal(false);
  private readonly burger = viewChild.required<ElementRef<HTMLButtonElement>>('burger');
  private readonly menu = viewChild<ElementRef<HTMLElement>>('menu');

  protected readonly sections = SECTIONS;
  protected readonly guards = GUARDS;
  protected readonly security = SECURITY;
  protected readonly pipeline = PIPELINE;
  protected readonly notLegalAdvice = NOT_LEGAL_ADVICE;

  /** A click anywhere but the panel or the burger (which toggles on its own) closes the menu. */
  closeOnOutsideClick(event: MouseEvent): void {
    if (!this.menuOpen()) return;
    const target = event.target as Node;
    if (this.burger().nativeElement.contains(target) || this.menu()?.nativeElement.contains(target)) return;
    this.menuOpen.set(false);
  }

  /** Escape closes the menu; focus goes back to the burger instead of a link that no longer exists. */
  closeMenu(): void {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    this.burger().nativeElement.focus();
  }
}
