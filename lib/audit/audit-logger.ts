import pino from "pino";
import { prisma } from "@/lib/db";
import { toNullablePrismaJson } from "@/lib/db/json";

export const logger = pino({
  name: "supreme-ai",
  level: process.env.NODE_ENV === "production" ? "info" : "debug"
});

export interface AuditWriteInput {
  workspaceId: string;
  actorType: "USER" | "SYSTEM" | "AI";
  actorId?: string;
  entityType: string;
  entityId: string;
  eventType: string;
  message: string;
  payload?: Record<string, unknown>;
}

export async function writeAuditEvent(input: AuditWriteInput) {
  logger.info(
    {
      audit: true,
      ...input
    },
    input.message
  );

  return prisma.auditEvent.create({
    data: {
      workspaceId: input.workspaceId,
      actorType: input.actorType,
      actorId: input.actorId,
      entityType: input.entityType,
      entityId: input.entityId,
      eventType: input.eventType,
      message: input.message,
      payload: toNullablePrismaJson(input.payload)
    }
  });
}
