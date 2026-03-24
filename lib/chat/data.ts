import { ActionType, WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { listAuditEvents } from "@/lib/audit/audit-service";
import { listDocuments, searchDocuments } from "@/lib/documents/document-service";
import { listEmailProfiles } from "@/lib/email/email-profile-service";
import {
  normalizeProcessingRunResult,
  summarizeExtractedData
} from "@/lib/processing/processing-run-view";
import { listRules } from "@/lib/rules/rule-service";
import { getAISettings } from "@/lib/settings/model-config-service";

export type ChatProfile = Awaited<ReturnType<typeof listEmailProfiles>>[number];
export type ChatRule = Awaited<ReturnType<typeof listRules>>[number];

export interface ChatProcessingRun {
  id: string;
  createdAt: string;
  status: string;
  summary?: string | null;
  matchedRuleId?: string;
  matchedRuleName?: string;
  extractedDataSummary: string;
  emailSubject?: string | null;
  fromAddress: string;
  profileEmail: string;
  actions: Array<{
    id: string;
    type: string;
    status: string;
    title?: string | null;
  }>;
}

export interface ChatWorkspaceSummary {
  workspace: {
    id: string;
    name: string;
    slug: string;
    plan: string;
  };
  adminEmails: string[];
  profiles: ChatProfile[];
  rules: ChatRule[];
  documentsCount: number;
  processingRunsCount: number;
  latestRun?: ChatProcessingRun;
  aiPolicy: {
    autoExecute: boolean;
    allowAutoSend: boolean;
    forceApprovalForAllActions: boolean;
  };
}

export async function getChatCatalog(workspaceId: string) {
  const [profiles, rules] = await Promise.all([
    listEmailProfiles(workspaceId),
    listRules(workspaceId)
  ]);

  return {
    profiles,
    rules
  };
}

function mapProcessingRun(run: {
  id: string;
  createdAt: Date;
  status: string;
  summary: string | null;
  structuredResult: unknown;
  emailMessage: {
    subject: string | null;
    fromAddress: string;
  };
  emailProfile: {
    emailAddress: string;
  };
  proposedActions: Array<{
    id: string;
    actionType: string;
    status: string;
    title: string | null;
  }>;
}): ChatProcessingRun {
  const structuredResult = normalizeProcessingRunResult(run.structuredResult);

  return {
    id: run.id,
    createdAt: run.createdAt.toISOString(),
    status: run.status,
    summary: run.summary,
    matchedRuleId: structuredResult.matchedRules[0]?.ruleId,
    matchedRuleName: structuredResult.matchedRules[0]?.ruleName,
    extractedDataSummary: summarizeExtractedData(structuredResult, run.summary),
    emailSubject: run.emailMessage.subject,
    fromAddress: run.emailMessage.fromAddress,
    profileEmail: run.emailProfile.emailAddress,
    actions: run.proposedActions.map((action) => ({
      id: action.id,
      type: action.actionType,
      status: action.status,
      title: action.title
    }))
  };
}

export async function getRecentProcessingRuns(
  workspaceId: string,
  options?: {
    limit?: number;
    profileEmails?: string[];
  }
) {
  const runs = await prisma.processingRun.findMany({
    where: {
      workspaceId,
      ...(options?.profileEmails && options.profileEmails.length > 0
        ? {
            emailProfile: {
              emailAddress: {
                in: options.profileEmails
              }
            }
          }
        : {})
    },
    include: {
      proposedActions: {
        orderBy: {
          createdAt: "asc"
        }
      },
      emailMessage: {
        select: {
          subject: true,
          fromAddress: true
        }
      },
      emailProfile: {
        select: {
          emailAddress: true
        }
      }
    },
    orderBy: {
      createdAt: "desc"
    },
    take: options?.limit ?? 12
  });

  return runs.map(mapProcessingRun);
}

export async function getRecentActions(
  workspaceId: string,
  options?: {
    limit?: number;
    actionTypes?: ActionType[];
    profileEmails?: string[];
  }
) {
  return prisma.proposedAction.findMany({
    where: {
      workspaceId,
      ...(options?.actionTypes && options.actionTypes.length > 0
        ? {
            actionType: {
              in: options.actionTypes
            }
          }
        : {}),
      ...(options?.profileEmails && options.profileEmails.length > 0
        ? {
            processingRun: {
              emailProfile: {
                emailAddress: {
                  in: options.profileEmails
                }
              }
            }
          }
        : {})
    },
    include: {
      processingRun: {
        include: {
          emailMessage: {
            select: {
              subject: true,
              fromAddress: true
            }
          },
          emailProfile: {
            select: {
              emailAddress: true
            }
          }
        }
      }
    },
    orderBy: {
      createdAt: "desc"
    },
    take: options?.limit ?? 10
  });
}

export async function getWorkspaceSummary(workspaceId: string): Promise<ChatWorkspaceSummary> {
  const [workspace, adminMemberships, profiles, rules, documents, runsCount, recentRuns, aiSettings] =
    await Promise.all([
      prisma.workspace.findUniqueOrThrow({
        where: {
          id: workspaceId
        },
        select: {
          id: true,
          name: true,
          slug: true,
          plan: true
        }
      }),
      prisma.workspaceMembership.findMany({
        where: {
          workspaceId,
          role: {
            in: [WorkspaceRole.OWNER, WorkspaceRole.ADMIN]
          }
        },
        include: {
          user: {
            select: {
              email: true
            }
          }
        },
        orderBy: {
          createdAt: "asc"
        }
      }),
      listEmailProfiles(workspaceId),
      listRules(workspaceId),
      listDocuments(workspaceId),
      prisma.processingRun.count({
        where: {
          workspaceId
        }
      }),
      getRecentProcessingRuns(workspaceId, { limit: 1 }),
      getAISettings(workspaceId)
    ]);

  return {
    workspace,
    adminEmails: adminMemberships.map((membership) => membership.user.email),
    profiles,
    rules,
    documentsCount: documents.length,
    processingRunsCount: runsCount,
    latestRun: recentRuns[0],
    aiPolicy: {
      autoExecute: Boolean(aiSettings.policy.autoExecute),
      allowAutoSend: Boolean(aiSettings.policy.allowAutoSend),
      forceApprovalForAllActions: Boolean(aiSettings.policy.forceApprovalForAllActions)
    }
  };
}

export async function getDocumentSearchResults(workspaceId: string, query: string, limit = 5) {
  return searchDocuments({
    workspaceId,
    query,
    limit
  });
}

export async function getRecentAuditActivity(workspaceId: string, limit = 8) {
  return listAuditEvents({
    workspaceId,
    limit
  });
}
