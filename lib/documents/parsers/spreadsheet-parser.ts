import Papa from "papaparse";
import ExcelJS from "exceljs";
import { ParsedDocumentResult, ParsedDocumentSection } from "@/lib/documents/parsers/types";
import { normalizeWhitespace } from "@/lib/utils/text";

function stringifyRow(row: unknown[]) {
  return row
    .map((value) => {
      if (value === null || value === undefined) {
        return "";
      }

      return String(value);
    })
    .join(" | ");
}

function parseWorksheetRows(worksheet: ExcelJS.Worksheet, sheetName: string): ParsedDocumentSection[] {
  const sections: ParsedDocumentSection[] = [];

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const values = Array.isArray(row.values) ? row.values.slice(1) : [];
    const content = normalizeWhitespace(stringifyRow(values));
    if (!content) {
      return;
    }

    sections.push({
      content,
      sheetName,
      rowStart: rowNumber,
      rowEnd: rowNumber
    });
  });

  return sections;
}

export async function parseXlsx(buffer: Buffer): Promise<ParsedDocumentResult> {
  const workbook = new ExcelJS.Workbook();
  const workbookInput = buffer as unknown as Parameters<typeof workbook.xlsx.load>[0];
  await workbook.xlsx.load(workbookInput);

  const sheetNames = workbook.worksheets.map((worksheet) => worksheet.name);
  const sections = workbook.worksheets.flatMap((worksheet) =>
    parseWorksheetRows(worksheet, worksheet.name)
  );
  const text = sections.map((section) => section.content).join("\n");

  return {
    text,
    metadata: {
      sheetNames
    },
    sections,
    extractedFacts: {}
  };
}

export async function parseCsv(buffer: Buffer): Promise<ParsedDocumentResult> {
  const content = buffer.toString("utf8");
  const parsed = Papa.parse<string[]>(content, {
    skipEmptyLines: true
  });

  const sections = parsed.data.map((row, index) => ({
    content: normalizeWhitespace(stringifyRow(row)),
    rowStart: index + 1,
    rowEnd: index + 1
  }));

  return {
    text: sections.map((section) => section.content).join("\n"),
    metadata: {
      rowCount: sections.length
    },
    sections,
    extractedFacts: {}
  };
}
