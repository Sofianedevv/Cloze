# Cloze backend

API REST Spring Boot 4.2 (Java 21) de Cloze : contrats d'une organisation, découpés en chunks destinés à la recherche hybride (vecteur + plein texte) et à l'analyse de risques. PostgreSQL + pgvector, schéma géré par Flyway, `ddl-auto: validate`.

Justifications des choix : `../docs/decisions.md`. Ce fichier décrit seulement ce qui existe.

## Packages (`com.cloze`)

- `contract` : entités `Contract`, `ContractChunk`, enum `ContractStatus`, repositories, `ContractController` et DTO `ContractResponse` / `ChunkResponse`.
  Ingestion : `ContractFileType` (extension + signature), `ContractTextExtractor` (PDF par page + signets, DOCX par section), `ContractIngestionService` (`@Async` : découpage, embeddings, écriture SQL), `IngestionException` (message montrable à l'utilisateur).
- `security` : `SecurityConfig` (HTTP Basic stateless, CSRF désactivé, tout authentifié) et le principal `AuthenticatedUser`.
- `user` : entité `User` + `UserRepository.findByEmailIgnoreCase` (utilisé par le `UserDetailsService`).
- `organization` : entité `Organization` seule (pas de repository).
- `analysis` : entités `AnalysisRun`, `RiskRule`, enum `RiskSeverity`.
  Questions : `ContractQuestionController` / `ContractQuestionService` (SSE), `HybridChunkSearch`, `RagProperties` (seuils + tarifs).
  Analyse complète : `ContractAnalysisController` / `ContractAnalysisService` (BeanOutputConverter + validation + boucle de réparation), records `ContractAnalysis` (schéma), `CitationGrounding` (vérification déterministe des citations), `OrganizationQuota` (requêtes LLM par organisation et par heure), `AnalysisProperties`.
- `web` : `ApiExceptionHandler`, modèle d'erreur commun.

## Règle multi-tenant

- Le tenant vient toujours du principal `AuthenticatedUser.organizationId()`, jamais de la requête.
- Chaque méthode de repository prend `organizationId` (`findByIdAndOrganizationId`, `deleteByIdAndOrganizationId`...). Aucune lecture sans tenant.
- Un contrat d'une autre organisation répond 404 `ProblemDetail`, comme un contrat inexistant.
- En base : `contracts` porte `UNIQUE (id, organization_id)` ; `contract_chunks` et `analysis_runs` y référencent par FK composite `(contract_id, organization_id)` avec `ON DELETE CASCADE`. Un chunk ne peut pas pointer vers le contrat d'un autre tenant.
- Toute nouvelle table enfant de `contracts` doit suivre le même motif.

## Modèle d'erreur

- Toute erreur d'API est un `ProblemDetail` (RFC 9457, `application/problem+json`).
- `ApiExceptionHandler` étend `ResponseEntityExceptionHandler` (erreurs Spring MVC, ex. UUID invalide → 400) et gère `AuthenticationException` → 401, `AccessDeniedException` → 403, `Exception` → 500 (loggée).
- Les 401/403 levés dans les filtres Security passent par le `HandlerExceptionResolver` (entry point et access denied handler dans `SecurityConfig`), donc par `ApiExceptionHandler`.
- Les 404 métier : `ResponseStatusException(NOT_FOUND)` dans le controller.

## Schéma (`src/main/resources/db/migration/V1__init_schema.sql`)

- Extension `vector`. Clés `uuid` (`gen_random_uuid()`), dates `timestamptz`.
- `organizations`, `users` (email unique), `contracts` (status `UPLOADED|PROCESSING|READY|FAILED`, `failure_reason`).
- `contract_chunks` (V1 + V2) : `chunk_index` unique par contrat, `page_number` (null pour DOCX), `section_title` (null sans titres/signets), `embedding vector(1536)` (text-embedding-3-small) avec index HNSW `vector_cosine_ops`, `content_tsv` généré `to_tsvector('simple', content)` avec index GIN.
- `analysis_runs` : modèle, tokens, latence, coût estimé (USD) ; une ligne par question répondue ou par analyse. V3 ajoute `kind` (`QUESTION|ANALYSIS`, défaut `QUESTION`), `attempts` (défaut 1 ; pour `ANALYSIS`, appels au modèle de la boucle de réparation ; toujours 1 pour `QUESTION`) et `outcome` (`COMPLETED|INVALID_OUTPUT|PROVIDER_ERROR`, défaut `COMPLETED`). Les runs de question et les lignes antérieures à V3 gardent ces défauts.
- `organization_llm_usage` (V3) : compteur `requests` par `(organization_id, window_start)` (heure civile), pour le quota.
- `risk_rules` : règles par organisation, `UNIQUE (organization_id, code)`, sévérité `LOW|MEDIUM|HIGH|CRITICAL`.
- Changer de modèle d'embedding = nouvelle migration, ne jamais modifier V1.

## Lancer

```sh
docker compose up -d      # à la racine du repo : pgvector/pgvector:pg17 sur 5432, base/user/mdp cloze
./mvnw spring-boot:run    # dans backend/ ; surcharge via DATABASE_URL, DATABASE_USER, DATABASE_PASSWORD
./mvnw verify             # nécessite Docker
```

Variable requise au démarrage : `OPENAI_API_KEY` (embeddings `text-embedding-3-small`, 1536 dimensions).
Optionnelles (défaut ; bornes vérifiées au démarrage) :

- `OPENAI_CHAT_MODEL` (`gpt-4.1-mini`), `OPENAI_CHAT_INPUT_COST` / `OPENAI_CHAT_OUTPUT_COST` (0,40 / 1,60 USD par million de tokens ; ≥ 0)
- `RAG_MIN_RELEVANCE` (0,35 ; 0..1)
- `ANALYSIS_MAX_ATTEMPTS` (3 ; 1..5), `ANALYSIS_MIN_QUOTE_SIMILARITY` (0,85 ; 0..1), `ORG_REQUESTS_PER_HOUR` (60 ; ≥ 1), `ANALYSIS_MAX_INPUT_TOKENS` (200 000 ; ≥ 1 000 : tokens estimés du prompt d'analyse complète au-delà desquels l'analyse est refusée en 422)

Les tests (`ContractTenantIsolationTest`, `ContractIngestionTest`, `ContractTextExtractorTest`) démarrent leur propre `pgvector/pgvector:pg17` via Testcontainers (`@ServiceConnection`), sans dépendre du compose. Données seedées en JDBC, tenants neufs à chaque test. Le client d'embeddings est remplacé par `DeterministicEmbeddingModel` (`src/test/resources/config/application.yml` coupe l'auto-configuration OpenAI) ; PDF et DOCX de test sont générés en mémoire (`ContractFiles`).

