export const runtime = "nodejs";

import { NextResponse } from "next/server";
import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { jsonError, jsonOk, requireSession } from "@/lib/api/route-helpers";
import {
  beginGmailOAuth,
  completeGmailOAuth,
  markEmailProfileSyncQueued,
  syncEmailProfile
} from "@/lib/email/gmail-service";
import { enqueueEmailSyncJob, isRedisAvailable } from "@/lib/queue/supreme-ai-queue";

export async function GET(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const { searchParams } = new URL(request.url);
    const code = searchParams.get("code");

    if (code) {
      const result = await completeGmailOAuth({
        actorUserId: session.userId,
        code,
        state: searchParams.get("state")
      });

      const redirectUrl = new URL("/settings", request.url);
      redirectUrl.searchParams.set("gmail", "connected");
      if (await isRedisAvailable()) {
        await markEmailProfileSyncQueued(result.profile.id, result.profile.workspaceId);
        await enqueueEmailSyncJob({
          profileId: result.profile.id,
          workspaceId: result.profile.workspaceId,
          triggeredBy: "USER"
        });
        redirectUrl.searchParams.set("sync", "queued");
      } else {
        await syncEmailProfile(result.profile.id, result.profile.workspaceId);
        redirectUrl.searchParams.set("sync", "completed");
      }
      redirectUrl.searchParams.set("email", result.profile.emailAddress);
      return NextResponse.redirect(redirectUrl);
    }

    const workspaceId = searchParams.get("workspaceId") ?? session.workspaceId;
    await requireWorkspaceAccess(session, workspaceId, { minimumRole: "ADMIN" });

    const result = await beginGmailOAuth({
      provider: "GMAIL",
      actorUserId: session.userId,
      workspaceId,
      emailAddress: searchParams.get("emailAddress") ?? session.email,
      displayName: searchParams.get("displayName") ?? undefined
    });

    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
