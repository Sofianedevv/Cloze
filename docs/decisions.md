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
- 2026-12-14 — Spring AI 2.1.0 (BOM), starter OpenAI avec seul l'embedding actif (`spring.ai.model.*: none` pour le reste) — ligne compatible Spring Boot 4.2 ; pas de clé ni de modèle inutilisés au démarrage.
- 2026-12-14 — Ingestion en `@Async` sur l'executor Spring Boot par défaut, fichier gardé en mémoire jusqu'au traitement — le thread HTTP répond 202 tout de suite ; un redémarrage pendant le traitement laisse le contrat bloqué (à reprendre si besoin en persistant le fichier).
- 2026-12-14 — Type de fichier validé par extension + signature (`%PDF-`, `PK\3\4`), pas par le Content-Type client ; taille limitée par `spring.servlet.multipart.max-file-size` (413) — le client ne décide pas de ce qui est parsé.
- 2026-12-14 — PDF : `PagePdfDocumentReader` (un document par page) + titre de section tiré des signets PDF ; DOCX : Apache POI, une section par paragraphe de style titre — numéro de page exact par chunk, sections quand le document les fournit.
- 2026-12-14 — Découpage `TokenTextSplitter` 500 tokens, chevauchement 80, par page/section (un chunk ne traverse jamais deux pages) ; embeddings par lots `TokenCountBatchingStrategy` — clause ≈ chunk, limites d'entrée du fournisseur respectées.
- 2026-12-14 — Chunks + statut `READY` écrits dans une seule transaction ; toute erreur → `FAILED` avec un message destiné à l'utilisateur, détail technique seulement dans les logs — pas de contrat à moitié indexé.
- 2026-12-14 — `GET /api/contracts/{id}/chunks` paginé (`PagedModel`, `size` ≤ 100, tri fixe `chunkIndex`) — réponse bornée, pas de tri arbitraire côté client.
- 2026-12-14 — Recherche hybride dans une seule requête SQL : score = 0,7 × similarité cosinus + 0,3 × `ts_rank_cd` normalisé (mots de la question en OU, sans les mots alphabétiques de 1-2 lettres que la config `simple` garde), filtré par contrat + organisation, coupé à `cloze.rag.min-relevance` (0,35 par défaut) — pas d'index ANN pour un seul contrat ; seuil absolu (pas RRF) pour pouvoir dire « rien de pertinent ».
- 2026-12-14 — Aucun chunk au-dessus du seuil → événement `refusal` `INSUFFICIENT_EVIDENCE` sans appel au LLM ; le prompt système impose citations `[n]` et la même phrase de refus si les extraits ne suffisent pas ; une réponse du modèle contenant cette phrase finit aussi en `refusal` + `done` `INSUFFICIENT_EVIDENCE` — le modèle ne voit jamais un contexte vide, et le client a le même statut typé dans les deux cas.
- 2026-12-14 — Q/R en `POST /api/contracts/{id}/ask/stream` (SSE via `Flux<ServerSentEvent>` sur Spring MVC), événements `status`, `citations`, `token`, `refusal`, `done`, `error` ; appartenance et statut `READY` vérifiés avant le flux (404/409 en `ProblemDetail`) — la question reste hors des URL ; le front lit le flux avec `fetch`, pas `EventSource`.
- 2026-12-14 — Une ligne `analysis_runs` par réponse générée (tokens issus de l'usage du dernier chunk OpenAI, latence totale, coût = tarifs `cloze.rag.*-cost-per-million-tokens`) ; y compris quand le modèle refuse ; rien n'est enregistré pour un refus du garde-fou, une erreur ou un client qui coupe — seuls les appels LLM aboutis sont mesurés.
- 2026-12-14 — Chat OpenAI `gpt-4.1-mini` (`OPENAI_CHAT_MODEL`), température 0, `NoOpTemplateRenderer` — le texte du contrat peut contenir `{}` et ne doit jamais être interprété comme un template.
