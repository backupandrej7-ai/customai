import { prisma } from "@/lib/db";
import { toNullablePrismaJson } from "@/lib/db/json";
import { AppError } from "@/lib/errors";
import { tokenizeSearchTerms } from "@/lib/utils/text";

export async function createDocumentRecord(input: {
  workspaceId: string;
  uploadedById: string;
  title: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  checksum?: string;
  metadata?: Record<string, unknown>;
}) {
  return prisma.document.create({
    data: {
      workspaceId: input.workspaceId,
      uploadedById: input.uploadedById,
      sourceType: "UPLOAD",
      title: input.title,
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      storageKey: input.storageKey,
      checksum: input.checksum,
      metadata: toNullablePrismaJson(input.metadata),
      processingStatus: "PENDING"
    }
  });
}

export async function updateDocumentAnalysis(
  documentId: string,
  input: {
    parsedText: string;
    metadata?: Record<string, unknown>;
    extractedFacts?: Record<string, unknown>;
    processingStatus: "READY" | "FAILED";
    chunks: Array<{
      chunkIndex: number;
      content: string;
      tokenCount?: number;
      pageStart?: number;
      pageEnd?: number;
      sheetName?: string;
      rowStart?: number;
      rowEnd?: number;
      metadata?: Record<string, unknown>;
    }>;
  }
) {
  return prisma.$transaction(async (tx) => {
    const document = await tx.document.update({
      where: { id: documentId },
      data: {
        parsedText: input.parsedText,
        metadata: toNullablePrismaJson(input.metadata),
        extractedFacts: toNullablePrismaJson(input.extractedFacts),
        processingStatus: input.processingStatus
      }
    });

    await tx.documentChunk.deleteMany({
      where: { documentId }
    });

    if (input.chunks.length > 0) {
      await tx.documentChunk.createMany({
        data: input.chunks.map((chunk) => ({
          workspaceId: document.workspaceId,
          documentId,
          chunkIndex: chunk.chunkIndex,
          content: chunk.content,
          tokenCount: chunk.tokenCount,
          pageStart: chunk.pageStart,
          pageEnd: chunk.pageEnd,
          sheetName: chunk.sheetName,
          rowStart: chunk.rowStart,
          rowEnd: chunk.rowEnd,
          metadata: toNullablePrismaJson(chunk.metadata)
        }))
      });
    }

    return document;
  });
}

export async function listWorkspaceDocuments(workspaceId: string) {
  return prisma.document.findMany({
    where: { workspaceId },
    include: {
      _count: {
        select: {
          chunks: true
        }
      }
    },
    orderBy: { createdAt: "desc" }
  });
}

export async function getSearchableKnowledge(
  workspaceId: string,
  limit = 50
) {
  const chunks = await prisma.documentChunk.findMany({
    where: {
      workspaceId,
      document: {
        is: {
          processingStatus: "READY"
        }
      }
    },
    include: {
      document: true
    },
    take: limit
  });

  return chunks.map((chunk) => ({
    documentId: chunk.documentId,
    title: chunk.document.title,
    content: chunk.content,
    mimeType: chunk.document.mimeType,
    sourceType: chunk.document.sourceType,
    pageStart: chunk.pageStart ?? undefined,
    sheetName: chunk.sheetName ?? undefined,
    rowStart: chunk.rowStart ?? undefined
  }));
}

export async function searchKnowledgeBase(input: {
  workspaceId: string;
  query: string;
  limit: number;
  mimeTypes?: string[];
  sourceTypes?: string[];
}) {
  const candidates = await getSearchableKnowledge(input.workspaceId);
  const terms = tokenizeSearchTerms(input.query);

  const scored = candidates
    .filter((item) =>
      input.mimeTypes && input.mimeTypes.length > 0
        ? input.mimeTypes.includes((item as { mimeType?: string }).mimeType ?? "")
        : true
    )
    .filter((item) =>
      input.sourceTypes && input.sourceTypes.length > 0
        ? input.sourceTypes.includes((item as { sourceType?: string }).sourceType ?? "")
        : true
    )
    .map((item) => {
      const haystack = `${item.title} ${item.content}`.toLowerCase();
      const score = terms.reduce((total, term) => total + (haystack.includes(term) ? 1 : 0), 0);

      return {
        ...item,
        score
      };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, input.limit)
    .map((item) => ({
      documentId: item.documentId,
      title: item.title,
      score: Math.min(0.99, item.score / Math.max(terms.length, 1)),
      excerpt: item.content,
      searchMode: "keyword+semantic-stub",
      citation: {
        page: item.pageStart,
        sheetName: item.sheetName,
        rowStart: item.rowStart
      }
    }));

  return {
    query: input.query,
    items: scored
  };
}

export async function getDocumentById(documentId: string) {
  const document = await prisma.document.findUnique({
    where: { id: documentId },
    include: {
      chunks: true
    }
  });

  if (!document) {
    throw new AppError("Document not found.", 404);
  }

  return document;
}
