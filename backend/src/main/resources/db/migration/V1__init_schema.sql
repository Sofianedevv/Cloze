CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE organizations (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       varchar(200) NOT NULL,
    created_at timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE users (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid         NOT NULL REFERENCES organizations (id),
    email           varchar(320) NOT NULL UNIQUE,
    password_hash   varchar(255) NOT NULL,
    created_at      timestamptz  NOT NULL DEFAULT now()
);
CREATE INDEX users_organization_idx ON users (organization_id);

CREATE TABLE contracts (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid         NOT NULL REFERENCES organizations (id),
    uploaded_by     uuid         NOT NULL REFERENCES users (id),
    title           varchar(300) NOT NULL,
    file_name       varchar(300) NOT NULL,
    status          varchar(20)  NOT NULL DEFAULT 'UPLOADED'
        CHECK (status IN ('UPLOADED', 'PROCESSING', 'READY', 'FAILED')),
    failure_reason  varchar(1000),
    created_at      timestamptz  NOT NULL DEFAULT now(),
    updated_at      timestamptz  NOT NULL DEFAULT now(),
    -- target of composite FKs: children cannot point to a contract of another organization
    UNIQUE (id, organization_id)
);
CREATE INDEX contracts_organization_idx ON contracts (organization_id, created_at DESC);

CREATE TABLE contract_chunks (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contract_id     uuid    NOT NULL,
    organization_id uuid    NOT NULL,
    chunk_index     integer NOT NULL,
    content         text    NOT NULL,
    -- 1536 = OpenAI text-embedding-3-small; change with a new migration if the model changes
    embedding       vector(1536),
    content_tsv     tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
    FOREIGN KEY (contract_id, organization_id) REFERENCES contracts (id, organization_id) ON DELETE CASCADE,
    UNIQUE (contract_id, chunk_index)
);
CREATE INDEX contract_chunks_organization_idx ON contract_chunks (organization_id);
CREATE INDEX contract_chunks_embedding_idx ON contract_chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX contract_chunks_tsv_idx ON contract_chunks USING gin (content_tsv);

CREATE TABLE analysis_runs (
    id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    contract_id       uuid           NOT NULL,
    organization_id   uuid           NOT NULL,
    model             varchar(100)   NOT NULL,
    prompt_tokens     integer        NOT NULL DEFAULT 0,
    completion_tokens integer        NOT NULL DEFAULT 0,
    latency_ms        bigint         NOT NULL DEFAULT 0,
    estimated_cost    numeric(12, 6) NOT NULL DEFAULT 0,
    created_at        timestamptz    NOT NULL DEFAULT now(),
    FOREIGN KEY (contract_id, organization_id) REFERENCES contracts (id, organization_id) ON DELETE CASCADE
);
CREATE INDEX analysis_runs_contract_idx ON analysis_runs (organization_id, contract_id);

CREATE TABLE risk_rules (
    id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid          NOT NULL REFERENCES organizations (id),
    code            varchar(50)   NOT NULL,
    title           varchar(200)  NOT NULL,
    description     varchar(2000) NOT NULL,
    severity        varchar(10)   NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    enabled         boolean       NOT NULL DEFAULT true,
    created_at      timestamptz   NOT NULL DEFAULT now(),
    UNIQUE (organization_id, code)
);
