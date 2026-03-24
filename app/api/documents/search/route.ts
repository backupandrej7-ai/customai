export const runtime = "nodejs";

import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { documentSearchSchema } from "@/lib/api/contracts";
import {
  jsonError,
  jsonOk,
  parseJsonBody,
  requireSession
} from "@/lib/api/route-helpers";
import { searchDocuments } from "@/lib/documents/document-service";

export async function POST(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const input = await parseJsonBody(request, documentSearchSchema);
    await requireWorkspaceAccess(session, input.workspaceId);
    const result = await searchDocuments(input);
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
