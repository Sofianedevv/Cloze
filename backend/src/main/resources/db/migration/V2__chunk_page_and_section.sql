-- page_number is null for formats without pages (DOCX); section_title is null when the document has no headings/outline
ALTER TABLE contract_chunks
    ADD COLUMN page_number   integer,
    ADD COLUMN section_title varchar(500);
