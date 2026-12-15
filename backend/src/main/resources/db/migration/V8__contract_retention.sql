-- days a contract is kept after its upload; past that, the daily purge deletes it with its file, chunks and analyses.
-- expiry = contracts.created_at + retention_days, computed at read: changing the setting applies to every contract at once.
ALTER TABLE organizations
    ADD COLUMN retention_days integer NOT NULL DEFAULT 365 CHECK (retention_days BETWEEN 30 AND 3650);
