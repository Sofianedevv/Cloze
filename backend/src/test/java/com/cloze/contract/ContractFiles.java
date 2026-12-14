package com.cloze.contract;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.font.PDType1Font;
import org.apache.pdfbox.pdmodel.font.Standard14Fonts;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDDocumentOutline;
import org.apache.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineItem;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.apache.poi.xwpf.usermodel.XWPFStyle;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.CTStyle;
import org.openxmlformats.schemas.wordprocessingml.x2006.main.STStyleType;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/** Real PDF and DOCX files built in memory, so tests go through the real parsers. */
final class ContractFiles {

    record Page(String outlineTitle, List<String> lines) {
    }

    private ContractFiles() {
    }

    /** One page per entry; a non-null outlineTitle adds a bookmark pointing to that page. */
    static byte[] pdf(Page... pages) {
        try (PDDocument doc = new PDDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            PDDocumentOutline outline = new PDDocumentOutline();
            for (Page content : pages) {
                PDPage page = new PDPage();
                doc.addPage(page);
                try (PDPageContentStream text = new PDPageContentStream(doc, page)) {
                    text.beginText();
                    text.setFont(new PDType1Font(Standard14Fonts.FontName.HELVETICA), 11);
                    text.newLineAtOffset(50, 740);
                    for (String line : content.lines()) {
                        text.showText(line);
                        text.newLineAtOffset(0, -14);
                    }
                    text.endText();
                }
                if (content.outlineTitle() != null) {
                    PDOutlineItem item = new PDOutlineItem();
                    item.setTitle(content.outlineTitle());
                    item.setDestination(page);
                    outline.addLast(item);
                }
            }
            doc.getDocumentCatalog().setDocumentOutline(outline);
            doc.save(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** Alternates headings (style "heading 1") and body paragraphs: heading, paragraph, heading, paragraph... */
    static byte[] docx(String... headingThenBody) {
        try (XWPFDocument doc = new XWPFDocument(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            CTStyle heading = CTStyle.Factory.newInstance();
            heading.setStyleId("Heading1");
            heading.setType(STStyleType.PARAGRAPH);
            heading.addNewName().setVal("heading 1");
            doc.createStyles().addStyle(new XWPFStyle(heading));
            for (int i = 0; i < headingThenBody.length; i++) {
                var paragraph = doc.createParagraph();
                if (i % 2 == 0) {
                    paragraph.setStyle("Heading1");
                }
                paragraph.createRun().setText(headingThenBody[i]);
            }
            doc.write(out);
            return out.toByteArray();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    /** n distinct numbered sentences, ~12 tokens each. */
    static String sentences(String prefix, int n) {
        return IntStream.rangeClosed(1, n)
                .mapToObj(i -> prefix + " clause " + i + " sets the obligations of the parties for this item.")
                .collect(Collectors.joining(" "));
    }
}
