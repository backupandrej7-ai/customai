import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "fs/promises";
import path from "path";
import { deriveFollowUpContext, resolveChatIntent } from "@/lib/chat/router";
import type { ChatProfile, ChatRule } from "@/lib/chat/data";

function makeProfile(emailAddress: string, overrides?: Partial<ChatProfile>): ChatProfile {
  return {
    id: `profile-${emailAddress}`,
    workspaceId: "workspace-1",
    createdById: "user-1",
    provider: "GMAIL",
    status: "ACTIVE",
    emailAddress,
    displayName: emailAddress.split("@")[0] ?? emailAddress,
    externalAccountId: null,
    oauthScopes: null,
    syncCursor: null,
    settings: null,
    lastSyncedAt: null,
    createdAt: new Date("2026-03-18T09:00:00.000Z"),
    updatedAt: new Date("2026-03-18T09:00:00.000Z"),
    ...overrides
  };
}

function makeRule(name: string, linkedProfileEmails: string[], overrides?: Partial<ChatRule>): ChatRule {
  return {
    id: `rule-${name.toLowerCase().replace(/\s+/g, "-")}`,
    workspaceId: "workspace-1",
    name,
    naturalLanguage: `${name} when the matching email arrives.`,
    status: "ACTIVE",
    priority: 100,
    mode: "AUTO_DRAFT",
    riskLevel: "MEDIUM",
    approvalRequired: true,
    createdAt: "2026-03-18T09:00:00.000Z",
    updatedAt: "2026-03-18T09:00:00.000Z",
    ambiguityWarnings: [],
    warnings: [],
    parsedRuleReady: true,
    parsedRule: {
      trigger: {
        emailProfileIds: linkedProfileEmails.map((_, index) => `profile-${index + 1}`)
      },
      actions: [
        {
          type: "CREATE_DRAFT"
        }
      ]
    },
    linkedProfileIds: linkedProfileEmails.map((_, index) => `profile-${index + 1}`),
    linkedProfileEmails,
    validationStatus: "VALID",
    ...overrides
  };
}

async function readProjectFile(relativePath: string) {
  return readFile(path.join(process.cwd(), relativePath), "utf8");
}

test("chat router resolves rules-by-profile queries from an explicit email address", async () => {
  const profiles = [
    makeProfile("backupandrej7@gmail.com"),
    makeProfile("ops@supreme.com")
  ];
  const rules = [makeRule("Urgent invoice rule", ["backupandrej7@gmail.com"])];

  const result = await resolveChatIntent({
    workspaceId: "workspace-1",
    message: "What rules exist for backupandrej7@gmail.com?",
    profiles,
    rules
  });

  assert.equal(result.intent, "RULES_BY_PROFILE");
  assert.deepEqual(result.profileEmails, ["backupandrej7@gmail.com"]);
});

test("chat router preserves profile follow-ups like 'the other profile'", async () => {
  const profiles = [
    makeProfile("backupandrej7@gmail.com"),
    makeProfile("ops@supreme.com")
  ];
  const rules = [makeRule("Contract rule", ["backupandrej7@gmail.com", "ops@supreme.com"])];

  const result = await resolveChatIntent({
    workspaceId: "workspace-1",
    message: "And for the other profile?",
    profiles,
    rules,
    context: {
      activeProfileEmail: "backupandrej7@gmail.com",
      referencedProfileEmails: ["backupandrej7@gmail.com", "ops@supreme.com"],
      lastIntent: "RULES_BY_PROFILE"
    }
  });

  assert.equal(result.intent, "RULES_BY_PROFILE");
  assert.deepEqual(result.profileEmails, ["ops@supreme.com"]);
});

test("follow-up context keeps the selected profile and rule for later questions", () => {
  const rules = [makeRule("Contract rule", ["ops@supreme.com"])];

  const context = deriveFollowUpContext({
    route: {
      intent: "RULE_EXPLANATION",
      profileEmails: ["ops@supreme.com"],
      ruleQuery: "Contract rule"
    },
    rules,
    context: {
      referencedProfileEmails: []
    }
  });

  assert.equal(context.activeProfileEmail, "ops@supreme.com");
  assert.equal(context.activeRuleName, "Contract rule");
  assert.equal(context.lastIntent, "RULE_EXPLANATION");
});

test("dashboard shell mounts the workspace chat assistant and chat API does not accept workspaceId input", async () => {
  const shellSource = await readProjectFile("components/layout/dashboard-shell.tsx");
  const routeSource = await readProjectFile("app/api/chat/route.ts");

  assert.ok(shellSource.includes("WorkspaceChatAssistant"));
  assert.ok(!routeSource.includes('searchParams.get("workspaceId")'));
  assert.ok(!routeSource.includes("input.workspaceId"));
});
