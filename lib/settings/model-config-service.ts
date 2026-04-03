import { z } from "zod";
import { prisma } from "@/lib/db";
import { aiSettingsSchema } from "@/lib/api/contracts";
import { defaultModelRoutes } from "@/lib/ai/models";

type AISettingsInput = z.infer<typeof aiSettingsSchema>;

export async function getAISettings(workspaceId: string) {
  const [routes, workspace] = await Promise.all([
    prisma.aIModelConfig.findMany({
      where: { workspaceId },
      orderBy: { purpose: "asc" }
    }),
    prisma.workspace.findUnique({
      where: { id: workspaceId },
      select: {
        settings: true
      }
    })
  ]);

  const settings = (workspace?.settings as Record<string, unknown> | null) ?? {};
  const aiPolicy = (settings.aiPolicy as Record<string, unknown> | undefined) ?? {
    autoExecute: false,
    allowAutoSend: false,
    forceApprovalForAllActions: false
  };
  const storedRoutesByPurpose = new Map(routes.map((route) => [route.purpose, route]));
  const resolvedRoutes = Object.values(defaultModelRoutes).map(
    (defaultRoute) => storedRoutesByPurpose.get(defaultRoute.purpose) ?? defaultRoute
  );

  return {
    workspaceId,
    routes: resolvedRoutes,
    policy: aiPolicy
  };
}

export async function upsertAISettings(input: AISettingsInput) {
  await prisma.$transaction(
    input.routes.map((route) =>
      prisma.aIModelConfig.upsert({
        where: {
          workspaceId_purpose: {
            workspaceId: input.workspaceId,
            purpose: route.purpose
          }
        },
        update: {
          primaryModel: route.primaryModel,
          fallbackModel: route.fallbackModel,
          demoModel: route.demoModel,
          temperature: route.temperature,
          maxTokens: route.maxTokens,
          timeoutMs: route.timeoutMs
        },
        create: {
          workspaceId: input.workspaceId,
          purpose: route.purpose,
          provider: "OPENROUTER",
          primaryModel: route.primaryModel,
          fallbackModel: route.fallbackModel,
          demoModel: route.demoModel,
          temperature: route.temperature,
          maxTokens: route.maxTokens,
          timeoutMs: route.timeoutMs
        }
      })
    )
  );

  const workspace = await prisma.workspace.findUnique({
    where: { id: input.workspaceId },
    select: {
      settings: true
    }
  });

  await prisma.workspace.update({
    where: { id: input.workspaceId },
    data: {
      settings: {
        ...((workspace?.settings as Record<string, unknown> | null) ?? {}),
        aiPolicy: input.policy
      }
    }
  });

  return {
    workspaceId: input.workspaceId,
    routes: input.routes,
    policy: input.policy
  };
}
