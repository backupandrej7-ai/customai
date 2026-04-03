import { cookies } from "next/headers";
import { createHash, randomBytes } from "crypto";
import { cache } from "react";
import { env } from "@/lib/env";
import { prisma } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { verifyPassword } from "@/lib/auth/password";

export interface CurrentSession {
  userId: string;
  email: string;
  workspaceId: string;
}

const sessionCookieName = "supreme_ai_session";
const sessionMaxAgeSeconds = 60 * 60 * 24 * 7;

function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function createOpaqueSessionToken() {
  return randomBytes(32).toString("base64url");
}

function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: sessionMaxAgeSeconds
  };
}

function resolveWorkspaceId(memberships: Array<{ workspaceId: string }>) {
  return memberships[0]?.workspaceId ?? null;
}

async function loadSessionRecord(sessionToken: string) {
  return prisma.session.findUnique({
    where: {
      sessionToken: hashSessionToken(sessionToken)
    },
    include: {
      user: {
        include: {
          memberships: {
            orderBy: {
              createdAt: "asc"
            }
          }
        }
      }
    }
  });
}

export async function getSessionFromToken(sessionToken?: string): Promise<CurrentSession | null> {
  if (!sessionToken) {
    return null;
  }

  const sessionRecord = await loadSessionRecord(sessionToken);
  if (!sessionRecord) {
    return null;
  }

  if (sessionRecord.expires.getTime() <= Date.now()) {
    await prisma.session.delete({
      where: {
        id: sessionRecord.id
      }
    });
    return null;
  }

  const workspaceId = resolveWorkspaceId(sessionRecord.user.memberships);
  if (!workspaceId) {
    await prisma.session.delete({
      where: {
        id: sessionRecord.id
      }
    });
    return null;
  }

  return {
    userId: sessionRecord.user.id,
    email: sessionRecord.user.email,
    workspaceId
  };
}

export const getCurrentSession = cache(async (): Promise<CurrentSession | null> => {
  const store = await cookies();
  const sessionToken = store.get(sessionCookieName)?.value;
  return getSessionFromToken(sessionToken);
});

export async function authenticateUserWithPassword(input: {
  email: string;
  password: string;
}) {
  const user = await prisma.user.findFirst({
    where: {
      email: {
        equals: input.email.trim(),
        mode: "insensitive"
      }
    }
  });

  if (!user?.passwordHash) {
    return null;
  }

  const isValid = await verifyPassword(input.password, user.passwordHash);
  if (!isValid) {
    return null;
  }

  return user;
}

export async function createSessionForUser(userId: string) {
  const store = await cookies();
  const user = await prisma.user.findUnique({
    where: {
      id: userId
    },
    include: {
      memberships: {
        orderBy: {
          createdAt: "asc"
        }
      }
    }
  });

  if (!user) {
    throw new AppError("User account not found.", 401);
  }

  const workspaceId = resolveWorkspaceId(user.memberships);
  if (!workspaceId) {
    throw new AppError("User does not belong to any workspace.", 403);
  }

  const sessionToken = createOpaqueSessionToken();
  const expires = new Date(Date.now() + sessionMaxAgeSeconds * 1000);

  await prisma.session.create({
    data: {
      sessionToken: hashSessionToken(sessionToken),
      userId: user.id,
      expires
    }
  });

  store.set(sessionCookieName, sessionToken, getSessionCookieOptions());

  return {
    userId: user.id,
    email: user.email,
    workspaceId
  } satisfies CurrentSession;
}

export async function clearCurrentSession() {
  const store = await cookies();
  const sessionToken = store.get(sessionCookieName)?.value;

  if (sessionToken) {
    await prisma.session.deleteMany({
      where: {
        sessionToken: hashSessionToken(sessionToken)
      }
    });
  }

  store.delete(sessionCookieName);
}
