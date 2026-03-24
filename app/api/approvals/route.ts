export const runtime = "nodejs";

import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { approvalListSchema } from "@/lib/api/contracts";
import { jsonError, jsonOk, requireSession } from "@/lib/api/route-helpers";
import { listApprovalRequests } from "@/lib/approvals/approval-service";

export async function GET(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const { searchParams } = new URL(request.url);
    const input = approvalListSchema.parse({
      workspaceId: searchParams.get("workspaceId"),
      limit: searchParams.get("limit") ? Number(searchParams.get("limit")) : undefined
    });

    await requireWorkspaceAccess(session, input.workspaceId);
    const items = await listApprovalRequests(input.workspaceId, input.limit);
    return jsonOk({ items });
  } catch (error) {
    return jsonError(error);
  }
}