## Endpoints (HTTP Basic, email + mot de passe)

| Méthode | Chemin | Réponse |
|---|---|---|
| POST | `/api/contracts` (multipart `file`, PDF ou DOCX, ≤ 20 MB) | 202 + `Location`, statut `UPLOADED` ; 400 vide, 415 type, 413 taille |
| GET | `/api/contracts` | contrats de l'organisation, `created_at` décroissant |
| GET | `/api/contracts/{id}` | `ContractResponse` (statut `UPLOADED → PROCESSING → READY \| FAILED`, `failureReason`) ou 404 |
| GET | `/api/contracts/{id}/chunks?page=0&size=20` | page de chunks par `chunk_index` (`size` ≤ 100) ou 404 |
| DELETE | `/api/contracts/{id}` | 204 (chunks et runs supprimés en cascade) ou 404 |
| GET | `/api/risk-rules` | 200 règles de l'organisation, triées par code |
| POST | `/api/risk-rules` (`code` `[A-Z][A-Z0-9_]{1,49}`, `title` ≤ 200, `description` ≤ 2000, `severity`) | 201 + `Location` ; 400 ; 409 si le code existe déjà dans l'organisation ou si elle a déjà 50 règles |
| PUT | `/api/risk-rules/{id}` (`title`, `description`, `severity`, `enabled` ; le code ne change pas) | 200 ou 404 |
| DELETE | `/api/risk-rules/{id}` | 204 ou 404 |
| POST | `/api/contracts/{id}/ask/stream` (`{"question"}`) | flux SSE `status`, `citations`, `token`, `refusal`, `done`, `error` ; avant le flux : 400, 404, 409, 429 (voir « Erreurs ») |
| GET | `/api/contracts/{id}/analysis` | 200 `ContractAnalysisResponse` de la dernière analyse réussie (sans appel au modèle ni quota), 204 si le contrat n'a jamais été analysé, 404 |
| POST | `/api/contracts/{id}/analysis` (sans corps) | 200 `ContractAnalysisResponse` ; 404, 409, 429, 502 (voir « Erreurs ») |

## Contrat JSON : analyse complète (`POST /api/contracts/{id}/analysis`)

Requête : `{id}` est un UUID (sinon 400) ; aucun corps ni `Content-Type`, en-tête `Authorization: Basic …`. En Angular : `http.post<ContractAnalysisResponse>(url, null)`.

