import { Queue } from "bullmq";
import IORedis from "ioredis";
import { env } from "@/lib/env";

let connection: IORedis | null = null;
let emailSyncQueue: Queue | null = null;
let emailProcessingQueue: Queue | null = null;
let documentIngestionQueue: Queue | null = null;
let redisProbe:
  | {
      ok: boolean;
      checkedAt: number;
    }
  | undefined;

export interface EmailSyncJobData {
  profileId: string;
  workspaceId: string;
  triggeredBy: "SYSTEM" | "USER" | "SCHEDULE";
}

export interface EmailProcessingJobData {
  emailMessageId: string;
  emailProfileId: string;
  workspaceId: string;
  mode: "SIMULATION" | "LIVE" | "SANDBOX";
  triggeredBy: "SYSTEM" | "USER" | "SCHEDULE";
  dryRun?: boolean;
}

export interface DocumentIngestionJobData {
  documentId: string;
  workspaceId: string;
}

const defaultJobOptions = {
  removeOnComplete: 100,
  removeOnFail: 500,
  attempts: 3,
  backoff: {
    type: "exponential" as const,
    delay: 3000
  }
};

function getConnection() {
  if (!connection) {
    connection = new IORedis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true
    });
  }

  return connection;
}

export async function isRedisAvailable() {
  const now = Date.now();
  if (redisProbe && now - redisProbe.checkedAt < 15000) {
    return redisProbe.ok;
  }

  const probe = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: false,
    lazyConnect: true
  });

  try {
    await probe.connect();
    await probe.ping();
    redisProbe = {
      ok: true,
      checkedAt: now
    };
    return true;
  } catch {
    redisProbe = {
      ok: false,
      checkedAt: now
    };
    return false;
  } finally {
    probe.disconnect();
  }
}

export function getEmailSyncQueue() {
  if (!emailSyncQueue) {
    emailSyncQueue = new Queue("supreme-ai-email-sync", {
      connection: getConnection() as any
    });
  }

  return emailSyncQueue;
}

export function getEmailProcessingQueue() {
  if (!emailProcessingQueue) {
    emailProcessingQueue = new Queue("supreme-ai-email-processing", {
      connection: getConnection() as any
    });
  }

  return emailProcessingQueue;
}

export function getDocumentIngestionQueue() {
  if (!documentIngestionQueue) {
    documentIngestionQueue = new Queue("supreme-ai-document-ingestion", {
      connection: getConnection() as any
    });
  }

  return documentIngestionQueue;
}

export async function enqueueEmailSyncJob(data: EmailSyncJobData) {
  return getEmailSyncQueue().add("sync-email-profile", data, {
    ...defaultJobOptions
  });
}

export async function enqueueEmailProcessingJob(data: EmailProcessingJobData) {
  return getEmailProcessingQueue().add("process-email-message", data, {
    ...defaultJobOptions
  });
}

export async function enqueueDocumentIngestionJob(data: DocumentIngestionJobData) {
  return getDocumentIngestionQueue().add("ingest-document", data, {
    ...defaultJobOptions
  });
}
