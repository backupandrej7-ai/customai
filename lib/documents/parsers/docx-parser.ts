import mammoth from "mammoth";
import { ParsedDocumentResult } from "@/lib/documents/parsers/types";
import { normalizeWhitespace } from "@/lib/utils/text";

export async function parseDocx(buffer: Buffer): Promise<ParsedDocumentResult> {
  const result = await mammoth.extractRawText({ buffer });
  const text = normalizeWhitespace(result.value);

  return {
    text,
    metadata: {
      messages: result.messages
    },
    sections: [
      {
        content: text
      }
    ],
    extractedFacts: {}
  };
}
