# Décisions d'architecture

Une ligne par décision : date — décision — raison.

- 2026-12-14 — Monorepo `backend/` (Spring Boot) + `frontend/` (Angular) — une tranche verticale tient dans un seul changement.
- 2026-12-14 — PostgreSQL + pgvector pour données et embeddings — une seule base, filtrage d'appartenance dans la même requête SQL.
- 2026-12-14 — Erreurs API en `ProblemDetail` (RFC 9457) — format standard, lu par un seul intercepteur côté Angular.
- 2026-12-14 — Ressource d'un autre propriétaire → `404` — ne révèle pas l'existence de la ressource.
- 2026-12-14 — Spring Boot 4.2.0, Hibernate 7.4, Testcontainers 2 (`pgvector/pgvector:pg17`) — dernières versions stables.
- 2026-12-14 — Isolation par `organizationId` dans chaque requête du dépôt (pas de lecture sans tenant) + FK composites `(contract_id, organization_id)` — un chunk ou une analyse ne peut pas pointer vers le contrat d'une autre organisation, même par erreur applicative.
- 2026-12-14 — Auth HTTP Basic sur la table `users` (BCrypt délégué), sans session — remplacée par JWT avec l'écran de login Angular.
- 2026-12-14 — Erreurs 401/403 des filtres Security renvoyées vers `ApiExceptionHandler` — un seul endroit produit les `ProblemDetail`.
- 2026-12-14 — `embedding vector(1536)` (text-embedding-3-small), index HNSW `vector_cosine_ops` ; `content_tsv` généré avec la config `simple` + index GIN — à changer par migration si le modèle ou la langue changent.
- 2026-12-14 — `embedding` et `content_tsv` non mappés en JPA — écrits et interrogés en SQL natif à l'ingestion/recherche.
