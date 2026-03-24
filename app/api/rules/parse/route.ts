export const runtime = "nodejs";

import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import {
  jsonError,
  jsonOk,
  parseJsonBody,
  requireSession
} from "@/lib/api/route-helpers";
import { parseNaturalLanguageRule } from "@/lib/rules/rule-parser-service";
import { getRuleParsingContext } from "@/lib/rules/rule-service";

const parseRuleRequestSchema = z.object({
  workspaceId: z.string().min(1),
  naturalLanguage: z.string().trim().min(1)
});

export async function POST(request: Request) {
  try {
    const session = requireSession(await getCurrentSession());
    const input = await parseJsonBody(request, parseRuleRequestSchema);
    await requireWorkspaceAccess(session, input.workspaceId, { minimumRole: "ADMIN" });
    const parsingContext = await getRuleParsingContext(input.workspaceId);
    const result = await parseNaturalLanguageRule({
      ...input,
      knownLabels: parsingContext.knownLabels,
      workspaceContext: parsingContext.workspaceContext
    });
    return jsonOk(result);
  } catch (error) {
    return jsonError(error);
  }
}
