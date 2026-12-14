package com.cloze.contract;

import java.util.UUID;

public record ChunkResponse(UUID id, int chunkIndex, Integer pageNumber, String sectionTitle, String content) {

    static ChunkResponse from(ContractChunk c) {
        return new ChunkResponse(c.getId(), c.getChunkIndex(), c.getPageNumber(), c.getSectionTitle(), c.getContent());
    }
}
