export const runtime = "nodejs";

import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { simulateProcessingSchema } from "@/lib/api/contracts";
import {
  jsonError,
  jsonOk,
  parseJsonBody,
  requireSession
} from "@/lib/api/route-helpers";
import { simulateProcessingRun } from "@/lib/processing/processing-service";

export async function POST(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const input = await parseJsonBody(request, simulateProcessingSchema);
    await requireWorkspaceAccess(session, input.workspaceId, { minimumRole: "ADMIN" });
    const result = await simulateProcessingRun(input);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
