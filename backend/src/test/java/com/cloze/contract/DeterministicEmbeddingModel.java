package com.cloze.contract;

import org.springframework.ai.document.Document;
import org.springframework.ai.embedding.Embedding;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.embedding.EmbeddingRequest;
import org.springframework.ai.embedding.EmbeddingResponse;

import java.util.List;
import java.util.Locale;
import java.util.stream.IntStream;

/**
 * Test double of the external embedding client: same text, same 1536-d vector, no network.
 * Bag of words (one hashed dimension per word), so cosine similarity grows with the words two texts share,
 * which is what relevance-threshold tests need.
 */
public class DeterministicEmbeddingModel implements EmbeddingModel {

    /** A text containing this fails like a provider outage. */
    public static final String PROVIDER_FAILURE = "EMBEDDING-PROVIDER-DOWN";

    @Override
    public EmbeddingResponse call(EmbeddingRequest request) {
        List<String> texts = request.getInstructions();
        return new EmbeddingResponse(IntStream.range(0, texts.size())
                .mapToObj(i -> new Embedding(vector(texts.get(i)), i)).toList());
    }

    @Override
    public float[] embed(Document document) {
        return vector(document.getText());
    }

    private static float[] vector(String text) {
        if (text.contains(PROVIDER_FAILURE)) {
            throw new IllegalStateException("503 from embedding provider");
        }
        float[] v = new float[1536];
        for (String word : text.toLowerCase(Locale.ROOT).split("[^\\p{L}\\p{N}]+")) {
            if (!word.isEmpty()) {
                v[Math.floorMod(word.hashCode(), v.length)] += 1;
            }
        }
        return v;
    }
}
