-- CreateEnum
CREATE TYPE "ExtractedDatasetMode" AS ENUM ('SINGLE_RECORD', 'MULTI_ROW', 'INFERRED');

-- CreateTable
CREATE TABLE "ExtractedDataset" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "datasetKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "mode" "ExtractedDatasetMode" NOT NULL DEFAULT 'INFERRED',
    "columns" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtractedDataset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtractedDataRow" (
    "id" TEXT NOT NULL,
    "datasetId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "processingRunId" TEXT NOT NULL,
    "emailProfileId" TEXT NOT NULL,
    "emailMessageId" TEXT NOT NULL,
    "emailAttachmentId" TEXT,
    "documentId" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "rowIndex" INTEGER NOT NULL DEFAULT 0,
    "extractedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceFilename" TEXT NOT NULL,
    "emailSubject" TEXT,
    "senderAddress" TEXT NOT NULL,
    "fields" JSONB NOT NULL,
    "evidence" JSONB,
    "confidence" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtractedDataRow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExtractedDataset_workspaceId_createdAt_idx" ON "ExtractedDataset"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractedDataset_workspaceId_ruleId_datasetKey_key" ON "ExtractedDataset"("workspaceId", "ruleId", "datasetKey");

-- CreateIndex
CREATE UNIQUE INDEX "ExtractedDataRow_dedupeKey_key" ON "ExtractedDataRow"("dedupeKey");

-- CreateIndex
CREATE INDEX "ExtractedDataRow_workspaceId_ruleId_extractedAt_idx" ON "ExtractedDataRow"("workspaceId", "ruleId", "extractedAt");

-- CreateIndex
CREATE INDEX "ExtractedDataRow_workspaceId_emailProfileId_extractedAt_idx" ON "ExtractedDataRow"("workspaceId", "emailProfileId", "extractedAt");

-- CreateIndex
CREATE INDEX "ExtractedDataRow_workspaceId_emailMessageId_idx" ON "ExtractedDataRow"("workspaceId", "emailMessageId");

-- AddForeignKey
ALTER TABLE "ExtractedDataset" ADD CONSTRAINT "ExtractedDataset_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedDataset" ADD CONSTRAINT "ExtractedDataset_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "Rule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedDataRow" ADD CONSTRAINT "ExtractedDataRow_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "ExtractedDataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedDataRow" ADD CONSTRAINT "ExtractedDataRow_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedDataRow" ADD CONSTRAINT "ExtractedDataRow_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "Rule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedDataRow" ADD CONSTRAINT "ExtractedDataRow_processingRunId_fkey" FOREIGN KEY ("processingRunId") REFERENCES "ProcessingRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedDataRow" ADD CONSTRAINT "ExtractedDataRow_emailProfileId_fkey" FOREIGN KEY ("emailProfileId") REFERENCES "EmailProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedDataRow" ADD CONSTRAINT "ExtractedDataRow_emailMessageId_fkey" FOREIGN KEY ("emailMessageId") REFERENCES "EmailMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedDataRow" ADD CONSTRAINT "ExtractedDataRow_emailAttachmentId_fkey" FOREIGN KEY ("emailAttachmentId") REFERENCES "EmailAttachment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtractedDataRow" ADD CONSTRAINT "ExtractedDataRow_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
