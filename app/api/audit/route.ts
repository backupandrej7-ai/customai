import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { auditQuerySchema } from "@/lib/api/contracts";
import { AppError } from "@/lib/errors";
import { jsonError, jsonOk, requireSession } from "@/lib/api/route-helpers";
import { listAuditEvents } from "@/lib/audit/audit-service";

export async function GET(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get("workspaceId");

    if (!workspaceId) {
      throw new AppError("workspaceId is required.", 400);
    }

    const query = auditQuerySchema.parse({
      workspaceId,
      entityType: searchParams.get("entityType") ?? undefined,
      entityId: searchParams.get("entityId") ?? undefined,
      limit: searchParams.get("limit") ? Number(searchParams.get("limit")) : 25
    });

    await requireWorkspaceAccess(session, query.workspaceId, { minimumRole: "ADMIN" });
    const result = await listAuditEvents(query);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
