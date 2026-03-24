import { ParsedDocumentSection } from "@/lib/documents/parsers/types";
import { chunkText } from "@/lib/documents/chunker";
import { parseDocumentBuffer } from "@/lib/documents/parsers";
import { daysUntil, parseFlexibleDate, toIsoDate } from "@/lib/utils/dates";
import { normalizeWhitespace } from "@/lib/utils/text";

function extractCandidateDates(text: string) {
  const candidates = Array.from(
    text.matchAll(
      /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4})\b/gi
    )
  )
    .map((match) => match[1])
    .filter((value): value is string => Boolean(value));

  const dates = candidates
    .map((raw) => {
      const parsed = parseFlexibleDate(raw);
      return parsed ? { raw, isoDate: toIsoDate(parsed) } : null;
    })
    .filter((value): value is { raw: string; isoDate: string } => Boolean(value));

  return Array.from(new Map(dates.map((item) => [item.isoDate, item])).values());
}

function extractSectionsFacts(sections: ParsedDocumentSection[]) {
  const expiryCandidates = sections
    .filter((section) => /expir|renew|termination|valid until/i.test(section.content))
    .flatMap((section) =>
      extractCandidateDates(section.content).map((item) => ({
        ...item,
        section
      }))
    );

  const overdueRows = sections
    .map((section) => {
      const dates = extractCandidateDates(section.content)
        .map((item) => {
          const parsed = parseFlexibleDate(item.raw);
          return parsed
            ? {
                isoDate: item.isoDate,
                daysUntil: daysUntil(parsed)
              }
            : null;
        })
        .filter((value): value is { isoDate: string; daysUntil: number } => Boolean(value));

      const overdue = dates.find((item) => item.daysUntil < 0);
      return overdue
        ? {
            content: section.content,
            isoDate: overdue.isoDate,
            daysPastDue: Math.abs(overdue.daysUntil),
            sheetName: section.sheetName,
            rowStart: section.rowStart
          }
        : null;
    })
    .filter((value): value is NonNullable<typeof value> => Boolean(value));

  const pricingRows = sections
    .filter((section) => /eur|usd|price|pricing|quote/i.test(section.content))
    .slice(0, 20)
    .map((section) => ({
      content: section.content,
      sheetName: section.sheetName,
      rowStart: section.rowStart
    }));

  return {
    expiryCandidates: expiryCandidates.map((item) => ({
      raw: item.raw,
      isoDate: item.isoDate,
      pageStart: item.section.pageStart,
      sheetName: item.section.sheetName,
      rowStart: item.section.rowStart
    })),
    overdueRows,
    pricingRows
  };
}

export async function analyzeDocumentBuffer(input: {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}) {
  const parsed = await parseDocumentBuffer(input);
  const normalizedText = normalizeWhitespace(parsed.text);
  const sectionsFacts = extractSectionsFacts(parsed.sections);
  const chunks = chunkText(parsed.sections, 1100, 160);

  return {
    text: normalizedText,
    metadata: parsed.metadata,
    sections: parsed.sections,
    chunks,
    extractedFacts: {
      ...parsed.extractedFacts,
      ...sectionsFacts,
      candidateDates: extractCandidateDates(normalizedText)
    }
  };
}
