export const runtime = "nodejs";

import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { jsonError, jsonOk, parseJsonBody, requireSession } from "@/lib/api/route-helpers";
import { simulateProcessingRun } from "@/lib/processing/processing-service";

const reprocessSchema = z.object({
  workspaceId: z.string().min(1),
  emailMessageId: z.string().min(1),
  dryRun: z.boolean().default(true)
});

export async function POST(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const input = await parseJsonBody(request, reprocessSchema);
    await requireWorkspaceAccess(session, input.workspaceId, { minimumRole: "ADMIN" });
    const result = await simulateProcessingRun({
      workspaceId: input.workspaceId,
      emailMessageId: input.emailMessageId,
      dryRun: input.dryRun
    });
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
