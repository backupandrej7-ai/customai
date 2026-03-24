import { env } from "@/lib/env";
import { AIModelRouteConfig, ModelPurpose } from "@/types/domain";

export const defaultModelRoutes: Record<ModelPurpose, AIModelRouteConfig> = {
  CLASSIFICATION: {
    purpose: "CLASSIFICATION",
    primaryModel: env.DEMO_FREE_MODEL,
    fallbackModel: "openrouter/auto",
    demoModel: env.DEMO_FREE_MODEL,
    temperature: 0,
    maxTokens: 900,
    timeoutMs: 30000
  },
  FACT_EXTRACTION: {
    purpose: "FACT_EXTRACTION",
    primaryModel: env.DEMO_FREE_MODEL,
    fallbackModel: "openrouter/auto",
    demoModel: env.DEMO_FREE_MODEL,
    temperature: 0,
    maxTokens: 1400,
    timeoutMs: 45000
  },
  RULE_PARSING: {
    purpose: "RULE_PARSING",
    primaryModel: env.DEMO_FREE_MODEL,
    fallbackModel: "openrouter/auto",
    demoModel: env.DEMO_FREE_MODEL,
    temperature: 0,
    maxTokens: 2200,
    timeoutMs: 45000
  },
  PLANNING: {
    purpose: "PLANNING",
    primaryModel: env.DEMO_FREE_MODEL,
    fallbackModel: "openrouter/auto",
    demoModel: env.DEMO_FREE_MODEL,
    temperature: 0.1,
    maxTokens: 2200,
    timeoutMs: 50000
  },
  DRAFTING: {
    purpose: "DRAFTING",
    primaryModel: "openrouter/auto",
    fallbackModel: "openrouter/auto",
    demoModel: env.DEMO_FREE_MODEL,
    temperature: 0.3,
    maxTokens: 2400,
    timeoutMs: 50000
  },
  DOCUMENT_QA: {
    purpose: "DOCUMENT_QA",
    primaryModel: env.DEMO_FREE_MODEL,
    fallbackModel: "openrouter/auto",
    demoModel: env.DEMO_FREE_MODEL,
    temperature: 0,
    maxTokens: 1600,
    timeoutMs: 45000
  }
};
