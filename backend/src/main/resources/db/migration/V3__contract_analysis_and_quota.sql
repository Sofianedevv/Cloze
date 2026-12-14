-- QUESTION = one RAG answer (slice 3), ANALYSIS = one full structured analysis, all repair attempts included
ALTER TABLE analysis_runs
    ADD COLUMN kind     varchar(20) NOT NULL DEFAULT 'QUESTION' CHECK (kind IN ('QUESTION', 'ANALYSIS')),
    ADD COLUMN attempts integer     NOT NULL DEFAULT 1,
    ADD COLUMN outcome  varchar(20) NOT NULL DEFAULT 'COMPLETED' CHECK (outcome IN ('COMPLETED', 'INVALID_OUTPUT', 'PROVIDER_ERROR'));

-- fixed hourly window per organization: one atomic upsert both checks and counts a request
CREATE TABLE organization_llm_usage (
    organization_id uuid        NOT NULL REFERENCES organizations (id) ON DELETE CASCADE,
    window_start    timestamptz NOT NULL,
    requests        integer     NOT NULL,
    PRIMARY KEY (organization_id, window_start)
);
