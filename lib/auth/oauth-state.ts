import { EmailProvider } from "@prisma/client";
import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";

const emailOAuthStateLifetimeMs = 10 * 60 * 1000;

function hashStateToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function createOpaqueStateToken() {
  return randomBytes(32).toString("base64url");
}

export async function createEmailOAuthState(input: {
  userId: string;
  workspaceId: string;
  provider: EmailProvider;
  action: string;
  emailAddress?: string;
  displayName?: string;
}) {
  const stateToken = createOpaqueStateToken();

  await prisma.emailOAuthState.create({
    data: {
      stateTokenHash: hashStateToken(stateToken),
      userId: input.userId,
      workspaceId: input.workspaceId,
      provider: input.provider,
      action: input.action,
      emailAddress: input.emailAddress,
      displayName: input.displayName,
      expiresAt: new Date(Date.now() + emailOAuthStateLifetimeMs)
    }
  });

  return stateToken;
}

export async function consumeEmailOAuthState(input: {
  stateToken?: string | null;
  userId: string;
  provider: EmailProvider;
  action: string;
}) {
  const stateToken = input.stateToken;
  if (!stateToken) {
    throw new AppError("Missing OAuth state.", 400);
  }

  return prisma.$transaction(async (tx) => {
    const state = await tx.emailOAuthState.findUnique({
      where: {
        stateTokenHash: hashStateToken(stateToken)
      }
    });

    if (!state) {
      throw new AppError("Invalid OAuth state.", 400);
    }

    if (state.provider !== input.provider || state.action !== input.action) {
      throw new AppError("Invalid OAuth state.", 400);
    }

    if (state.userId !== input.userId) {
      throw new AppError("Invalid OAuth state.", 400);
    }

    if (state.consumedAt) {
      throw new AppError("OAuth state has already been used.", 400);
    }

    if (state.expiresAt.getTime() <= Date.now()) {
      throw new AppError("OAuth state has expired.", 400);
    }

    const updated = await tx.emailOAuthState.updateMany({
      where: {
        id: state.id,
        consumedAt: null
      },
      data: {
        consumedAt: new Date()
      }
    });

    if (updated.count !== 1) {
      throw new AppError("OAuth state has already been used.", 400);
    }

    return state;
  });
}
