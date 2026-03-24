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
