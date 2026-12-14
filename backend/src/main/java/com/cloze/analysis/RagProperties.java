package com.cloze.analysis;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.PositiveOrZero;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * @param minRelevance fused score (0..1) a chunk must reach to be given to the model; none reaches it -> INSUFFICIENT_EVIDENCE
 * @param maxChunks    most chunks put in the prompt
 * @param inputCostPerMillionTokens  USD, for analysis_runs.estimated_cost of questions and analyses
 */
@Validated
@ConfigurationProperties("cloze.rag")
public record RagProperties(
        @DecimalMin("0") @DecimalMax("1") double minRelevance,
        @Min(1) @Max(20) int maxChunks,
        @NotNull @PositiveOrZero BigDecimal inputCostPerMillionTokens,
        @NotNull @PositiveOrZero BigDecimal outputCostPerMillionTokens) {

    private static final BigDecimal ONE_MILLION = BigDecimal.valueOf(1_000_000);

    /** USD */
    public BigDecimal estimatedCost(int promptTokens, int completionTokens) {
        return inputCostPerMillionTokens.multiply(BigDecimal.valueOf(promptTokens))
                .add(outputCostPerMillionTokens.multiply(BigDecimal.valueOf(completionTokens)))
                .divide(ONE_MILLION, 6, RoundingMode.HALF_UP);
    }
}
