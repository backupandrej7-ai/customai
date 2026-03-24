import path from "path";
import { AppError } from "@/lib/errors";
import { parseDocx } from "@/lib/documents/parsers/docx-parser";
import { parsePdf } from "@/lib/documents/parsers/pdf-parser";
import { parseCsv, parseXlsx } from "@/lib/documents/parsers/spreadsheet-parser";
import { parsePlainText } from "@/lib/documents/parsers/text-parser";
import { ParsedDocumentResult } from "@/lib/documents/parsers/types";

export async function parseDocumentBuffer(input: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<ParsedDocumentResult> {
  const extension = path.extname(input.filename).toLowerCase();

  if (input.mimeType === "application/pdf" || extension === ".pdf") {
    return parsePdf(input.buffer);
  }

  if (
    input.mimeType ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    extension === ".docx"
  ) {
    return parseDocx(input.buffer);
  }

  if (
    input.mimeType ===
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    extension === ".xlsx"
  ) {
    return parseXlsx(input.buffer);
  }

  if (input.mimeType === "text/csv" || extension === ".csv") {
    return parseCsv(input.buffer);
  }

  if (input.mimeType === "text/plain" || extension === ".txt") {
    return parsePlainText(input.buffer);
  }

  throw new AppError("Unsupported parser type.", 400, {
    filename: input.filename,
    mimeType: input.mimeType
  });
}
