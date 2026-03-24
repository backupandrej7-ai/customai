import { asRecord } from "@/lib/utils/json";
import type { ExtractedDatasetWithRows } from "@/lib/extractions/repository";

export interface ExtractedDatasetView {
  id: string;
  ruleId: string;
  ruleName: string;
  datasetKey: string;
  title: string;
  mode: string;
  rowCount: number;
  columns: Array<{
    key: string;
    label: string;
    outputType: string;
  }>;
  rows: Array<{
    id: string;
    extractedAt: string;
    profileEmail: string;
    emailSubject: string;
    senderAddress: string;
    sourceFilename: string;
    matchedRule: string;
    values: Record<string, unknown>;
  }>;
}

export function toExtractedDatasetView(dataset: ExtractedDatasetWithRows): ExtractedDatasetView {
  const columns = Array.isArray(dataset.columns)
    ? (dataset.columns as Array<Record<string, unknown>>)
        .map((column) => ({
          key: typeof column.key === "string" ? column.key : "",
          label: typeof column.label === "string" ? column.label : typeof column.key === "string" ? column.key : "",
          outputType: typeof column.outputType === "string" ? column.outputType : "string"
        }))
        .filter((column) => column.key.length > 0)
    : [];

  return {
    id: dataset.id,
    ruleId: dataset.ruleId,
    ruleName: dataset.rule.name,
    datasetKey: dataset.datasetKey,
    title: dataset.title,
    mode: dataset.mode,
    rowCount: dataset._count.rows,
    columns,
    rows: dataset.rows.map((row) => ({
      id: row.id,
      extractedAt: row.extractedAt.toISOString(),
      profileEmail: row.emailProfile.emailAddress,
      emailSubject: row.emailSubject ?? row.emailMessage.subject ?? "Untitled email",
      senderAddress: row.senderAddress,
      sourceFilename: row.sourceFilename,
      matchedRule: dataset.rule.name,
      values: asRecord(row.fields)
    }))
  };
}
