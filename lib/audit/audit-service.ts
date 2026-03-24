import { z } from "zod";
import { prisma } from "@/lib/db";
import { auditQuerySchema } from "@/lib/api/contracts";

type AuditQueryInput = z.infer<typeof auditQuerySchema>;

export async function listAuditEvents(input: AuditQueryInput) {
  const items = await prisma.auditEvent.findMany({
    where: {
      workspaceId: input.workspaceId,
      ...(input.entityType ? { entityType: input.entityType } : {}),
      ...(input.entityId ? { entityId: input.entityId } : {})
    },
    orderBy: {
      createdAt: "desc"
    },
    take: input.limit
  });

  return { items };
}
