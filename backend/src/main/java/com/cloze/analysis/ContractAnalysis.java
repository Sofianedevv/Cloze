package com.cloze.analysis;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

import java.util.List;
import java.util.UUID;

/**
 * Structured analysis of one contract: the schema the model fills (through BeanOutputConverter) and the body sent to
 * the client once citations are grounded. Absent topics are empty lists, never null: null means the model skipped a field.
 */
public record ContractAnalysis(@NotNull @Valid ContractSummary summary, @NotNull List<@NotNull @Valid RiskClause> risks) {

    public record ContractSummary(
            @NotNull List<@NotNull @Valid SummaryItem> parties,
            @NotNull List<@NotNull @Valid SummaryItem> amounts,
            @NotNull List<@NotNull @Valid SummaryItem> deadlines,
            @NotNull List<@NotNull @Valid SummaryItem> penalties,
            @NotNull List<@NotNull @Valid SummaryItem> termination,
            @NotNull List<@NotNull @Valid SummaryItem> intellectualProperty) {
    }

    public record SummaryItem(@NotBlank String statement, @NotNull @Valid Citation citation) {
    }

    /** ruleCode: code of an enabled risk_rules row of the organization; severity is then taken from that rule (the model's is ignored). */
    public record RiskClause(@NotBlank String ruleCode, RiskSeverity severity, @NotBlank String explanation,
                             @NotNull @Valid Citation citation) {
    }

    /** pageNumber, verificationStatus and similarityScore are recomputed by CitationGrounding: the model's values are ignored. */
    public record Citation(@NotNull UUID chunkId, Integer pageNumber, @NotBlank String quote,
                           VerificationStatus verificationStatus, double similarityScore) {
    }

    public enum VerificationStatus { VERIFIED, UNVERIFIED }
}
