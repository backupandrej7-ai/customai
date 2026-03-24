import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { aiSettingsSchema } from "@/lib/api/contracts";
import { AppError } from "@/lib/errors";
import {
  jsonError,
  jsonOk,
  parseJsonBody,
  requireSession
} from "@/lib/api/route-helpers";
import { getAISettings, upsertAISettings } from "@/lib/settings/model-config-service";

export async function GET(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get("workspaceId");

    if (!workspaceId) {
      throw new AppError("workspaceId is required.", 400);
    }

    await requireWorkspaceAccess(session, workspaceId, { minimumRole: "ADMIN" });
    const result = await getAISettings(workspaceId);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const input = await parseJsonBody(request, aiSettingsSchema);
    await requireWorkspaceAccess(session, input.workspaceId, { minimumRole: "ADMIN" });
    const result = await upsertAISettings(input);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
