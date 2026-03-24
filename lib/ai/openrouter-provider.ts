import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { AIModelRouteConfig } from "@/types/domain";
import { ZodSchema } from "zod";

type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface OpenRouterChatRequest {
  route: AIModelRouteConfig;
  messages: ChatMessage[];
  responseFormat?: { type: "json_object" };
  preferDemoModel?: boolean;
  workspaceHeaders?: Record<string, string>;
}

export interface AIUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface OpenRouterResult {
  id: string;
  model: string;
  content: string;
  usage?: AIUsage;
  raw: unknown;
}

interface OpenRouterMessageResponse {
  id: string;
  model: string;
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    message?: string;
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractContent(payload: OpenRouterMessageResponse): string {
  return payload.choices?.[0]?.message?.content?.trim() ?? "";
}

function extractJsonCandidate(content: string) {
  const trimmed = content.trim();
  if (!trimmed) {
    return "";
  }

  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return trimmed.slice(start, end + 1);
  }

  return trimmed;
}

function getAttemptModels(route: AIModelRouteConfig, preferDemoModel: boolean) {
  const ordered = [
    preferDemoModel ? route.demoModel : undefined,
    route.primaryModel,
    route.fallbackModel
  ].filter((value): value is string => Boolean(value));

  return Array.from(new Set(ordered));
}

export class OpenRouterProvider {
  constructor(
    private readonly config = {
      baseUrl: env.OPENROUTER_BASE_URL,
      apiKey: env.OPENROUTER_API_KEY,
      appName: env.OPENROUTER_APP_NAME,
      httpReferer: env.OPENROUTER_HTTP_REFERER
    }
  ) {}

  async chat(request: OpenRouterChatRequest): Promise<OpenRouterResult> {
    if (!this.config.apiKey) {
      throw new AppError("OPENROUTER_API_KEY is missing.", 500);
    }

    const models = getAttemptModels(request.route, Boolean(request.preferDemoModel));
    let lastError: unknown;

    for (const model of models) {
      try {
        return await this.executeChatAttempt(model, request);
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError instanceof Error
      ? lastError
      : new AppError("OpenRouter request failed after all model fallbacks.");
  }

  async chatJson<T>(request: OpenRouterChatRequest): Promise<{ result: T; meta: OpenRouterResult }> {
    const meta = await this.chat({
      ...request,
      responseFormat: { type: "json_object" }
    });

    try {
      return {
        result: JSON.parse(extractJsonCandidate(meta.content)) as T,
        meta
      };
    } catch (error) {
      throw new AppError("Model returned invalid JSON.", 502, {
        content: meta.content,
        cause: error instanceof Error ? error.message : "unknown"
      });
    }
  }

  async chatSchema<T>(
    request: OpenRouterChatRequest,
    schema: ZodSchema<T>
  ): Promise<{ result: T; meta: OpenRouterResult }> {
    const firstAttempt = await this.chat({
      ...request,
      responseFormat: { type: "json_object" }
    });

    try {
      return {
        result: schema.parse(JSON.parse(extractJsonCandidate(firstAttempt.content))),
        meta: firstAttempt
      };
    } catch {
      const repair = await this.chat({
        ...request,
        responseFormat: { type: "json_object" },
        messages: [
          {
            role: "system",
            content:
              "Repair malformed JSON into valid JSON only. Preserve meaning. Do not add commentary."
          },
          {
            role: "user",
            content: firstAttempt.content
          }
        ]
      });

      try {
        return {
          result: schema.parse(JSON.parse(extractJsonCandidate(repair.content))),
          meta: repair
        };
      } catch (error) {
        throw new AppError("Model returned invalid structured JSON after repair.", 502, {
          content: repair.content,
          cause: error instanceof Error ? error.message : "unknown"
        });
      }
    }
  }

  private async executeChatAttempt(
    model: string,
    request: OpenRouterChatRequest
  ): Promise<OpenRouterResult> {
    const endpoint = `${this.config.baseUrl}/chat/completions`;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), request.route.timeoutMs);

      try {
        const response = await fetch(endpoint, {
          method: "POST",
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${this.config.apiKey}`,
            "Content-Type": "application/json",
            "X-Title": this.config.appName,
            ...(this.config.httpReferer ? { "HTTP-Referer": this.config.httpReferer } : {}),
            ...request.route.headers,
            ...request.workspaceHeaders
          },
          body: JSON.stringify({
            model,
            messages: request.messages,
            temperature: request.route.temperature,
            max_tokens: request.route.maxTokens,
            response_format: request.responseFormat
          })
        });

        const payload = (await response.json()) as OpenRouterMessageResponse;

        if (response.ok) {
          return {
            id: payload.id,
            model: payload.model,
            content: extractContent(payload),
            usage: {
              promptTokens: payload.usage?.prompt_tokens,
              completionTokens: payload.usage?.completion_tokens,
              totalTokens: payload.usage?.total_tokens
            },
            raw: payload
          };
        }

        const isRetryable = response.status === 429 || response.status >= 500;
        if (!isRetryable || attempt === 2) {
          throw new AppError(payload.error?.message ?? "OpenRouter request failed.", response.status, {
            model,
            payload
          });
        }

        await sleep((attempt + 1) * 750);
      } finally {
        clearTimeout(timeout);
      }
    }

    throw new AppError("OpenRouter request exhausted retry budget.", 502, { model });
  }
}
