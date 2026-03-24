import pdfParse from "pdf-parse";
import { ParsedDocumentResult } from "@/lib/documents/parsers/types";
import { normalizeWhitespace } from "@/lib/utils/text";

export async function parsePdf(buffer: Buffer): Promise<ParsedDocumentResult> {
  const parsed = await pdfParse(buffer);
  const text = normalizeWhitespace(parsed.text ?? "");

  return {
    text,
    metadata: {
      pageCount: parsed.numpages,
      info: parsed.info ?? {}
    },
    sections: [
      {
        content: text,
        pageStart: 1,
        pageEnd: parsed.numpages
      }
    ],
    extractedFacts: {}
  };
}
