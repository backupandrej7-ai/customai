export const runtime = "nodejs";

import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { AppError } from "@/lib/errors";
import {
  jsonError,
  jsonOk,
  parseJsonBody,
  requireSession
} from "@/lib/api/route-helpers";
import { uploadDocumentSchema } from "@/lib/api/contracts";
import {
  listDocuments,
  registerDocumentUpload
} from "@/lib/documents/document-service";

export async function GET(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get("workspaceId");

    if (!workspaceId) {
      throw new AppError("workspaceId is required.", 400);
    }

    await requireWorkspaceAccess(session, workspaceId);
    const items = await listDocuments(workspaceId);
    return jsonOk({ items });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const input = await parseJsonBody(request, uploadDocumentSchema);
    await requireWorkspaceAccess(session, input.workspaceId, { minimumRole: "ADMIN" });
    const result = await registerDocumentUpload(input, session.userId);
    return jsonOk(result, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
