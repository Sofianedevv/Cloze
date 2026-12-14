# Cloze backend

API REST Spring Boot 4.2 (Java 21) de Cloze : contrats d'une organisation, découpés en chunks destinés à la recherche hybride (vecteur + plein texte) et à l'analyse de risques. PostgreSQL + pgvector, schéma géré par Flyway, `ddl-auto: validate`.

Justifications des choix : `../docs/decisions.md`. Ce fichier décrit seulement ce qui existe.

## Packages (`com.cloze`)

- `contract` : entités `Contract`, `ContractChunk`, enum `ContractStatus`, repositories, `ContractController` et DTO `ContractResponse` / `ChunkResponse`.
  Ingestion : `ContractFileType` (extension + signature), `ContractTextExtractor` (PDF par page + signets, DOCX par section), `ContractIngestionService` (`@Async` : découpage, embeddings, écriture SQL), `IngestionException` (message montrable à l'utilisateur).
- `security` : `SecurityConfig` (HTTP Basic stateless, CSRF désactivé, tout authentifié) et le principal `AuthenticatedUser`.
- `user` : entité `User` + `UserRepository.findByEmailIgnoreCase` (utilisé par le `UserDetailsService`).
- `organization` : entité `Organization` seule (pas de repository).
- `analysis` : entités `AnalysisRun`, `RiskRule`, enum `RiskSeverity` ; pas encore de repository ni d'endpoint.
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
- `analysis_runs` : modèle, tokens, latence, coût estimé par analyse.
- `risk_rules` : règles par organisation, `UNIQUE (organization_id, code)`, sévérité `LOW|MEDIUM|HIGH|CRITICAL`.
- Changer de modèle d'embedding = nouvelle migration, ne jamais modifier V1.

## Lancer

```sh
docker compose up -d      # à la racine du repo : pgvector/pgvector:pg17 sur 5432, base/user/mdp cloze
./mvnw spring-boot:run    # dans backend/ ; surcharge via DATABASE_URL, DATABASE_USER, DATABASE_PASSWORD
./mvnw verify             # nécessite Docker
```

Variable requise au démarrage : `OPENAI_API_KEY` (embeddings `text-embedding-3-small`, 1536 dimensions).

Les tests (`ContractTenantIsolationTest`, `ContractIngestionTest`, `ContractTextExtractorTest`) démarrent leur propre `pgvector/pgvector:pg17` via Testcontainers (`@ServiceConnection`), sans dépendre du compose. Données seedées en JDBC, tenants neufs à chaque test. Le client d'embeddings est remplacé par `DeterministicEmbeddingModel` (`src/test/resources/config/application.yml` coupe l'auto-configuration OpenAI) ; PDF et DOCX de test sont générés en mémoire (`ContractFiles`).

## Endpoints (HTTP Basic, email + mot de passe)

| Méthode | Chemin | Réponse |
|---|---|---|
| POST | `/api/contracts` (multipart `file`, PDF ou DOCX, ≤ 20 MB) | 202 + `Location`, statut `UPLOADED` ; 400 vide, 415 type, 413 taille |
| GET | `/api/contracts` | contrats de l'organisation, `created_at` décroissant |
| GET | `/api/contracts/{id}` | `ContractResponse` (statut `UPLOADED → PROCESSING → READY \| FAILED`, `failureReason`) ou 404 |
| GET | `/api/contracts/{id}/chunks?page=0&size=20` | page de chunks par `chunk_index` (`size` ≤ 100) ou 404 |
| DELETE | `/api/contracts/{id}` | 204 (chunks et runs supprimés en cascade) ou 404 |

## Raccourcis connus

- HTTP Basic sur la table `users` en attendant JWT (écran de login Angular).
- `embedding` et `content_tsv` ne sont pas mappés en JPA : écrits et interrogés en SQL.
- Fichier uploadé gardé en mémoire seulement : un redémarrage pendant l'ingestion laisse le contrat `UPLOADED`/`PROCESSING`.
- Section d'une page PDF = dernier signet qui commence sur cette page (le texte au-dessus de ce titre est rattaché à la nouvelle section).
- Pas d'OCR : un PDF scanné finit `FAILED` (« No text found »).
