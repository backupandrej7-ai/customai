import { Worker } from "bullmq";
import IORedis from "ioredis";
import { env } from "@/lib/env";
import { logger } from "@/lib/audit/audit-logger";
import { processDocumentIngestionJob } from "@/lib/documents/document-ingestion-service";
import { startBackgroundEmailSyncLoop } from "@/lib/email/background-sync-service";
import {
  DocumentIngestionJobData,
  EmailProcessingJobData,
  EmailSyncJobData
} from "@/lib/queue/supreme-ai-queue";
import { syncEmailProfile } from "@/lib/email/gmail-service";
import { processEmailMessageJob } from "@/lib/processing/email-processing-job";

const connection = new IORedis(env.REDIS_URL, {
  maxRetriesPerRequest: null
});

new Worker<EmailSyncJobData>(
  "supreme-ai-email-sync",
  async (job) => {
    logger.info({ jobId: job.id, queue: "supreme-ai-email-sync", data: job.data }, "Starting email sync job.");
    return syncEmailProfile(job.data.profileId, job.data.workspaceId);
  },
  { connection: connection as any }
);

new Worker<EmailProcessingJobData>(
  "supreme-ai-email-processing",
  async (job) => {
    logger.info(
      { jobId: job.id, queue: "supreme-ai-email-processing", data: job.data },
      "Starting email processing job."
    );
    try {
      return await processEmailMessageJob(job.data);
    } catch (error) {
      logger.error(
        { err: error, jobId: job.id, queue: "supreme-ai-email-processing", data: job.data },
        "Email processing job failed."
      );
      throw error;
    }
  },
  { connection: connection as any }
);

new Worker<DocumentIngestionJobData>(
  "supreme-ai-document-ingestion",
  async (job) => {
    logger.info(
      { jobId: job.id, queue: "supreme-ai-document-ingestion", data: job.data },
      "Starting document ingestion job."
    );
    try {
      return await processDocumentIngestionJob(job.data);
    } catch (error) {
      logger.error(
        { err: error, jobId: job.id, queue: "supreme-ai-document-ingestion", data: job.data },
        "Document ingestion job failed."
      );
      throw error;
    }
  },
  { connection: connection as any }
);

startBackgroundEmailSyncLoop();
