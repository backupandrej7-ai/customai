import { PrismaClient } from "@prisma/client";
import { createHash, randomBytes } from "crypto";
import { hashPassword } from "../lib/auth/password";
import {
  seedDocuments,
  seedEmailProfiles,
  seedEmails,
  seedModelConfigs,
  seedStructuredRules,
  seedUser,
  seedWorkspace
} from "./seed-data";

const prisma = new PrismaClient();

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function resolveSeedAdminPassword() {
  if (process.env.SEED_ADMIN_PASSWORD) {
    return process.env.SEED_ADMIN_PASSWORD;
  }

  const generatedPassword = randomBytes(18).toString("base64url");
  console.warn(
    `SEED_ADMIN_PASSWORD was not set. Generated a one-time admin password for ${seedUser.email}: ${generatedPassword}`
  );
  return generatedPassword;
}

async function main() {
  const adminPassword = resolveSeedAdminPassword();
  const existingWorkspace = await prisma.workspace.findUnique({
    where: { slug: seedWorkspace.slug }
  });

  if (existingWorkspace) {
    await prisma.workspace.delete({
      where: { id: existingWorkspace.id }
    });
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: seedUser.email }
  });

  if (existingUser) {
    await prisma.user.delete({
      where: { id: existingUser.id }
    });
  }

  const user = await prisma.user.create({
    data: {
      email: seedUser.email,
      name: seedUser.name,
      passwordHash: await hashPassword(adminPassword)
    }
  });

  const workspace = await prisma.workspace.create({
    data: {
      name: seedWorkspace.name,
      slug: seedWorkspace.slug,
      plan: "DEMO",
      settings: seedWorkspace.settings,
      memberships: {
        create: {
          userId: user.id,
          role: "OWNER"
        }
      }
    }
  });

  const emailProfiles = await Promise.all(
    seedEmailProfiles.map((profile) =>
      prisma.emailProfile.create({
        data: {
          workspaceId: workspace.id,
          createdById: user.id,
          provider: profile.provider,
          emailAddress: profile.emailAddress,
          displayName: profile.displayName,
          settings: profile.settings,
          status: "ACTIVE"
        }
      })
    )
  );

  const profileByAddress = new Map(emailProfiles.map((profile) => [profile.emailAddress, profile]));

  const documentRecords = [];
  for (const document of seedDocuments) {
    const created = await prisma.document.create({
      data: {
        workspaceId: workspace.id,
        uploadedById: user.id,
        sourceType: "UPLOAD",
        title: document.title,
        filename: document.filename,
        mimeType: document.mimeType,
        storageKey: document.storageKey,
        sizeBytes: Buffer.byteLength(document.parsedText),
        checksum: sha256(document.parsedText),
        parsedText: document.parsedText,
        extractedFacts: document.extractedFacts,
        metadata: {
          seeded: true
        },
        processingStatus: "READY",
        chunks: {
          create: document.chunks.map((content, index) => ({
            workspaceId: workspace.id,
            chunkIndex: index,
            content,
            tokenCount: Math.ceil(content.length / 4),
            metadata: {
              seeded: true
            },
            sheetName: document.mimeType === "text/csv" ? "Sheet1" : undefined,
            rowStart: document.mimeType === "text/csv" ? index + 1 : undefined,
            rowEnd: document.mimeType === "text/csv" ? index + 1 : undefined,
            pageStart: document.mimeType === "text/plain" ? 1 : undefined,
            pageEnd: document.mimeType === "text/plain" ? 1 : undefined
          }))
        }
      }
    });

    documentRecords.push(created);
  }

  const firstDocumentByName = new Map(documentRecords.map((doc) => [doc.filename, doc]));

  const ruleRecords = [];
  for (const rule of seedStructuredRules) {
    const created = await prisma.rule.create({
      data: {
        workspaceId: workspace.id,
        createdById: user.id,
        name: rule.name,
        naturalLanguage: rule.naturalLanguage,
        status: rule.status as "ACTIVE" | "DRAFT",
        mode: rule.mode as "SUGGEST_ONLY" | "AUTO_LABEL_ONLY" | "AUTO_DRAFT" | "FULL_AUTO_LOW_RISK",
        priority: rule.priority,
        riskLevel: rule.riskLevel as "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
        approvalRequired: rule.approvalRequired,
        ambiguityWarnings: rule.structuredRule.conflictHints,
        parsedRule: {
          create: {
            schemaVersion: rule.structuredRule.schemaVersion,
            parsedRule: rule.structuredRule,
            validationStatus: "VALID",
            normalizedHash: sha256(JSON.stringify(rule.structuredRule)),
            warnings: ("warnings" in rule && Array.isArray(rule.warnings) ? rule.warnings : []) ?? []
          }
        }
      },
      include: {
        parsedRule: true
      }
    });

    ruleRecords.push(created);
  }

  for (const config of seedModelConfigs) {
    await prisma.aIModelConfig.create({
      data: {
        workspaceId: workspace.id,
        purpose: config.purpose,
        provider: "OPENROUTER",
        primaryModel: config.primaryModel,
        fallbackModel: config.fallbackModel,
        demoModel: config.demoModel,
        temperature: config.temperature,
        maxTokens: config.maxTokens,
        timeoutMs: config.timeoutMs,
        isEnabled: true
      }
    });
  }

  const processingRuns = [];

  for (const email of seedEmails) {
    const profile = profileByAddress.get(email.profileEmail);
    if (!profile) {
      throw new Error(`Missing profile for ${email.profileEmail}`);
    }

    const createdMessage = await prisma.emailMessage.create({
      data: {
        workspaceId: workspace.id,
        emailProfileId: profile.id,
        externalId: email.externalId,
        threadExternalId: email.threadExternalId,
        subject: email.subject,
        snippet: email.snippet,
        bodyText: email.bodyText,
        fromAddress: email.fromAddress,
        toAddresses: email.toAddresses,
        labels: email.labels,
        metadata: {
          seeded: true
        },
        receivedAt: new Date("2026-03-17T09:00:00.000Z"),
        processingState: email.processingState,
        attachments: {
          create: email.attachments.map((attachment) => ({
            filename: attachment.filename,
            mimeType: attachment.mimeType,
            sizeBytes: Buffer.byteLength(attachment.extractedText),
            extractedText: attachment.extractedText,
            checksum: sha256(attachment.extractedText),
            documentId: firstDocumentByName.get(attachment.filename)?.id
          }))
        }
      },
      include: {
        attachments: true
      }
    });

    const run = await prisma.processingRun.create({
      data: {
        workspaceId: workspace.id,
        emailProfileId: profile.id,
        emailMessageId: createdMessage.id,
        mode: "SIMULATION",
        status: "COMPLETED",
        triggeredBy: "USER",
        emailIntent:
          email.subject.toLowerCase().includes("invoice")
            ? "invoice_review"
            : email.subject.toLowerCase().includes("quote")
              ? "quote_request"
              : email.subject.toLowerCase().includes("battery")
                ? "shipping_policy_question"
                : email.subject.toLowerCase().includes("disappointed")
                  ? "complaint"
                  : email.subject.toLowerCase().includes("contract")
                    ? "contract_review"
                    : "spreadsheet_review",
        summary: `Seeded simulation for ${email.subject}.`,
        structuredResult: {
          seeded: true,
          subject: email.subject
        },
        completedAt: new Date("2026-03-17T09:05:00.000Z")
      }
    });

    processingRuns.push(run);
  }

  const runByIntent = new Map(processingRuns.map((run) => [run.emailIntent ?? run.id, run]));

  const proposedActions = [
    {
      run: runByIntent.get("invoice_review"),
      actionType: "APPLY_LABEL" as const,
      riskLevel: "MEDIUM" as const,
      requiresApproval: true,
      confidence: 0.91,
      payload: {
        label: "Finance/HighValue"
      },
      title: "Finance/HighValue label",
      reason: "Invoice threshold exceeded 300 EUR.",
      evidence: [{ source: "invoice amount 820 EUR" }]
    },
    {
      run: runByIntent.get("contract_review"),
      actionType: "APPLY_LABEL" as const,
      riskLevel: "MEDIUM" as const,
      requiresApproval: false,
      confidence: 0.88,
      payload: {
        label: "Contracts/Urgent"
      },
      title: "Contracts/Urgent label",
      reason: "Contract expiry is within the configured review window.",
      evidence: [{ source: "expiration date 2026-04-12" }]
    },
    {
      run: runByIntent.get("complaint"),
      actionType: "ESCALATE" as const,
      riskLevel: "HIGH" as const,
      requiresApproval: true,
      confidence: 0.89,
      payload: {
        queue: "executive-review"
      },
      title: "VIP complaint escalation",
      reason: "VIP sender and negative complaint language detected.",
      evidence: [{ source: "VIP negative tone" }]
    },
    {
      run: runByIntent.get("shipping_policy_question"),
      actionType: "ANSWER_WITH_KNOWLEDGE" as const,
      riskLevel: "MEDIUM" as const,
      requiresApproval: true,
      confidence: 0.84,
      payload: {
        query: "shipping batteries restrictions"
      },
      title: "Knowledge-backed reply draft",
      reason: "Customer requested policy guidance that should cite company documents.",
      evidence: [{ source: "Battery Shipping Restrictions" }]
    },
    {
      run: runByIntent.get("quote_request"),
      actionType: "CREATE_DRAFT" as const,
      riskLevel: "MEDIUM" as const,
      requiresApproval: true,
      confidence: 0.86,
      payload: {
        template: "quote-response"
      },
      title: "Quote response draft",
      reason: "Pricing response should remain approval-gated before sending.",
      evidence: [{ source: "2026 Moving Price Matrix" }]
    },
    {
      run: runByIntent.get("spreadsheet_review"),
      actionType: "SUMMARIZE" as const,
      riskLevel: "MEDIUM" as const,
      requiresApproval: false,
      confidence: 0.83,
      payload: {
        focus: "overdue_rows"
      },
      title: "Overdue rows summary",
      reason: "Spreadsheet contains dates earlier than today.",
      evidence: [{ source: "Deadline Tracker" }]
    }
  ];

  const createdActions = [];
  for (const action of proposedActions) {
    if (!action.run) {
      continue;
    }

    const created = await prisma.proposedAction.create({
      data: {
        workspaceId: workspace.id,
        processingRunId: action.run.id,
        actionType: action.actionType,
        status: "PROPOSED",
        riskLevel: action.riskLevel,
        requiresApproval: action.requiresApproval,
        confidence: action.confidence,
        title: action.title,
        reason: action.reason,
        executionMode: action.requiresApproval ? "REQUIRE_APPROVAL" : "SIMULATE",
        payload: action.payload,
        evidence: action.evidence
      }
    });

    createdActions.push(created);
  }

  const vipEscalationAction = createdActions.find((action) => action.actionType === "ESCALATE");
  if (vipEscalationAction) {
    await prisma.approvalRequest.create({
      data: {
        workspaceId: workspace.id,
        processingRunId: vipEscalationAction.processingRunId,
        proposedActionId: vipEscalationAction.id,
        requestedById: user.id,
        status: "PENDING",
        rationale: "VIP complaint escalation requires human approval.",
        summary: {
          title: "VIP complaint escalation",
          riskLevel: "HIGH",
          confidence: 0.89
        },
        expiresAt: new Date("2026-03-18T09:00:00.000Z")
      }
    });
  }

  await prisma.auditEvent.createMany({
    data: [
      {
        workspaceId: workspace.id,
        actorType: "AI",
        entityType: "ProcessingRun",
        entityId: processingRuns[0]?.id ?? "seed-run-1",
        eventType: "processing.simulated",
        message: "Seeded finance invoice simulation completed.",
        payload: {
          seeded: true
        }
      },
      ...(ruleRecords.length > 0
        ? [
            {
              workspaceId: workspace.id,
              actorType: "AI" as const,
              entityType: "Rule",
              entityId: ruleRecords[0]!.id,
              eventType: "rule.parsed",
              message: "Seeded structured rules were loaded into the workspace.",
              payload: {
                seeded: true,
                count: ruleRecords.length
              }
            }
          ]
        : []),
      {
        workspaceId: workspace.id,
        actorType: "SYSTEM",
        entityType: "Document",
        entityId: documentRecords[0]?.id ?? "seed-doc-1",
        eventType: "document.indexed",
        message: "Seeded knowledge documents were indexed and chunked.",
        payload: {
          seeded: true,
          count: documentRecords.length
        }
      }
    ]
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        workspaceId: workspace.id,
        userId: user.id,
        profiles: emailProfiles.length,
        rules: ruleRecords.length,
        documents: documentRecords.length,
        emails: seedEmails.length,
        runs: processingRuns.length
      },
      null,
      2
    )
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
