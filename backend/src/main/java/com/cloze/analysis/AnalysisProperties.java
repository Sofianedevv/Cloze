package com.cloze.analysis;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

/**
 * @param maxAttempts           model calls for one analysis, first try included; then 502
 * @param minQuoteSimilarity    CitationGrounding score from which a quote is VERIFIED
 * @param orgRequestsPerHour    questions + analyses an organization may start per clock hour; then 429
 * @param maxInputTokens        estimated tokens of the first analysis prompt (whole contract) above which no model is
 *                              called; then 422
 */
@Validated
@ConfigurationProperties("cloze.analysis")
public record AnalysisProperties(
        @Min(1) @Max(5) int maxAttempts,
        @DecimalMin("0") @DecimalMax("1") double minQuoteSimilarity,
        @Min(1) int orgRequestsPerHour,
        @Min(1000) int maxInputTokens) {
}
