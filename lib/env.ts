import { z } from "zod";

function emptyStringToUndefined(value: unknown) {
  return typeof value === "string" && value.trim() === "" ? undefined : value;
}

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z
    .string()
    .default("postgresql://postgres:postgres@localhost:5432/supreme_ai"),
  OPENROUTER_API_KEY: z.preprocess(emptyStringToUndefined, z.string().optional()),
  OPENROUTER_BASE_URL: z.string().url().default("https://openrouter.ai/api/v1"),
  OPENROUTER_APP_NAME: z.string().default("Supreme AI"),
  OPENROUTER_HTTP_REFERER: z.preprocess(emptyStringToUndefined, z.string().url().optional()),
  DEMO_WORKSPACE_SLUG: z.string().default("supreme-ai-demo"),
  DEMO_FREE_MODEL: z.string().default("openrouter/free"),
  DEMO_AUTH_BYPASS: z.enum(["true", "false"]).default("false"),
  GMAIL_CLIENT_ID: z.preprocess(emptyStringToUndefined, z.string().optional()),
  GMAIL_CLIENT_SECRET: z.preprocess(emptyStringToUndefined, z.string().optional()),
  GMAIL_REDIRECT_URI: z.preprocess(emptyStringToUndefined, z.string().url().optional()),
  GMAIL_APP_EMAIL: z.preprocess(emptyStringToUndefined, z.string().email().optional()),
  GMAIL_APP_PASSWORD: z.preprocess(emptyStringToUndefined, z.string().optional()),
  GMAIL_IMAP_HOST: z.string().default("imap.gmail.com"),
  GMAIL_IMAP_PORT: z.coerce.number().int().positive().default(993),
  BACKGROUND_EMAIL_SYNC_ENABLED: z.enum(["true", "false"]).default("true"),
  BACKGROUND_EMAIL_SYNC_INTERVAL_MS: z.coerce.number().int().positive().default(120000),
  LOCAL_STORAGE_ROOT: z.string().default("./data"),
  MAX_UPLOAD_SIZE_BYTES: z.coerce.number().int().positive().default(10485760),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379")
});

export const env = envSchema.parse({
  NODE_ENV: process.env.NODE_ENV,
  DATABASE_URL: process.env.DATABASE_URL,
  OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
  OPENROUTER_BASE_URL: process.env.OPENROUTER_BASE_URL,
  OPENROUTER_APP_NAME: process.env.OPENROUTER_APP_NAME,
  OPENROUTER_HTTP_REFERER: process.env.OPENROUTER_HTTP_REFERER,
  DEMO_WORKSPACE_SLUG: process.env.DEMO_WORKSPACE_SLUG,
  DEMO_FREE_MODEL: process.env.DEMO_FREE_MODEL,
  DEMO_AUTH_BYPASS: process.env.DEMO_AUTH_BYPASS,
  GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID,
  GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET,
  GMAIL_REDIRECT_URI: process.env.GMAIL_REDIRECT_URI,
  GMAIL_APP_EMAIL: process.env.GMAIL_APP_EMAIL,
  GMAIL_APP_PASSWORD: process.env.GMAIL_APP_PASSWORD,
  GMAIL_IMAP_HOST: process.env.GMAIL_IMAP_HOST,
  GMAIL_IMAP_PORT: process.env.GMAIL_IMAP_PORT,
  BACKGROUND_EMAIL_SYNC_ENABLED: process.env.BACKGROUND_EMAIL_SYNC_ENABLED,
  BACKGROUND_EMAIL_SYNC_INTERVAL_MS: process.env.BACKGROUND_EMAIL_SYNC_INTERVAL_MS,
  LOCAL_STORAGE_ROOT: process.env.LOCAL_STORAGE_ROOT,
  MAX_UPLOAD_SIZE_BYTES: process.env.MAX_UPLOAD_SIZE_BYTES,
  REDIS_URL: process.env.REDIS_URL
});
