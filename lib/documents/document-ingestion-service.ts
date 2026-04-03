import { prisma } from "@/lib/db";
import { toNullablePrismaJson } from "@/lib/db/json";
import { analyzeDocumentBuffer } from "@/lib/documents/document-intelligence-service";
import { getDocumentById, updateDocumentAnalysis } from "@/lib/documents/document-repository";
import { AppError } from "@/lib/errors";
import { readWorkspaceFile } from "@/lib/storage/local-storage";

function asRecord(value: unknown) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }

  return {};
}

export async function processDocumentIngestionJob(input: {
  documentId: string;
  workspaceId: string;
}) {
  const document = await getDocumentById(input.documentId);

  if (document.workspaceId !== input.workspaceId) {
    throw new AppError("Document not found for this workspace.", 404);
  }

  await prisma.document.update({
    where: {
      id: document.id
    },
    data: {
      processingStatus: "PROCESSING"
    }
  });

  try {
    const buffer = await readWorkspaceFile(document.storageKey);
    const analysis = await analyzeDocumentBuffer({
      filename: document.filename,
      mimeType: document.mimeType,
      buffer
    });

    await updateDocumentAnalysis(document.id, {
      parsedText: analysis.text,
      metadata: {
        ...asRecord(document.metadata),
        ...analysis.metadata,
        storagePath: document.storageKey
      },
      extractedFacts: analysis.extractedFacts,
      processingStatus: "READY",
      chunks: analysis.chunks
    });

    return {
      status: "READY" as const,
      documentId: document.id,
      workspaceId: document.workspaceId,
      chunkCount: analysis.chunks.length
    };
  } catch (error) {
    await prisma.document.update({
      where: {
        id: document.id
      },
      data: {
        processingStatus: "FAILED",
        metadata: toNullablePrismaJson({
          ...asRecord(document.metadata),
          storagePath: document.storageKey,
          processingError:
            error instanceof Error ? error.message : "Unknown document ingestion failure."
        })
      }
    });

    throw error;
  }
}
