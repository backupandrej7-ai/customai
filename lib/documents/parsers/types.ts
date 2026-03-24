export interface ParsedDocumentSection {
  content: string;
  pageStart?: number;
  pageEnd?: number;
  sheetName?: string;
  rowStart?: number;
  rowEnd?: number;
  metadata?: Record<string, unknown>;
}

export interface ParsedDocumentResult {
  text: string;
  metadata: Record<string, unknown>;
  sections: ParsedDocumentSection[];
  extractedFacts: Record<string, unknown>;
}
