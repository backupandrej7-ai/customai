import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { legacyFakeRuleNames } from "@/prisma/seed-data";
import { StructuredRule } from "@/lib/rules/schema";
import { sha256 } from "@/lib/utils/hash";

export async function listWorkspaceRules(workspaceId: string) {
  return prisma.rule.findMany({
    where: {
      workspaceId,
      name: {
        notIn: legacyFakeRuleNames
      },
      status: {
        in: ["ACTIVE", "DRAFT", "PAUSED"]
      }
    },
    include: {
      parsedRule: true
    },
    orderBy: [{ priority: "asc" }, { createdAt: "desc" }]
  });
}

export async function createRuleWithParsedRule(input: {
  workspaceId: string;
  createdById: string;
  name: string;
  naturalLanguage: string;
  mode: "SUGGEST_ONLY" | "AUTO_LABEL_ONLY" | "AUTO_DRAFT" | "FULL_AUTO_LOW_RISK";
  priority: number;
  structuredRule: StructuredRule;
  validationStatus: "VALID" | "WARNING" | "INVALID";
  warnings: string[];
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  approvalRequired: boolean;
  ambiguityWarnings: string[];
}) {
  const normalized = JSON.stringify(input.structuredRule);

  return prisma.rule.create({
    data: {
      workspaceId: input.workspaceId,
      createdById: input.createdById,
      name: input.name,
      naturalLanguage: input.naturalLanguage,
      status: "ACTIVE",
      mode: input.mode,
      priority: input.priority,
      riskLevel: input.riskLevel,
      approvalRequired: input.approvalRequired,
      ambiguityWarnings: input.ambiguityWarnings,
      parsedRule: {
        create: {
          schemaVersion: input.structuredRule.schemaVersion,
          parsedRule: input.structuredRule,
          validationStatus: input.validationStatus,
          normalizedHash: sha256(normalized),
          warnings: input.warnings
        }
      }
    },
    include: {
      parsedRule: true
    }
  });
}

export async function getRuleById(ruleId: string, workspaceId: string) {
  const rule = await prisma.rule.findFirst({
    where: {
      id: ruleId,
      workspaceId,
      name: {
        notIn: legacyFakeRuleNames
      }
    },
    include: {
      parsedRule: true
    }
  });

  if (!rule) {
    throw new AppError("Rule not found.", 404);
  }

  return rule;
}

export async function deleteRuleById(ruleId: string, workspaceId: string) {
  const result = await prisma.rule.deleteMany({
    where: {
      id: ruleId,
      workspaceId
    }
  });

  if (result.count === 0) {
    throw new AppError("Rule not found.", 404);
  }

  return { deletedCount: result.count };
}