Synchrone : la réponse part une fois les citations vérifiées, après 1 à 3 appels au modèle (chacun peut prendre plusieurs dizaines de secondes sur un long contrat) ; prévoir un timeout client large. Chaque appel relance et facture une nouvelle analyse, rien n'est mis en cache ni relisible plus tard : le client garde la réponse s'il veut la réafficher et ne relance jamais automatiquement.

Types (alignés sur les records `ContractAnalysis` et `ContractAnalysisService.ContractAnalysisResponse`) :

```ts
type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
type VerificationStatus = 'VERIFIED' | 'UNVERIFIED';

interface Citation {
  chunkId: string;                 // UUID cité par le modèle, pas forcément un chunk de ce contrat
  pageNumber: number | null;       // page du chunk stocké ; null pour un DOCX ou un chunkId hors de ce contrat
  quote: string;                   // texte du modèle, non vide
  verificationStatus: VerificationStatus;
  similarityScore: number;         // 0..1
}
interface SummaryItem { statement: string; citation: Citation }
interface RiskClause { ruleCode: string; severity: Severity; explanation: string; citation: Citation }
interface ContractSummary {
  parties: SummaryItem[];
  amounts: SummaryItem[];
  deadlines: SummaryItem[];
  penalties: SummaryItem[];
  termination: SummaryItem[];
  intellectualProperty: SummaryItem[];
}
interface ContractAnalysisResponse {
  runId: string;                   // UUID de la ligne analysis_runs, qui garde aussi le résultat (colonne result, V7)
  summary: ContractSummary;
  risks: RiskClause[];
  attempts: number;                // entier, 1..3
  promptTokens: number;            // entier
  completionTokens: number;        // entier
  latencyMs: number;               // entier
  estimatedCostUsd: number;        // nombre JSON décimal, 6 décimales
  createdAt: string;               // ISO-8601, instant du run
}
```

Exemple :

```json
{
  "runId": "8f0c2a4e-6b1d-4c3e-9a57-0d2f1e3b4c5d",
  "summary": {
    "parties": [
      { "statement": "Alpha SAS et Beta SARL",
        "citation": { "chunkId": "3d1e9b20-7c4a-4f0e-8b2d-5a6c7e8f9012", "pageNumber": 1,
                      "quote": "conclu entre la société Alpha SAS et la société Beta SARL",
                      "verificationStatus": "VERIFIED", "similarityScore": 1.0 } }
    ],
    "amounts": [],
    "deadlines": [],
    "penalties": [],
    "termination": [
      { "statement": "Préavis de trois mois",
        "citation": { "chunkId": "a2b4c6d8-1e3f-4a5b-9c7d-0e1f2a3b4c5d", "pageNumber": 2,
                      "quote": "Chaque partie peut résilier le contrat avec un préavis de 3 mois",
                      "verificationStatus": "VERIFIED", "similarityScore": 0.9166666666666666 } }
    ],
    "intellectualProperty": []
  },
  "risks": [
    { "ruleCode": "UNCAPPED_PENALTY", "severity": "HIGH", "explanation": "Pénalités de retard sans plafond.",
      "citation": { "chunkId": "c0ffee00-1234-4abc-8def-0123456789ab", "pageNumber": 3, "quote": "sans plafond",
                    "verificationStatus": "VERIFIED", "similarityScore": 1.0 } }
  ],
  "attempts": 1,
  "promptTokens": 1200,
  "completionTokens": 300,
  "latencyMs": 2140,
  "estimatedCostUsd": 0.000960,
  "createdAt": "2026-12-15T09:30:00Z"
}
```

Règles :

