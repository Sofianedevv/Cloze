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

/**
 * @param minRelevance fused score (0..1) a chunk must reach to be given to the model; none reaches it -> INSUFFICIENT_EVIDENCE
 * @param maxChunks    most chunks put in the prompt
 */
@Validated
@ConfigurationProperties("cloze.rag")
public record RagProperties(
        @DecimalMin("0") @DecimalMax("1") double minRelevance,
        @Min(1) @Max(20) int maxChunks,
        @NotNull @PositiveOrZero BigDecimal inputCostPerMillionTokens,
        @NotNull @PositiveOrZero BigDecimal outputCostPerMillionTokens) {
}
