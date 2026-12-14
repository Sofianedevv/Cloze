-- original upload, served back to the viewer; one row per contract, deleted with it
CREATE TABLE contract_files (
    contract_id     uuid  PRIMARY KEY,
    organization_id uuid  NOT NULL,
    content         bytea NOT NULL,
    FOREIGN KEY (contract_id, organization_id) REFERENCES contracts (id, organization_id) ON DELETE CASCADE
);
