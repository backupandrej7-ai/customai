import { getCurrentSession } from "@/lib/auth/session";
import { jsonError, jsonOk, requireSession } from "@/lib/api/route-helpers";
import { listWorkspacesForUser } from "@/lib/workspaces/workspace-service";

export async function GET() {
  try {
    const session = requireSession(await getCurrentSession());
    const workspaces = await listWorkspacesForUser(session.userId);
    return jsonOk({ items: workspaces });
  } catch (error) {
    return jsonError(error);
  }
}
