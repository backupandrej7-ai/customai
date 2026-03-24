import { normalizeWhitespace } from "@/lib/utils/text";

export interface ChunkInput {
  content: string;
  metadata?: Record<string, unknown>;
  pageStart?: number;
  pageEnd?: number;
  sheetName?: string;
  rowStart?: number;
  rowEnd?: number;
}

export interface ChunkResult extends ChunkInput {
  chunkIndex: number;
  tokenCount: number;
}

export function chunkText(inputs: ChunkInput[], chunkSize = 1200, overlap = 180): ChunkResult[] {
  const chunks: ChunkResult[] = [];

  for (const input of inputs) {
    const content = normalizeWhitespace(input.content);
    if (!content) {
      continue;
    }

    let start = 0;
    while (start < content.length) {
      const end = Math.min(content.length, start + chunkSize);
      const slice = content.slice(start, end);
      chunks.push({
        ...input,
        content: slice,
        chunkIndex: chunks.length,
        tokenCount: Math.ceil(slice.length / 4)
      });

      if (end === content.length) {
        break;
      }

      start = Math.max(0, end - overlap);
    }
  }

  return chunks;
}
