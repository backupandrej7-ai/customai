import Papa from "papaparse";
import { asRecord } from "@/lib/utils/json";
import type { ExtractedCsvRow } from "@/lib/extractions/repository";

const fixedColumns = [
  "Extraction Date",
  "Email Account",
  "Email Subject",
  "Sender",
  "File Name",
  "Matched Rule"
] as const;

export function buildExtractedRowsCsv(rows: ExtractedCsvRow[]) {
  const dynamicColumns = Array.from(
    new Set(
      rows.flatMap((row) => Object.keys(asRecord(row.fields)))
    )
  );

  const records = rows.map((row) => {
    const dynamicValues = asRecord(row.fields);

    return {
      "Extraction Date": row.extractedAt.toISOString(),
      "Email Account": row.emailProfile.emailAddress,
      "Email Subject": row.emailSubject ?? row.emailMessage.subject ?? "",
      Sender: row.senderAddress,
      "File Name": row.sourceFilename,
      "Matched Rule": row.rule.name,
      ...dynamicColumns.reduce<Record<string, unknown>>((accumulator, column) => {
        accumulator[column] = dynamicValues[column] ?? "";
        return accumulator;
      }, {})
    };
  });

  return Papa.unparse(records, {
    columns: [...fixedColumns, ...dynamicColumns]
  });
}
