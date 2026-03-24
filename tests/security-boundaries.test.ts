import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getSessionFromToken } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { consumeEmailOAuthState } from "@/lib/auth/oauth-state";
import { executeApprovalRequest } from "@/lib/approvals/approval-service";
import { listWorkspaceDocuments } from "@/lib/documents/document-repository";
import { resolveSafeUploadExtension } from "@/lib/documents/file-policy";
import { createWorkspaceStorageTarget } from "@/lib/storage/local-storage";

const restores: Array<() => void> = [];

afterEach(() => {
  while (restores.length > 0) {
    restores.pop()?.();
  }
});

function mockMethod<T extends object, K extends keyof T>(target: T, key: K, replacement: T[K]) {
  const original = target[key];
  restores.push(() => {
    target[key] = original;
  });
  target[key] = replacement;
}

test("session tampering is rejected when the token is not found", async () => {
  mockMethod(prisma.session as object, "findUnique" as never, (async () => null) as never);

  const session = await getSessionFromToken("tampered-token");
  assert.equal(session, null);
});

test("expired sessions are rejected and deleted", async () => {
  let deletedSessionId: string | null = null;
  mockMethod(
    prisma.session as object,
    "findUnique" as never,
    (async () => ({
      id: "expired-session",
      expires: new Date(Date.now() - 60_000),
      user: {
        id: "user-1",
        email: "admin@supreme.com",
        memberships: [{ workspaceId: "workspace-1" }]
      }
    })) as never
  );
  mockMethod(
    prisma.session as object,
    "delete" as never,
    (async ({ where }: { where: { id: string } }) => {
      deletedSessionId = where.id;
      return {};
    }) as never
  );

  const session = await getSessionFromToken("expired-token");
  assert.equal(session, null);
  assert.equal(deletedSessionId, "expired-session");
});

test("cross-workspace reads are denied for non-members", async () => {
  mockMethod(prisma.workspaceMembership as object, "findUnique" as never, (async () => null) as never);
  mockMethod(
    prisma.workspace as object,
    "findUnique" as never,
    (async () => ({ id: "workspace-b" })) as never
  );

  await assert.rejects(
    () =>
      requireWorkspaceAccess(
        {
          userId: "user-1",
          email: "owner@supreme.com",
          workspaceId: "workspace-a"
        },
        "workspace-b"
      ),
    (error: unknown) => error instanceof AppError && error.statusCode === 404
  );
});

test("cross-workspace mutations are denied without an elevated role", async () => {
  mockMethod(
    prisma.workspaceMembership as object,
    "findUnique" as never,
    (async () => ({
      id: "membership-1",
      role: "MEMBER",
      workspaceId: "workspace-a",
      userId: "user-1",
      workspace: {
        id: "workspace-a",
        slug: "workspace-a",
        name: "Workspace A",
        plan: "PRO"
      }
    })) as never
  );

  await assert.rejects(
    () =>
      requireWorkspaceAccess(
        {
          userId: "user-1",
          email: "member@supreme.com",
          workspaceId: "workspace-a"
        },
        "workspace-a",
        { minimumRole: "ADMIN" }
      ),
    (error: unknown) => error instanceof AppError && error.statusCode === 403
  );
});

test("Gmail OAuth state tampering is rejected", async () => {
  mockMethod(
    prisma as object,
    "$transaction" as never,
    (async (callback: (tx: { emailOAuthState: { findUnique: () => Promise<null> } }) => unknown) =>
      callback({
        emailOAuthState: {
          findUnique: async () => null
        }
      })) as never
  );

  await assert.rejects(
    () =>
      consumeEmailOAuthState({
        stateToken: "tampered-state",
        userId: "user-1",
        provider: "GMAIL",
        action: "connect"
      }),
    (error: unknown) => error instanceof AppError && error.statusCode === 400
  );
});

test("approval execution surfaces failures instead of returning a fake success", async () => {
  mockMethod(
    prisma.approvalRequest as object,
    "findUniqueOrThrow" as never,
    (async () => {
      throw new Error("database offline");
    }) as never
  );

  await assert.rejects(
    () =>
      executeApprovalRequest(
        "approval-1",
        {
          workspaceId: "workspace-1",
          action: "approve",
          note: "approve"
        },
        "user-1"
      ),
    /database offline/
  );
});

test("repository failures do not fabricate document data", async () => {
  mockMethod(
    prisma.document as object,
    "findMany" as never,
    (async () => {
      throw new Error("db read failed");
    }) as never
  );

  await assert.rejects(() => listWorkspaceDocuments("workspace-1"), /db read failed/);
});

test("upload storage paths stay within the workspace directory for hostile filenames", () => {
  const cases = [
    "../secrets.txt",
    "..\\..\\invoice.pdf",
    "nested/folder/report.csv",
    "unicode\u2215slash.txt",
    "very-long-name-".repeat(20) + ".pdf"
  ];

  for (const filename of cases) {
    const extension = resolveSafeUploadExtension(filename, "text/plain");
    const target = createWorkspaceStorageTarget("workspace-1", extension);

    assert.ok(target.relativePath.startsWith("workspaces/workspace-1/"));
    assert.ok(!target.relativePath.includes(".."));
    assert.ok(!target.relativePath.includes(filename));
    assert.match(target.relativePath, /\.[a-z0-9]+$/);
  }
});
