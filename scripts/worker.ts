import { Worker } from "bullmq";
import IORedis from "ioredis";
import { env } from "@/lib/env";
import { logger } from "@/lib/audit/audit-logger";
import {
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

new Worker(
  "supreme-ai-document-ingestion",
  async (job) => {
    logger.info(
      { jobId: job.id, queue: "supreme-ai-document-ingestion", data: job.data },
      "Document ingestion job received, but no producer is wired yet."
    );
    return {
      status: "ignored"
    };
  },
  { connection: connection as any }
);
