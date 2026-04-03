import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "fs/promises";
import path from "path";

async function readProjectFile(relativePath: string) {
  return readFile(path.join(process.cwd(), relativePath), "utf8");
}

test("login form does not expose demo credentials", async () => {
  const source = await readProjectFile("components/auth/login-form.tsx");

  assert.ok(!source.includes("admin234"));
  assert.ok(!source.includes('useState("admin@supreme.com")'));
  assert.ok(source.includes('useState("")'));
});

test("Gmail OAuth callback no longer trusts a caller-provided workspaceId", async () => {
  const routeSource = await readProjectFile("app/api/email-profiles/oauth/google/route.ts");
  const gmailServiceSource = await readProjectFile("lib/email/gmail-service.ts");

  assert.ok(!routeSource.includes('workspaceId: searchParams.get("workspaceId")'));
  assert.ok(gmailServiceSource.includes("workspaceId: oauthState.workspaceId"));
});

test("dashboard data loading does not trigger live sync side effects", async () => {
  const source = await readProjectFile("lib/dashboard/dashboard-service.ts");

  assert.ok(!source.includes("syncConfiguredPrimaryEmailIfNeeded"));
});

test("AI settings page renders real settings content instead of redirecting away", async () => {
  const source = await readProjectFile("app/settings/ai/page.tsx");

  assert.ok(source.includes("AISettingsPanel"));
  assert.ok(!source.includes('redirect("/settings")'));
});

test("document ingestion is wired through the queue and worker", async () => {
  const serviceSource = await readProjectFile("lib/documents/document-service.ts");
  const workerSource = await readProjectFile("scripts/worker.ts");

  assert.ok(serviceSource.includes("enqueueDocumentIngestionJob"));
  assert.ok(serviceSource.includes("processDocumentIngestionJob"));
  assert.ok(workerSource.includes("processDocumentIngestionJob"));
  assert.ok(!workerSource.includes('status: "ignored"'));
});

test("deleting a rule also refreshes recent inbox processing for the affected profiles", async () => {
  const source = await readProjectFile("lib/rules/rule-service.ts");

  assert.ok(source.includes("const storedRule = await getRuleById(ruleId, workspaceId);"));
  assert.ok(source.includes("extractLinkedProfileIdsFromStoredRule(storedRule)"));
  assert.ok(source.includes("const reprocessed = await reprocessRecentEmailsForRule("));
  assert.ok(source.includes("return {\n    ...result,\n    reprocessed\n  };"));
});

test("worker runs background inbox sync and unchanged emails are not endlessly reprocessed", async () => {
  const workerSource = await readProjectFile("scripts/worker.ts");
  const syncLoopSource = await readProjectFile("lib/email/background-sync-service.ts");
  const gmailServiceSource = await readProjectFile("lib/email/gmail-service.ts");

  assert.ok(workerSource.includes("startBackgroundEmailSyncLoop"));
  assert.ok(syncLoopSource.includes("listProfilesForBackgroundSync"));
  assert.ok(syncLoopSource.includes("syncEmailProfile(profile.id, profile.workspaceId)"));
  assert.ok(gmailServiceSource.includes("const needsProcessing ="));
  assert.ok(gmailServiceSource.includes("if (!needsProcessing) {"));
});

test("dashboard shell warms primary routes for faster page switching", async () => {
  const shellSource = await readProjectFile("components/layout/dashboard-shell.tsx");

  assert.ok(shellSource.includes("NavigationWarmup"));
  assert.ok(shellSource.includes('hrefs={[...navigation.map((item) => item.href), "/settings/ai"]}'));
});

test("rule saves reuse the parsed response and activate the rule immediately", async () => {
  const builderSource = await readProjectFile("components/rules/rule-builder.tsx");
  const repositorySource = await readProjectFile("lib/rules/rule-repository.ts");

  assert.ok(builderSource.includes("loadRuleIntoEditor(savedRule);"));
  assert.ok(!builderSource.includes("await previewUnderstanding();"));
  assert.ok(repositorySource.includes('status: "ACTIVE"'));
});
