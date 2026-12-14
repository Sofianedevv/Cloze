package com.cloze.analysis;

import java.text.Normalizer;
import java.util.Locale;

/**
 * Deterministic check that a quote really comes from its source chunk. No model involved: same input, same verdict.
 * Quote and chunk are normalized (Unicode NFKC, lower case, punctuation removed, whitespace collapsed), then compared
 * word by word: exact containment scores 1, otherwise the score is 1 - (word edit distance to the closest passage of
 * the chunk) / (words in the quote).
 */
final class CitationGrounding {

    private CitationGrounding() {
    }

    static String normalize(String text) {
        return Normalizer.normalize(text, Normalizer.Form.NFKC)
                .toLowerCase(Locale.ROOT)
                .replaceAll("\\p{P}+", " ")
                // \s alone misses no-break spaces, common in French typography (« », 12 000 €)
                .replaceAll("[\\s\\p{Z}]+", " ")
                .strip();
    }

    /** 0..1; 0 when the quote is empty after normalization. */
    static double similarity(String quote, String chunk) {
        String q = normalize(quote);
        String c = normalize(chunk);
        if (q.isEmpty()) {
            return 0;
        }
        // word boundaries on both sides: "mois" must not match inside "moisson"
        if ((" " + c + " ").contains(" " + q + " ")) {
            return 1;
        }
        String[] quoteWords = q.split(" ");
        String[] chunkWords = c.isEmpty() ? new String[0] : c.split(" ");
        return Math.max(0, 1 - (double) closestPassageDistance(quoteWords, chunkWords) / quoteWords.length);
    }

    /**
     * Approximate substring matching (Sellers): edit distance between the quote and its best-matching run of
     * consecutive chunk words. The passage may start and end anywhere in the chunk, so row 0 costs nothing.
     * O(quote words x chunk words): a few thousand cells for a 500-token chunk.
     */
    private static int closestPassageDistance(String[] quote, String[] chunk) {
        int[] previous = new int[chunk.length + 1];
        int[] current = new int[chunk.length + 1];
        for (int i = 1; i <= quote.length; i++) {
            current[0] = i;
            for (int j = 1; j <= chunk.length; j++) {
                int substitution = previous[j - 1] + (quote[i - 1].equals(chunk[j - 1]) ? 0 : 1);
                current[j] = Math.min(substitution, Math.min(previous[j], current[j - 1]) + 1);
            }
            int[] swap = previous;
            previous = current;
            current = swap;
        }
        int best = quote.length;
        for (int distance : previous) {
            best = Math.min(best, distance);
        }
        return best;
    }
}
