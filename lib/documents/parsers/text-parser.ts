import { ParsedDocumentResult } from "@/lib/documents/parsers/types";
import { normalizeWhitespace } from "@/lib/utils/text";

export async function parsePlainText(buffer: Buffer): Promise<ParsedDocumentResult> {
  const text = normalizeWhitespace(buffer.toString("utf8"));

  return {
    text,
    metadata: {
      lineCount: buffer.toString("utf8").split(/\r?\n/).length
    },
    sections: [
      {
        content: text
      }
    ],
    extractedFacts: {}
  };
}
