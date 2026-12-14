package com.cloze.contract;

import java.util.Arrays;
import java.util.Locale;
import java.util.Optional;

enum ContractFileType {
    PDF(".pdf", "%PDF-".getBytes()),
    DOCX(".docx", new byte[] {'P', 'K', 3, 4});

    private final String extension;
    private final byte[] signature;

    ContractFileType(String extension, byte[] signature) {
        this.extension = extension;
        this.signature = signature;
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
