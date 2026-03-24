import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { approvalExecutionSchema } from "@/lib/api/contracts";
import {
  jsonError,
  jsonOk,
  parseJsonBody,
  requireSession
} from "@/lib/api/route-helpers";
import { executeApprovalRequest } from "@/lib/approvals/approval-service";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ approvalRequestId: string }> }
) {
  try {
    const session = requireSession(await getCurrentSession());
    const input = await parseJsonBody(request, approvalExecutionSchema);
    await requireWorkspaceAccess(session, input.workspaceId, { minimumRole: "ADMIN" });
    const { approvalRequestId } = await params;
    const result = await executeApprovalRequest(approvalRequestId, input, session.userId);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
