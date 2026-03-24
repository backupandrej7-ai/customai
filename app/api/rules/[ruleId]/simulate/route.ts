export const runtime = "nodejs";

import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { simulateRuleSchema } from "@/lib/api/contracts";
import {
  jsonError,
  jsonOk,
  parseJsonBody,
  requireSession
} from "@/lib/api/route-helpers";
import { simulateRule } from "@/lib/rules/rule-service";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ ruleId: string }> }
) {
  try {
    const session = requireSession(await getCurrentSession());
    const input = await parseJsonBody(request, simulateRuleSchema);
    await requireWorkspaceAccess(session, input.workspaceId, { minimumRole: "ADMIN" });
    const { ruleId } = await params;
    const result = await simulateRule(ruleId, input);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
