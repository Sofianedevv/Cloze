import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../icon';
import { LEGAL_PAGES, LegalDoc, LegalLinks, NOT_LEGAL_ADVICE } from './legal-links';

// Facts below mirror the backend configuration (application.yml, V8): change them together.
// « [à compléter] » marks what only the publisher can state: the site must not go live while one remains.

@Component({
  selector: 'app-legal',
  imports: [RouterLink, Icon, LegalLinks],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="topbar">
      <a class="btn ghost icon-only" routerLink="/" aria-label="Retour à l’accueil"><app-icon name="back" /></a>
      <a class="wordmark" routerLink="/">Cloze</a>
    </header>

    <main class="page narrow legal">
      <p class="mono muted">Mis à jour le 15 décembre 2026</p>
      <h1>{{ title() }}</h1>

      @switch (doc()) {
        @case ('mentions-legales') {
          <section>
            <h2>Éditeur</h2>
            <dl class="facts">
              <dt>Raison sociale ou nom</dt><dd class="todo">[à compléter]</dd>
              <dt>Forme juridique et capital</dt><dd class="todo">[à compléter]</dd>
              <dt>SIREN / RCS</dt><dd class="todo">[à compléter]</dd>
              <dt>Adresse du siège</dt><dd class="todo">[à compléter]</dd>
              <dt>Directeur de la publication</dt><dd class="todo">[à compléter]</dd>
              <dt>Contact</dt><dd class="todo">[à compléter : adresse e-mail]</dd>
            </dl>
          </section>
          <section>
            <h2>Hébergement</h2>
            <dl class="facts">
              <dt>Application web</dt><dd class="todo">[à compléter : hébergeur, adresse, pays]</dd>
              <dt>API et base de données</dt><dd class="todo">[à compléter : hébergeur, adresse, pays]</dd>
            </dl>
          </section>
          <section>
            <h2>Nature du service</h2>
            <p>{{ notLegalAdvice }}</p>
          </section>
        }

        @case ('confidentialite') {
          <section>
            <h2>Rôles</h2>
            <p>
              Pour les données des comptes (e-mail, mot de passe haché, nom de l’organisation), l’éditeur de Cloze est
              <strong>responsable de traitement</strong>. Pour les contrats que vous déposez et les données personnelles
              qu’ils contiennent, votre organisation reste responsable de traitement et l’éditeur agit comme
              <strong>sous-traitant</strong> (article 28 du RGPD), uniquement pour fournir le service.
            </p>
          </section>
          <section>
            <h2>Données traitées et finalités</h2>
            <ul>
              <li><strong>Compte</strong> : e-mail, mot de passe haché (BCrypt), nom de l’organisation. Finalité : vous
                authentifier et isoler vos données. Base légale : exécution du contrat (art. 6.1.b).</li>
              <li><strong>Contrats déposés</strong> : fichier d’origine (PDF ou DOCX), texte extrait et découpé, vecteurs
                d’embedding, résultats d’analyse. Ils peuvent contenir des noms, coordonnées, montants ou signatures.
                Finalité : produire la fiche, la grille de risques et les réponses demandées. Base légale : exécution du
                contrat ; pour les personnes citées dans vos contrats, celle que votre organisation a retenue.</li>
              <li><strong>Mesure d’usage</strong> : par appel au modèle, nombre de tokens, latence et coût estimé ; par
                organisation, un compteur de requêtes par heure. Ni le texte des questions ni celui des réponses n’est
                conservé. Finalité : quota, facturation, sécurité. Base légale : intérêt légitime (art. 6.1.f).</li>
              <li><strong>Journaux techniques</strong> : identifiants internes (contrat, organisation) et erreurs, sans
                contenu de contrat ni mot de passe. Finalité : sécurité et maintenance. Base légale : intérêt légitime.</li>
            </ul>
            <p>L’application n’utilise aucun cookie ni traceur de mesure d’audience. La session est gardée dans l’onglet
              (<span class="mono">sessionStorage</span>) et expire après <span class="mono">8 h</span>.
              <span class="todo">[à compléter : cookies éventuellement posés par l’hébergeur]</span></p>
          </section>
          <section>
            <h2>Sous-traitants et transferts hors UE</h2>
            <ul>
              <li><strong>OpenAI, L.L.C. (États-Unis)</strong> : calcul des embeddings et génération des analyses et
                réponses. Voir <a routerLink="/legal/sous-traitance-ia">DPA et conservation IA</a> pour ce qui est envoyé
                et l’encadrement du transfert.</li>
              <li><strong>Hébergement</strong> : <span class="todo">[à compléter : hébergeur(s), pays, garanties]</span></li>
            </ul>
            <p>
              Les transferts vers les États-Unis reposent sur le cadre de protection des données UE–États-Unis lorsque le
              destinataire y est certifié, et à défaut sur les clauses contractuelles types de la Commission européenne
              intégrées à l’accord de traitement des données (DPA) du fournisseur.
              <span class="todo">[à compléter : mécanisme effectivement retenu et date de signature du DPA]</span>
            </p>
          </section>
          <section>
            <h2>Durées de conservation</h2>
            <dl class="facts">
              <dt>Contrats, texte, embeddings, analyses</dt>
              <dd>Durée choisie par l’organisation, <span class="mono">365 j</span> par défaut, entre
                <span class="mono">30 j</span> et <span class="mono">3 650 j</span> après le dépôt ; une purge
                quotidienne supprime ensuite le contrat et tout ce qui en dérive. Suppression immédiate possible à tout moment.</dd>
              <dt>Compte et organisation</dt><dd>Jusqu’à leur suppression depuis les paramètres.</dd>
              <dt>Compteurs d’usage</dt><dd>Jusqu’à la suppression de l’organisation.</dd>
              <dt>Journaux techniques</dt><dd class="todo">[à compléter : durée]</dd>
              <dt>Chez OpenAI</dt><dd>Voir <a routerLink="/legal/sous-traitance-ia">DPA et conservation IA</a>.</dd>
            </dl>
          </section>
          <section>
            <h2>Vos droits</h2>
            <p>
              Vous disposez des droits d’accès, de rectification, d’effacement, de limitation, d’opposition et de
              portabilité (articles 15 à 21 du RGPD). L’effacement se fait directement depuis Paramètres : un contrat, le
              compte ou toute l’organisation. Pour les autres demandes, écrivez à
              <span class="todo">[à compléter : adresse e-mail]</span>. Si la donnée figure dans un contrat déposé par une
              organisation cliente, adressez-vous d’abord à elle : c’est elle qui décide de ce traitement.
            </p>
            <p>Vous pouvez introduire une réclamation auprès de la CNIL (cnil.fr, 3 place de Fontenoy, 75007 Paris).</p>
          </section>
        }

        @case ('cgu') {
          <section>
            <h2>Objet et public</h2>
            <p>Cloze est un service professionnel (B2B) d’aide à la lecture de contrats : extraction structurée, repérage
              de clauses selon les règles de votre organisation et réponses sourcées. Il s’adresse aux entreprises,
              indépendants et professions du droit agissant pour leur activité.</p>
          </section>
          <section>
            <h2>Pas de conseil juridique</h2>
            <p>{{ notLegalAdvice }} Les résultats sont produits par un modèle de langage : ils peuvent être incomplets ou
              erronés, même lorsqu’une citation est marquée vérifiée. Ils ne remplacent ni la lecture du contrat ni l’avis
              d’un avocat.</p>
          </section>
          <section>
            <h2>Vos engagements sur les documents</h2>
            <ul>
              <li>Vous ne déposez que des documents que vous avez le droit de traiter et de transmettre à un sous-traitant,
                y compris hors de l’Union européenne.</li>
              <li>Vous informez, lorsque c’est requis, les personnes dont les données figurent dans ces documents.</li>
              <li>Vous ne déposez pas de données sensibles (art. 9 du RGPD) ni de documents couverts par un secret qui
                interdit leur transmission, sauf base légale et autorisation adaptées.</li>
              <li>Vous gardez vos identifiants confidentiels ; toute action faite avec votre session vous est imputable.</li>
            </ul>
          </section>
          <section>
            <h2>Responsabilité</h2>
            <p>Le service est fourni avec une obligation de moyens. L’éditeur ne répond pas des décisions prises sur la
              base des résultats, ni des conséquences d’un document déposé sans droit.
              <span class="todo">[à compléter : plafond de responsabilité, disponibilité, prix]</span></p>
          </section>
          <section>
            <h2>Durée, résiliation, droit applicable</h2>
            <p>Vous pouvez cesser d’utiliser Cloze à tout moment en supprimant votre organisation depuis les paramètres :
              toutes ses données sont alors effacées. Ces conditions sont régies par le droit français.
              <span class="todo">[à compléter : tribunal compétent]</span></p>
          </section>
        }

        @case ('sous-traitance-ia') {
          <section>
            <h2>Ce qui est envoyé au fournisseur IA</h2>
            <dl class="facts">
              <dt>Au dépôt</dt><dd>Tout le texte extrait, par morceaux, pour calculer les embeddings
                (<span class="mono">text-embedding-3-small</span>).</dd>
              <dt>Analyse complète</dt><dd>Tout le texte du contrat et les règles de risque de l’organisation
                (modèle <span class="mono">gpt-4.1</span> par défaut).</dd>
              <dt>Question</dt><dd>La question, pour son embedding ; puis la question et au plus
                <span class="mono">6</span> extraits pertinents du contrat au modèle de réponse, seulement si un extrait
                atteint le seuil de pertinence.</dd>
            </dl>
            <p>Ni l’e-mail, ni le mot de passe, ni le nom de l’organisation ne sont envoyés.</p>
          </section>
          <section>
            <h2>Encadrement contractuel</h2>
            <p>Le fournisseur est OpenAI, L.L.C. (États-Unis), utilisé par son API. Son accord de traitement des données
              (DPA) régit le traitement pour le compte de l’éditeur et intègre les clauses contractuelles types pour les
              transferts hors UE.
              <span class="todo">[à compléter : DPA signé le …, mécanisme de transfert retenu]</span></p>
          </section>
          <section>
            <h2>Configuration côté Cloze</h2>
            <dl class="facts">
              <dt><span class="mono">store</span></dt><dd><span class="mono">false</span> : Cloze ne demande jamais au
                fournisseur de garder les réponses (tableau de bord, distillation).</dd>
              <dt><span class="mono">timeout</span></dt><dd><span class="mono">300 s</span> par appel et au plus <span class="mono">3</span>
                nouvelles tentatives par défaut, chacune renvoyant les mêmes données.</dd>
              <dt>Clé et modèle</dt><dd>Fournis par variables d’environnement, jamais dans le code.</dd>
            </dl>
          </section>
          <section>
            <h2>Conservation chez le fournisseur</h2>
            <p>
              Ce paramètre ne supprime pas la conservation propre au fournisseur. Selon la politique publiée par OpenAI,
              les données envoyées à l’API ne servent pas à entraîner ses modèles par défaut, mais peuvent être gardées
              jusqu’à <span class="mono">30 j</span> pour détecter les abus. Seul un accord de conservation nulle (Zero
              Data Retention, ZDR) accordé au compte API de l’éditeur supprime cette conservation ; il ne se règle pas
              dans le code.
            </p>
            <p><strong>Statut ZDR du compte utilisé par Cloze :</strong>
              <span class="todo">[à compléter : accordé le … / non accordé]</span></p>
          </section>
          <section>
            <h2>Conservation dans Cloze</h2>
            <p>Les contrats et tout ce qui en dérive sont supprimés à l’échéance fixée par l’organisation
              (<span class="mono">365 j</span> par défaut), à la suppression du contrat, ou avec l’organisation. Les
              journaux techniques ne contiennent ni texte de contrat, ni question, ni secret.</p>
          </section>
        }
      }

      <footer class="legal-footer">
        <app-legal-links />
      </footer>
    </main>
  `,
})
export class LegalPage {
  /** Route data (app.routes.ts), bound by withComponentInputBinding. */
  readonly doc = input.required<LegalDoc>();

  readonly title = computed(() => LEGAL_PAGES.find((p) => p.doc === this.doc())?.label ?? '');
  protected readonly notLegalAdvice = NOT_LEGAL_ADVICE;
}
