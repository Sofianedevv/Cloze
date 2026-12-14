package com.cloze.analysis;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.util.Arrays;
import java.util.List;
import java.util.UUID;

/**
 * Hybrid retrieval over one contract's chunks: cosine similarity (pgvector) fused with full-text rank (tsvector),
 * filtered by tenant in the same query, and cut at a minimum fused score.
 */
@Component
public class HybridChunkSearch {

    // the embedding carries the meaning; full text rewards exact legal terms (article numbers, defined words)
    static final double VECTOR_WEIGHT = 0.7;
    static final double TEXT_WEIGHT = 0.3;

    public record ScoredChunk(UUID id, int chunkIndex, Integer pageNumber, String sectionTitle, String content,
                              double score) {
    }

    private final JdbcTemplate jdbc;

    public HybridChunkSearch(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * Scores every chunk of the contract (no ANN index: one contract is a few hundred chunks at most).
     * Text query: the question's words OR-ed, as AND would almost never match a whole question. Words of 1-2 letters
     * (le, de, la, l', d') are dropped first: the 'simple' config keeps them and they match nearly every chunk.
     * Digits are kept (article 5).
     * ts_rank_cd normalization 32 maps the rank to 0..1, like cosine similarity.
     */
    public List<ScoredChunk> search(UUID contractId, UUID organizationId, float[] questionEmbedding, String question,
                                    double minScore, int limit) {
        return jdbc.query("""
                        select id, chunk_index, page_number, section_title, content, score from (
                            select c.*,
                                   ? * coalesce(1 - (c.embedding <=> cast(? as vector)), 0)
                                 + ? * ts_rank_cd(c.content_tsv,
                                         cast(replace(cast(plainto_tsquery('simple', regexp_replace(?, '\\m[[:alpha:]]{1,2}\\M', ' ', 'g')) as text), '&', '|') as tsquery), 32) as score
                            from contract_chunks c
                            where c.contract_id = ? and c.organization_id = ?
                        ) scored
                        where score >= ? and score <> 'NaN' -- zero vector: cosine is NaN, and Postgres sorts NaN above every number
                        order by score desc, chunk_index
                        limit ?""",
                (rs, i) -> new ScoredChunk(rs.getObject("id", UUID.class), rs.getInt("chunk_index"),
                        rs.getObject("page_number", Integer.class), rs.getString("section_title"),
                        rs.getString("content"), rs.getDouble("score")),
                VECTOR_WEIGHT, Arrays.toString(questionEmbedding), TEXT_WEIGHT, question,
                contractId, organizationId, minScore, limit);
    }
}
