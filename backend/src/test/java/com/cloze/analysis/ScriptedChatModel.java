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
import java.util.Map;
import java.util.Queue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Test double of the external chat client. stream: a fixed answer in tokens, then a last chunk with the usage,
 * like OpenAI with include_usage. call: the next reply scripted for a marker found in the prompt, with the same usage.
 * Keeps every prompt it receives so tests can check what reached the model.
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
    private final Map<String, Queue<String>> scripts = new ConcurrentHashMap<>();

    /** Replies, in order, to the call() prompts containing marker. A reply equal to PROVIDER_FAILURE fails like an outage. */
    public void script(String marker, String... replies) {
        scripts.put(marker, new ConcurrentLinkedQueue<>(List.of(replies)));
    }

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
        String text = prompt.getContents();
        prompts.add(text);
        String reply = scripts.entrySet().stream().filter(e -> text.contains(e.getKey())).findFirst()
                .map(e -> e.getValue().poll())
                .orElseThrow(() -> new IllegalStateException("No scripted reply left for this prompt"));
        if (reply.equals(PROVIDER_FAILURE)) {
            throw new IllegalStateException("503 from chat provider");
        }
        return new ChatResponse(List.of(new Generation(new AssistantMessage(reply))),
                ChatResponseMetadata.builder().model(MODEL).usage(new DefaultUsage(PROMPT_TOKENS, COMPLETION_TOKENS)).build());
    }

    private static ChatResponse chunk(String token) {
        return new ChatResponse(List.of(new Generation(new AssistantMessage(token))));
    }
}
