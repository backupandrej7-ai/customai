export const runtime = "nodejs";

import { prisma } from "@/lib/db";
import { getCurrentSession } from "@/lib/auth/session";
import { jsonError, jsonOk, requireSession } from "@/lib/api/route-helpers";
import { AppError } from "@/lib/errors";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ runId: string }> }
) {
  try {
    const session = requireSession(await getCurrentSession());
    const { runId } = await params;

    const run = await prisma.processingRun.findFirst({
      where: {
        id: runId,
        workspace: {
          is: {
            memberships: {
              some: {
                userId: session.userId
              }
            }
          }
        }
      },
      include: {
        proposedActions: true,
        approvalRequests: true,
        emailMessage: true
      }
    });

    if (!run) {
      throw new AppError("Processing run not found.", 404);
    }

    return jsonOk(run);
  } catch (error) {
    return jsonError(error);
  }
}
