import { NextResponse } from "next/server";
import { z, ZodSchema } from "zod";
import { CurrentSession } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

export interface ApiSuccess<T> {
  ok: true;
  data: T;
}

export interface ApiFailure {
  ok: false;
  error: {
    message: string;
    details?: unknown;
  };
}

export function jsonOk<T>(data: T, init?: ResponseInit) {
  return NextResponse.json<ApiSuccess<T>>({ ok: true, data }, init);
}

export function jsonError(error: unknown) {
  if (error instanceof AppError) {
    return NextResponse.json<ApiFailure>(
      {
        ok: false,
        error: {
          message: error.message,
          details: error.details
        }
      },
      { status: error.statusCode }
    );
  }

  console.error("Unexpected API error", error);
  const devMessage =
    process.env.NODE_ENV !== "production" && error instanceof Error
      ? error.message
      : "Unexpected server error.";

  return NextResponse.json<ApiFailure>(
    {
      ok: false,
      error: {
        message: devMessage
      }
    },
    { status: 500 }
  );
}

export async function parseJsonBody<TSchema extends ZodSchema>(
  request: Request,
  schema: TSchema
): Promise<z.output<TSchema>> {
  const body = await request.json();
  return schema.parse(body);
}

export function requireSession(session: CurrentSession | null): CurrentSession {
  if (!session) {
    throw new AppError("Authentication required.", 401);
  }

  return session;
}
