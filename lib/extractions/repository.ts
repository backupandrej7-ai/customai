import { ExtractedDatasetMode } from "@prisma/client";
import { prisma } from "@/lib/db";
import { toNullablePrismaJson, toPrismaJson } from "@/lib/db/json";

export interface PersistedExtractedRowInput {
  rowIndex: number;
  dedupeKey: string;
  emailAttachmentId?: string;
  documentId?: string;
  sourceFilename: string;
  emailSubject?: string;
  senderAddress: string;
  fields: Record<string, unknown>;
  evidence?: Record<string, unknown>;
  confidence?: number;
}

export async function syncExtractedRowsForRule(input: {
  workspaceId: string;
  ruleId: string;
  processingRunId: string;
  emailProfileId: string;
  emailMessageId: string;
  datasetKey: string;
  title: string;
  mode: ExtractedDatasetMode;
  columns: Array<{
    key: string;
    label: string;
    outputType: string;
  }>;
  rows: PersistedExtractedRowInput[];
}) {
  return prisma.$transaction(async (tx) => {
    const dataset = await tx.extractedDataset.upsert({
      where: {
        workspaceId_ruleId_datasetKey: {
          workspaceId: input.workspaceId,
          ruleId: input.ruleId,
          datasetKey: input.datasetKey
        }
      },
      update: {
        title: input.title,
        mode: input.mode,
        columns: toPrismaJson(input.columns)
      },
      create: {
        workspaceId: input.workspaceId,
        ruleId: input.ruleId,
        datasetKey: input.datasetKey,
        title: input.title,
        mode: input.mode,
        columns: toPrismaJson(input.columns)
      }
    });

    await tx.extractedDataRow.deleteMany({
      where: {
        workspaceId: input.workspaceId,
        ruleId: input.ruleId,
        emailMessageId: input.emailMessageId,
        datasetId: dataset.id,
        ...(input.rows.length > 0
          ? {
              dedupeKey: {
                notIn: input.rows.map((row) => row.dedupeKey)
              }
            }
          : {})
      }
    });

    for (const row of input.rows) {
      await tx.extractedDataRow.upsert({
        where: {
          dedupeKey: row.dedupeKey
        },
        update: {
          datasetId: dataset.id,
          processingRunId: input.processingRunId,
          emailProfileId: input.emailProfileId,
          emailMessageId: input.emailMessageId,
          emailAttachmentId: row.emailAttachmentId,
          documentId: row.documentId,
          rowIndex: row.rowIndex,
          sourceFilename: row.sourceFilename,
          emailSubject: row.emailSubject,
          senderAddress: row.senderAddress,
          fields: toPrismaJson(row.fields),
          evidence: toNullablePrismaJson(row.evidence),
          confidence: row.confidence,
          extractedAt: new Date()
        },
        create: {
          datasetId: dataset.id,
          workspaceId: input.workspaceId,
          ruleId: input.ruleId,
          processingRunId: input.processingRunId,
          emailProfileId: input.emailProfileId,
          emailMessageId: input.emailMessageId,
          emailAttachmentId: row.emailAttachmentId,
          documentId: row.documentId,
          dedupeKey: row.dedupeKey,
          rowIndex: row.rowIndex,
          sourceFilename: row.sourceFilename,
          emailSubject: row.emailSubject,
          senderAddress: row.senderAddress,
          fields: toPrismaJson(row.fields),
          evidence: toNullablePrismaJson(row.evidence),
          confidence: row.confidence
        }
      });
    }

    return tx.extractedDataset.findUniqueOrThrow({
      where: {
        id: dataset.id
      },
      include: {
        rule: true,
        rows: {
          include: {
            emailProfile: true,
            emailMessage: true
          },
          orderBy: [
            {
              extractedAt: "desc"
            },
            {
              rowIndex: "asc"
            }
          ]
        }
      }
    });
  });
}

export async function listExtractedDatasetsWithRows(input: {
  workspaceId: string;
  ruleId?: string;
  emailProfileId?: string;
  limitDatasets?: number;
  rowsPerDataset?: number;
}) {
  return prisma.extractedDataset.findMany({
    where: {
      workspaceId: input.workspaceId,
      ...(input.ruleId ? { ruleId: input.ruleId } : {}),
      ...(input.emailProfileId
        ? {
            rows: {
              some: {
                emailProfileId: input.emailProfileId
              }
            }
          }
        : {})
    },
    include: {
      rule: true,
      rows: {
        where: input.emailProfileId ? { emailProfileId: input.emailProfileId } : undefined,
        include: {
          emailProfile: true,
          emailMessage: true
        },
        orderBy: [
          {
            extractedAt: "desc"
          },
          {
            rowIndex: "asc"
          }
        ],
        take: input.rowsPerDataset ?? 25
      },
      _count: {
        select: {
          rows: true
        }
      }
    },
    orderBy: {
      updatedAt: "desc"
    },
    take: input.limitDatasets ?? 8
  });
}

export async function listExtractedRowsForCsv(input: {
  workspaceId: string;
  ruleId?: string;
  emailProfileId?: string;
}) {
  return prisma.extractedDataRow.findMany({
    where: {
      workspaceId: input.workspaceId,
      ...(input.ruleId ? { ruleId: input.ruleId } : {}),
      ...(input.emailProfileId ? { emailProfileId: input.emailProfileId } : {})
    },
    include: {
      dataset: true,
      rule: true,
      emailProfile: true,
      emailMessage: true
    },
    orderBy: [
      {
        extractedAt: "desc"
      },
      {
        rowIndex: "asc"
      }
    ]
  });
}

export type ExtractedDatasetWithRows = Awaited<ReturnType<typeof listExtractedDatasetsWithRows>>[number];
export type ExtractedCsvRow = Awaited<ReturnType<typeof listExtractedRowsForCsv>>[number];
