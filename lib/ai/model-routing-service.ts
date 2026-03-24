import { prisma } from "@/lib/db";
import { defaultModelRoutes } from "@/lib/ai/models";
import { AIModelRouteConfig, ModelPurpose } from "@/types/domain";

export async function resolveModelRoute(
  workspaceId: string,
  purpose: ModelPurpose
): Promise<AIModelRouteConfig> {
  const config = await prisma.aIModelConfig.findUnique({
    where: {
      workspaceId_purpose: {
        workspaceId,
        purpose
      }
    }
  });

  if (!config) {
    return defaultModelRoutes[purpose];
  }

  return {
    purpose,
    primaryModel: config.primaryModel,
    fallbackModel: config.fallbackModel ?? undefined,
    demoModel: config.demoModel ?? undefined,
    temperature: config.temperature,
    maxTokens: config.maxTokens,
    timeoutMs: config.timeoutMs,
    headers: (config.extraHeaders as Record<string, string> | null) ?? undefined
  };
}
