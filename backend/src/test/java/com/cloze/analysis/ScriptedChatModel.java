package com.cloze.analysis;

import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.metadata.ChatResponseMetadata;
import org.springframework.ai.chat.metadata.DefaultUsage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.chat.prompt.Prompt;
import reactor.core.publisher.Flux;

import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Test double of the external chat client: streams a fixed answer in tokens, then a last chunk with the usage,
 * like OpenAI with include_usage. Keeps every prompt it receives so tests can check what reached the model.
 */
public class ScriptedChatModel implements ChatModel {

    public static final List<String> ANSWER_TOKENS = List.of("Le préavis ", "est de trois mois ", "[1].");
    public static final int PROMPT_TOKENS = 1200;
    public static final int COMPLETION_TOKENS = 300;
    public static final String MODEL = "scripted-model";
    /** A question containing this fails like a provider outage, after one token. One word: it barely moves retrieval scores. */
    public static final String PROVIDER_FAILURE = "CHATPROVIDERDOWN";
    /** A question containing this gets the refusal sentence the system prompt asks for. */
    public static final String REFUSES = "CHATREFUSES";
    public static final List<String> REFUSAL_TOKENS = List.of("« Information absente ou insuffisamment ",
            "étayée dans le document. »");

    private final List<String> prompts = new CopyOnWriteArrayList<>();

    public List<String> prompts() {
        return prompts;
    }

    @Override
    public Flux<ChatResponse> stream(Prompt prompt) {
        String text = prompt.getContents();
        prompts.add(text);
        Flux<ChatResponse> tokens = Flux.fromIterable(text.contains(REFUSES) ? REFUSAL_TOKENS : ANSWER_TOKENS)
                .map(ScriptedChatModel::chunk);
        if (text.contains(PROVIDER_FAILURE)) {
            return tokens.take(1).concatWith(Flux.error(new IllegalStateException("503 from chat provider")));
        }
        return tokens.concatWith(Flux.just(new ChatResponse(List.of(),
                ChatResponseMetadata.builder().model(MODEL).usage(new DefaultUsage(PROMPT_TOKENS, COMPLETION_TOKENS)).build())));
    }

    @Override
    public ChatResponse call(Prompt prompt) {
        throw new UnsupportedOperationException("Only streaming is used");
    }

    private static ChatResponse chunk(String token) {
        return new ChatResponse(List.of(new Generation(new AssistantMessage(token))));
    }
}
