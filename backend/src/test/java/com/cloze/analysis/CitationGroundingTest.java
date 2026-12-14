package com.cloze.analysis;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

class CitationGroundingTest {

    private static final String CHUNK = "Article 5 - Résiliation. Chaque partie peut résilier le contrat avec un préavis de trois mois.\n"
            + "Le prix annuel est fixé à 12 000 € payables « par trimestre ».";

    @Test
    void normalizesCasePunctuationAndWhitespace() {
        assertThat(CitationGrounding.normalize("  Préavis : TROIS   mois…  « net » ")).isEqualTo("préavis trois mois net");
    }

    @Test
    void exactQuoteModuloCaseSpacesAndPunctuationScoresOne() {
        assertThat(CitationGrounding.similarity("chaque PARTIE peut résilier le contrat,   avec un préavis de trois mois", CHUNK)).isEqualTo(1);
        // no-break space and typographic quotes in the chunk, plain ones in the quote
        assertThat(CitationGrounding.similarity("12 000 € payables \"par trimestre\"", CHUNK)).isEqualTo(1);
    }

    @Test
    void oneWordChangedOutOfTwelveScoresElevenTwelfths() {
        assertThat(CitationGrounding.similarity("Chaque partie peut résilier le contrat avec un préavis de 3 mois", CHUNK))
                .isCloseTo(11.0 / 12, within(1e-9));
    }

    @Test
    void missingOrExtraWordCostsOneEdit() {
        assertThat(CitationGrounding.similarity("Chaque partie peut résilier contrat avec un préavis de trois mois", CHUNK))
                .isCloseTo(1 - 1.0 / 11, within(1e-9));
        assertThat(CitationGrounding.similarity("Chaque partie peut librement résilier le contrat avec un préavis de trois mois", CHUNK))
                .isCloseTo(1 - 1.0 / 13, within(1e-9));
    }

    @Test
    void fabricatedQuoteScoresLow() {
        assertThat(CitationGrounding.similarity("Le prestataire garantit une disponibilité de 99,9 % du service", CHUNK)).isLessThan(0.3);
    }

    @Test
    void wordsMustMatchWholeWords() {
        assertThat(CitationGrounding.similarity("mois", "La moisson est faite")).isZero();
    }

    @Test
    void emptyQuoteOrChunkScoresZero() {
        assertThat(CitationGrounding.similarity(" ... ", CHUNK)).isZero();
        assertThat(CitationGrounding.similarity("trois mois", "")).isZero();
    }
}
