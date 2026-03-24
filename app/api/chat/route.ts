export const runtime = "nodejs";

import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { jsonError, jsonOk, parseJsonBody, requireSession } from "@/lib/api/route-helpers";
import { chatRequestSchema } from "@/lib/chat/schema";
import { answerWorkspaceChat } from "@/lib/chat/service";

export async function POST(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    await requireWorkspaceAccess(session, session.workspaceId);
    const input = await parseJsonBody(request, chatRequestSchema);
    const response = await answerWorkspaceChat(session.workspaceId, input, {
      email: session.email
    });
    return jsonOk(response);
  } catch (error) {
    return jsonError(error);
  }
}
