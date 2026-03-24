import { WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { CurrentSession } from "@/lib/auth/session";

const workspaceRoleRank: Record<WorkspaceRole, number> = {
  MEMBER: 1,
  REVIEWER: 2,
  ANALYST: 3,
  ADMIN: 4,
  OWNER: 5
};

export interface WorkspaceAccess {
  session: CurrentSession;
  workspace: {
    id: string;
    slug: string;
    name: string;
    plan: string;
  };
  membership: {
    id: string;
    role: WorkspaceRole;
    workspaceId: string;
    userId: string;
  };
}

export async function requireWorkspaceAccess(
  session: CurrentSession | null,
  workspaceId: string,
  options?: {
    minimumRole?: WorkspaceRole;
  }
): Promise<WorkspaceAccess> {
  if (!session) {
    throw new AppError("Authentication required.", 401);
  }

  const membership = await prisma.workspaceMembership.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId,
        userId: session.userId
      }
    },
    include: {
      workspace: {
        select: {
          id: true,
          slug: true,
          name: true,
          plan: true
        }
      }
    }
  });

  if (!membership) {
    const workspace = await prisma.workspace.findUnique({
      where: {
        id: workspaceId
      },
      select: {
        id: true
      }
    });

    if (!workspace) {
      throw new AppError("Workspace not found.", 404);
    }

    throw new AppError("Workspace not found.", 404);
  }

  if (
    options?.minimumRole &&
    workspaceRoleRank[membership.role] < workspaceRoleRank[options.minimumRole]
  ) {
    throw new AppError("You do not have permission to modify this workspace.", 403);
  }

  return {
    session,
    workspace: membership.workspace,
    membership: {
      id: membership.id,
      role: membership.role,
      workspaceId: membership.workspaceId,
      userId: membership.userId
    }
  };
}
