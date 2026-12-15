package com.cloze.contract;

import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDDocumentOutline;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem;
import org.apache.poi.xwpf.usermodel.IBodyElement;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFParagraph;
import org.apache.poi.xwpf.usermodel.XWPFStyle;
import org.apache.poi.xwpf.usermodel.XWPFTable;
import org.springframework.ai.document.Document;
import org.springframework.ai.reader.ExtractedTextFormatter;
import org.springframework.ai.reader.pdf.PagePdfDocumentReader;
import org.springframework.ai.reader.pdf.config.PdfDocumentReaderConfig;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.stereotype.Component;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;

/**
 * Turns a contract file into Spring AI documents, one per PDF page or per DOCX section,
 * carrying {@link #PAGE_NUMBER} (PDF only) and {@link #SECTION_TITLE} (when known) metadata.
 */
@Component
class ContractTextExtractor {

    static final String PAGE_NUMBER = PagePdfDocumentReader.METADATA_START_PAGE_NUMBER;
    static final String SECTION_TITLE = "section_title";
    private static final int MAX_SECTION_TITLE = 500;

    List<Document> extract(byte[] bytes, ContractFileType type) {
        return switch (type) {
            case PDF -> pdf(bytes);
            case DOCX -> docx(bytes);
        };
    }

    private static List<Document> pdf(byte[] bytes) {
        try (OutlinedPdfReader reader = new OutlinedPdfReader(bytes)) {
            return reader.get();
        } catch (IOException | RuntimeException e) {
            throw new IngestionException("Le PDF est illisible : le fichier est endommagé ou protégé par un mot de passe.", e);
        }
    }

    private static List<Document> docx(byte[] bytes) {
        try (XWPFDocument docx = new XWPFDocument(new ByteArrayInputStream(bytes))) {
            List<Document> sections = new ArrayList<>();
            String title = null;
            StringBuilder body = new StringBuilder();
            for (IBodyElement element : docx.getBodyElements()) {
                if (element instanceof XWPFParagraph p && isHeading(docx, p) && !p.getText().isBlank()) {
                    addSection(sections, title, body);
                    title = p.getText().strip();
                    body.setLength(0);
                    continue;
                }
                String text = switch (element) {
                    case XWPFParagraph p -> p.getText();
                    case XWPFTable t -> t.getText();
                    default -> "";
                };
                if (!text.isBlank()) {
                    body.append(text.strip()).append("\n\n");
                }
            }
            addSection(sections, title, body);
            return sections;
        } catch (IOException | RuntimeException e) {
            throw new IngestionException("Le DOCX est illisible : le fichier est endommagé ou n’est pas un document Word.", e);
        }
    }

    // built-in Word heading styles keep their English names ("heading 1", "Title") whatever the UI language
    private static boolean isHeading(XWPFDocument docx, XWPFParagraph p) {
        XWPFStyle style = p.getStyleID() == null || docx.getStyles() == null ? null : docx.getStyles().getStyle(p.getStyleID());
        String name = style == null || style.getName() == null ? "" : style.getName().toLowerCase(Locale.ROOT);
        return name.startsWith("heading") || name.equals("title");
    }

    private static void addSection(List<Document> sections, String title, CharSequence body) {
        if (!body.isEmpty()) {
            sections.add(new Document(body.toString().strip(), withSection(new HashMap<>(), title)));
        }
    }

    private static Map<String, Object> withSection(Map<String, Object> metadata, String title) {
        if (title != null) {
            metadata.put(SECTION_TITLE, title.length() > MAX_SECTION_TITLE ? title.substring(0, MAX_SECTION_TITLE) : title);
        }
        return metadata;
    }

    /** One document per page, labelled with the PDF outline (bookmark) section the page falls in. */
    private static final class OutlinedPdfReader extends PagePdfDocumentReader implements AutoCloseable {

        // first page (1-based) of each outline entry -> its title
        private final TreeMap<Integer, String> sectionStarts = new TreeMap<>();

        OutlinedPdfReader(byte[] bytes) throws IOException {
            super(new ByteArrayResource(bytes), PdfDocumentReaderConfig.builder()
                    .withPageExtractedTextFormatter(ExtractedTextFormatter.builder().withLeftAlignment(true).build())
                    .build());
            PDDocumentOutline outline = document.getDocumentCatalog().getDocumentOutline();
            if (outline != null) {
                collect(outline.children());
            }
        }

        private void collect(Iterable<PDOutlineItem> items) throws IOException {
            for (PDOutlineItem item : items) {
                PDPage page = item.findDestinationPage(document);
                if (page != null && item.getTitle() != null) {
                    sectionStarts.put(document.getPages().indexOf(page) + 1, item.getTitle().strip());
                }
                collect(item.children());
            }
        }

        // shortcut: a page gets the last section starting on it, so text above that heading on the same page
        // is labelled with the new section; split pages at heading positions if retrieval needs that precision
        @Override
        protected Document toDocument(String text, int startPage, int endPage) {
            Document page = super.toDocument(text, startPage, endPage);
            Map.Entry<Integer, String> section = sectionStarts.floorEntry(startPage);
            withSection(page.getMetadata(), section == null ? null : section.getValue());
            return page;
        }

        @Override
        public void close() throws IOException {
            document.close();
        }
    }
}
