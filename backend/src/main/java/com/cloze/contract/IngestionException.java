package com.cloze.contract;

/** Failure whose message is safe and useful to show to the user as the contract's failureReason. */
class IngestionException extends RuntimeException {

    IngestionException(String message, Throwable cause) {
        super(message, cause);
    }
}
