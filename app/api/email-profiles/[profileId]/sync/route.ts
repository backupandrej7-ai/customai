export const runtime = "nodejs";

import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { AppError } from "@/lib/errors";
import { jsonError, jsonOk, requireSession } from "@/lib/api/route-helpers";
import { markEmailProfileSyncQueued, syncEmailProfile } from "@/lib/email/gmail-service";
import { enqueueEmailSyncJob, isRedisAvailable } from "@/lib/queue/supreme-ai-queue";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ profileId: string }> }
) {
  try {
    const session = requireSession(await getCurrentSession());
    const { profileId } = await params;
    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get("workspaceId");

    if (!workspaceId) {
      throw new AppError("workspaceId is required.", 400);
    }

    await requireWorkspaceAccess(session, workspaceId, { minimumRole: "ADMIN" });
    if (await isRedisAvailable()) {
      await markEmailProfileSyncQueued(profileId, workspaceId);
      await enqueueEmailSyncJob({
        profileId,
        workspaceId,
        triggeredBy: "USER"
      });
      return jsonOk(
        {
          status: "queued",
          profileId,
          workspaceId
        },
        { status: 202 }
      );
    }

    const result = await syncEmailProfile(profileId, workspaceId);
    return jsonOk({
      ...result,
      executionMode: "inline"
    });
  } catch (error) {
    return jsonError(error);
  }
}
