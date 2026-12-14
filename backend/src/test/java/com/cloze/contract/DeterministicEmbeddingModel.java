package com.cloze.contract;

import org.springframework.ai.document.Document;
import org.springframework.ai.embedding.Embedding;
import org.springframework.ai.embedding.EmbeddingModel;
import org.springframework.ai.embedding.EmbeddingRequest;
import org.springframework.ai.embedding.EmbeddingResponse;

import java.util.List;
import java.util.Random;
import java.util.stream.IntStream;

/** Test double of the external embedding client: same text, same 1536-d vector, no network. */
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
        Random random = new Random(text.hashCode());
        float[] v = new float[1536];
        for (int i = 0; i < v.length; i++) {
            v[i] = random.nextFloat();
        }
        return v;
    }
}
