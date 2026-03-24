export const runtime = "nodejs";

import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { extractedDataQuerySchema } from "@/lib/api/contracts";
import { jsonError, jsonOk, requireSession } from "@/lib/api/route-helpers";
import { listExtractedDatasetsWithRows } from "@/lib/extractions/repository";
import { toExtractedDatasetView } from "@/lib/extractions/view";

export async function GET(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    await requireWorkspaceAccess(session, session.workspaceId);
    const { searchParams } = new URL(request.url);
    const input = extractedDataQuerySchema.parse({
      workspaceId: session.workspaceId,
      ruleId: searchParams.get("ruleId") ?? undefined,
      emailProfileId: searchParams.get("emailProfileId") ?? undefined,
      limitDatasets: searchParams.get("limitDatasets")
        ? Number(searchParams.get("limitDatasets"))
        : undefined,
      rowsPerDataset: searchParams.get("rowsPerDataset")
        ? Number(searchParams.get("rowsPerDataset"))
        : undefined
    });
    const items = await listExtractedDatasetsWithRows(input);
    return jsonOk({
      items: items.map(toExtractedDatasetView)
    });
  } catch (error) {
    return jsonError(error);
  }
}
