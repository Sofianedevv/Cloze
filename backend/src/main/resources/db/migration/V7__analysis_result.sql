-- the grounded analysis as returned to the client, so it can be read again without paying for a new run
ALTER TABLE analysis_runs
    ADD COLUMN result jsonb,
    ADD CONSTRAINT analysis_runs_result_only_completed_analysis
        CHECK (result IS NULL OR (kind = 'ANALYSIS' AND outcome = 'COMPLETED'));

-- latest completed analysis of a contract
CREATE INDEX analysis_runs_latest_analysis_idx ON analysis_runs (organization_id, contract_id, created_at DESC)
    WHERE result IS NOT NULL;
