import { PrismaClient } from "@prisma/client";
import { env } from "@/lib/env";

declare global {
  var prisma: PrismaClient | undefined;
}

export const prisma =
  global.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "production" ? ["warn", "error"] : []
  });

if (process.env.NODE_ENV !== "production") {
  global.prisma = prisma;
}

let databaseProbe:
  | {
      ok: boolean;
      checkedAt: number;
    }
  | undefined;

export async function isDatabaseAvailable() {
  const now = Date.now();
  if (databaseProbe && now - databaseProbe.checkedAt < 15000) {
    return databaseProbe.ok;
  }

  try {
    await prisma.$queryRaw`SELECT 1`;
    databaseProbe = {
      ok: true,
      checkedAt: now
    };
    return true;
  } catch {
    databaseProbe = {
      ok: false,
      checkedAt: now
    };
    return false;
  }
}
