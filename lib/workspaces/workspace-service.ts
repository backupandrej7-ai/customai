import { prisma } from "@/lib/db";

export async function listWorkspacesForUser(userId: string) {
  const memberships = await prisma.workspaceMembership.findMany({
    where: { userId },
    include: {
      workspace: true
    }
  });

  return memberships.map((membership) => ({
    id: membership.workspace.id,
    slug: membership.workspace.slug,
    name: membership.workspace.name,
    role: membership.role,
    plan: membership.workspace.plan
  }));
}
