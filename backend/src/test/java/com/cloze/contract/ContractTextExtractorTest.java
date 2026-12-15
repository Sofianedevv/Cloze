package com.cloze.contract;

import org.junit.jupiter.api.Test;
import org.springframework.ai.document.Document;

import java.util.List;

import static com.cloze.contract.ContractTextExtractor.PAGE_NUMBER;
import static com.cloze.contract.ContractTextExtractor.SECTION_TITLE;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ContractTextExtractorTest {

    private final ContractTextExtractor extractor = new ContractTextExtractor();

    @Test
    void pdfGivesOneDocumentPerPageWithPageNumberAndOutlineSection() {
        byte[] pdf = ContractFiles.pdf(
                new ContractFiles.Page("Article 1 - Objet", List.of("Le present contrat a pour objet la vente.")),
                new ContractFiles.Page(null, List.of("Suite de l'objet du contrat.")),
                new ContractFiles.Page("Article 2 - Prix", List.of("Le prix est de 1000 euros.")));

        List<Document> pages = extractor.extract(pdf, ContractFileType.PDF);

        assertThat(pages).extracting(d -> d.getMetadata().get(PAGE_NUMBER)).containsExactly(1, 2, 3);
        assertThat(pages).extracting(d -> d.getMetadata().get(SECTION_TITLE))
                .containsExactly("Article 1 - Objet", "Article 1 - Objet", "Article 2 - Prix");
        assertThat(pages.get(2).getText()).contains("Le prix est de 1000 euros.");
    }

    @Test
    void pdfWithoutOutlineHasNoSectionTitle() {
        byte[] pdf = ContractFiles.pdf(new ContractFiles.Page(null, List.of("Texte sans signets.")));

        assertThat(extractor.extract(pdf, ContractFileType.PDF))
                .singleElement().satisfies(d -> assertThat(d.getMetadata()).containsEntry(PAGE_NUMBER, 1).doesNotContainKey(SECTION_TITLE));
    }

    @Test
    void docxGivesOneDocumentPerHeadingSectionWithoutPageNumber() {
        byte[] docx = ContractFiles.docx("Article 1 - Objet", "La vente porte sur le bien.", "Article 2 - Prix", "Le prix est fixe.");

        List<Document> sections = extractor.extract(docx, ContractFileType.DOCX);

        assertThat(sections).extracting(d -> d.getMetadata().get(SECTION_TITLE)).containsExactly("Article 1 - Objet", "Article 2 - Prix");
        assertThat(sections).extracting(Document::getText).containsExactly("La vente porte sur le bien.", "Le prix est fixe.");
        assertThat(sections).allSatisfy(d -> assertThat(d.getMetadata()).doesNotContainKey(PAGE_NUMBER));
    }

    @Test
    void corruptedFilesFailWithReadableMessage() {
        assertThatThrownBy(() -> extractor.extract("%PDF-1.7 not really a pdf".getBytes(), ContractFileType.PDF))
                .isInstanceOf(IngestionException.class).hasMessageContaining("Le PDF est illisible");
        assertThatThrownBy(() -> extractor.extract(new byte[] {'P', 'K', 3, 4, 0, 0}, ContractFileType.DOCX))
                .isInstanceOf(IngestionException.class).hasMessageContaining("Le DOCX est illisible");
    }

    @Test
    void fileTypeNeedsMatchingExtensionAndSignature() {
        byte[] pdf = "%PDF-1.7".getBytes();
        byte[] zip = {'P', 'K', 3, 4};

        assertThat(ContractFileType.detect("Contrat.PDF", pdf)).contains(ContractFileType.PDF);
        assertThat(ContractFileType.detect("contrat.docx", zip)).contains(ContractFileType.DOCX);
        assertThat(ContractFileType.detect("contrat.pdf", zip)).isEmpty();
        assertThat(ContractFileType.detect("contrat.exe", pdf)).isEmpty();
        assertThat(ContractFileType.detect("contrat.pdf", new byte[] {'%'})).isEmpty();
    }
}