- Seul `pageNumber` peut être `null`. Les six rubriques de `summary` et `risks` sont toujours présentes : une liste vide signifie que le modèle n'a rien trouvé. `citation` est toujours présente ; `statement`, `explanation` et `quote` ne sont jamais vides.
- `statement`, `explanation` et `quote` sont le texte du modèle, renvoyé sans contrôle. Ce qui est recalculé côté serveur, jamais pris du modèle : `pageNumber`, `verificationStatus`, `similarityScore` et `severity`.
- Ordre des listes : celui du modèle, non garanti (pas de tri par sévérité).
- `ruleCode` est le code d'une règle activée de l'organisation (`risk_rules`), chaîne libre non énumérée ; aucun endpoint n'expose encore les règles ni leur libellé : afficher `explanation`. `severity` est celle de la règle.
- `similarityScore` : citation et chunk sont normalisés (Unicode NFKC, minuscules, ponctuation retirée, espaces y compris insécables fusionnés). Citation contenue telle quelle, à des limites de mots (« mois » ne correspond pas dans « moisson ») → 1. Sinon 1 − (distance d'édition en mots avec le passage le plus proche du chunk) / (mots de la citation). `chunkId` hors de ce contrat, ou citation vide après normalisation (ponctuation seule) → 0.
- `VERIFIED` si `similarityScore` ≥ 0,85, sinon `UNVERIFIED` : la citation n'a pas été retrouvée dans le texte cité, à afficher avec un avertissement.
- `promptTokens`, `completionTokens` et `estimatedCostUsd` cumulent toutes les tentatives. Si le fournisseur ne renvoie pas d'usage, les tokens valent 0 et `model` vaut `unknown` dans `analysis_runs`.
- Seuils et limites (0,85, 3 tentatives, 60 requêtes/heure) : configurables côté serveur, voir « Lancer ».

## Erreurs des endpoints IA (`ask/stream`, `analysis`)

Toutes en `ProblemDetail` (`Content-Type: application/problem+json`), par exemple :

```json
{ "type": "about:blank", "title": "Bad Gateway", "status": 502,
  "detail": "Le modèle de langage n’a pas produit d’analyse valide après 3 tentatives. Réessayez plus tard.",
  "instance": "/api/contracts/8f0c2a4e-6b1d-4c3e-9a57-0d2f1e3b4c5d/analysis" }
```

| Statut | Quand | Quota consommé |
|---|---|---|
| 400 | `{id}` non UUID ; `ask/stream` : corps absent, JSON invalide, `question` vide ou > 2000 caractères | non |
| 401 | identifiants absents ou faux (sans en-tête `WWW-Authenticate` : pas de popup navigateur) | non |
| 404 | contrat absent ou d'une autre organisation (même réponse) | non |
| 409 | contrat pas encore `READY` (`UPLOADED`, `PROCESSING` ou `FAILED` : relire `GET /api/contracts/{id}`) | non |
| 422 (`analysis`) | `detail` « Ce contrat est trop long pour une analyse complète : environ N tokens, pour M au plus… » : prompt estimé (tokenizer `o200k_base`) au-delà de `ANALYSIS_MAX_INPUT_TOKENS` ; aucun appel au modèle ni run, mais une requête de quota consommée (le contrôle coûte du calcul) ; les questions restent possibles | non |
| 429 | quota de l'organisation atteint : 60 requêtes (questions + analyses) par heure civile, compteur remis à zéro à l'heure pile ; pas d'en-tête `Retry-After` | non |
| 502 (`analysis`) | `detail` « … n’a pas produit d’analyse valide après N tentatives … » : sortie toujours invalide, run enregistré `INVALID_OUTPUT` avec les tokens de toutes les tentatives | oui |
| 502 (`analysis`) | `detail` « Le fournisseur du modèle de langage a renvoyé une erreur … » : panne du fournisseur ; à la 1ʳᵉ tentative aucun run, ensuite run `PROVIDER_ERROR` avec les tokens des tentatives déjà répondues (`attempts` compte l'appel en panne) | oui |
| 500 | erreur inattendue (par exemple base indisponible), `detail` « Erreur inattendue. », aucun run enregistré | oui |

Le quota est pris après les contrôles 404/409, avant le contrôle de longueur 422 de `analysis` et avant tout appel IA. Côté `ask/stream`, il est aussi consommé quand le garde-fou refuse sans appeler le modèle (`refusal` + `done` sans `runId`). Une fois le flux ouvert (HTTP 200), une panne du fournisseur d'embeddings ou de chat arrive dans un événement SSE `error` (`{"detail": "..."}`), pas en 502.

## Raccourcis connus

- HTTP Basic sur la table `users` en attendant JWT (écran de login Angular).
- `embedding` et `content_tsv` ne sont pas mappés en JPA : écrits et interrogés en SQL.
- Fichier uploadé gardé en mémoire seulement : un redémarrage pendant l'ingestion laisse le contrat `UPLOADED`/`PROCESSING`.
- Section d'une page PDF = dernier signet qui commence sur cette page (le texte au-dessus de ce titre est rattaché à la nouvelle section).
- Pas d'OCR : un PDF scanné finit `FAILED` (« Aucun texte trouvé dans le fichier … »).
- Analyse complète : tout le contrat part dans un seul prompt (pas de découpage pour les très longs contrats) et le thread HTTP attend le modèle.
- Aucune règle de risque n'est créée par défaut ni par API : sans ligne `risk_rules`, `risks` est toujours vide.
- Fenêtres de quota passées jamais purgées (`organization_llm_usage`).
