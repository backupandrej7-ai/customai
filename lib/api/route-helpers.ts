import { NextResponse } from "next/server";
import { z, ZodError, ZodSchema } from "zod";
import { CurrentSession } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";

function formatZodErrorForClient(error: ZodError): string {
  const parts = error.issues.map((issue) => {
    const field = issue.path[0];
    if (field === "email") {
      if (issue.code === "invalid_string" && issue.validation === "email") {
        return "Enter a valid email address.";
      }
      if (issue.code === "too_small" || issue.code === "invalid_type") {
        return "Email is required.";
      }
    }
    if (field === "password") {
      if (issue.code === "too_small" || issue.code === "invalid_type") {
        return "Password is required.";
      }
    }
    return issue.message;
  });
  return [...new Set(parts)].join(" ");
}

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

  if (error instanceof ZodError) {
    return NextResponse.json<ApiFailure>(
      {
        ok: false,
        error: {
          message: formatZodErrorForClient(error),
          details: error.flatten()
        }
      },
      { status: 400 }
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
