package com.cloze.contract;

import org.springframework.http.MediaType;

import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;

enum ContractFileType {
    PDF(".pdf", "%PDF-".getBytes(), MediaType.APPLICATION_PDF),
    DOCX(".docx", new byte[] {'P', 'K', 3, 4},
            MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.wordprocessingml.document"));

    private final String extension;
    private final byte[] signature;
    private final MediaType mediaType;

    ContractFileType(String extension, byte[] signature, MediaType mediaType) {
        this.extension = extension;
        this.signature = signature;
        this.mediaType = mediaType;
    }

    MediaType mediaType() {
        return mediaType;
    }

    /** The client's Content-Type is not trusted: the extension and the file's leading bytes must both match. */
    static Optional<ContractFileType> detect(String fileName, byte[] bytes) {
        String name = fileName.toLowerCase(Locale.ROOT);
        return Arrays.stream(values())
                .filter(t -> name.endsWith(t.extension) && bytes.length >= t.signature.length
                        && Arrays.equals(bytes, 0, t.signature.length, t.signature, 0, t.signature.length))
                .findFirst();
    }
}
