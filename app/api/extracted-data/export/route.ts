export const runtime = "nodejs";

import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { requireSession } from "@/lib/api/route-helpers";
import { buildExtractedRowsCsv } from "@/lib/extractions/csv-service";
import { listExtractedRowsForCsv } from "@/lib/extractions/repository";

export async function GET(request: Request) {
  const session = requireSession(await getCurrentSession());
  await requireWorkspaceAccess(session, session.workspaceId);
  const { searchParams } = new URL(request.url);
  const ruleId = searchParams.get("ruleId") ?? undefined;
  const emailProfileId = searchParams.get("emailProfileId") ?? undefined;
  const rows = await listExtractedRowsForCsv({
    workspaceId: session.workspaceId,
    ruleId,
    emailProfileId
  });
  const csv = buildExtractedRowsCsv(rows);

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="supreme-ai-extracted-data.csv"`
    }
  });
}
