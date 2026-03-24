import { z } from "zod";
import { resolveModelRoute } from "@/lib/ai/model-routing-service";
import { OpenRouterProvider } from "@/lib/ai/openrouter-provider";
import { EmailContentRecord, EmailIntentResult, ExtractedEmailFacts } from "@/types/domain";
import { emailClassifierPrompt } from "@/prompts/email-classifier";
import { factExtractorPrompt } from "@/prompts/fact-extractor";
import { parseFlexibleDate, toIsoDate } from "@/lib/utils/dates";

const emailIntentSchema = z.object({
  primaryIntent: z.string(),
  secondaryIntents: z.array(z.string()).default([]),
  tone: z.enum(["positive", "neutral", "negative", "urgent"]),
  businessDomain: z.enum([
    "finance",
    "contracts",
    "sales",
    "support",
    "shipping",
    "legal",
    "other"
  ]),
  confidence: z.number().min(0).max(1),
  reasons: z.array(z.string()).default([])
});

const factsSchema = z.object({
  entities: z.record(z.array(z.string())).default({}),
  amounts: z
    .array(
      z.object({
        currency: z.string(),
        value: z.number(),
        confidence: z.number().min(0).max(1),
        citations: z.array(
          z.object({
            sourceType: z.enum(["email_body", "attachment", "knowledge_base", "metadata"]),
            sourceId: z.string(),
            excerpt: z.string(),
            locator: z
              .object({
                page: z.number().optional(),
                sheet: z.string().optional(),
                row: z.number().optional(),
                column: z.string().optional()
              })
              .optional()
          })
        )
      })
    )
    .default([]),
  dates: z
    .array(
      z.object({
        label: z.string(),
        isoDate: z.string(),
        confidence: z.number().min(0).max(1),
        citations: z.array(
          z.object({
            sourceType: z.enum(["email_body", "attachment", "knowledge_base", "metadata"]),
            sourceId: z.string(),
            excerpt: z.string(),
            locator: z
              .object({
                page: z.number().optional(),
                sheet: z.string().optional(),
                row: z.number().optional(),
                column: z.string().optional()
              })
              .optional()
          })
        )
      })
    )
    .default([]),
  riskSignals: z.array(z.string()).default([]),
  questionsAsked: z.array(z.string()).default([])
});

function heuristicIntent(email: EmailContentRecord): EmailIntentResult {
  const attachmentText = email.attachments.map((attachment) => attachment.extractedText ?? "").join("\n");
  const text = `${email.envelope.subject ?? ""}\n${email.bodyText ?? ""}\n${attachmentText}`.toLowerCase();

  if (text.includes("invoice")) {
    return {
      primaryIntent: "invoice_review",
      secondaryIntents: ["finance"],
      tone: "neutral",
      businessDomain: "finance",
      confidence: 0.85,
      reasons: ["Email references invoice-related content."]
    };
  }

  if (text.includes("quote") || text.includes("pricing")) {
    return {
      primaryIntent: "quote_request",
      secondaryIntents: ["pricing_lookup"],
      tone: "neutral",
      businessDomain: "sales",
      confidence: 0.84,
      reasons: ["Email asks for quote or pricing information."]
    };
  }

  if (text.includes("complaint") || text.includes("disappointed") || text.includes("unacceptable")) {
    return {
      primaryIntent: "complaint",
      secondaryIntents: ["escalation"],
      tone: "negative",
      businessDomain: "support",
      confidence: 0.82,
      reasons: ["Negative service language detected."]
    };
  }

  if (text.includes("contract") || text.includes("expiry") || text.includes("expiration")) {
    return {
      primaryIntent: "contract_review",
      secondaryIntents: ["deadline_tracking"],
      tone: "neutral",
      businessDomain: "contracts",
      confidence: 0.8,
      reasons: ["Contract or expiry terminology detected."]
    };
  }

  if (text.includes("shipping") || text.includes("battery") || text.includes("customs")) {
    return {
      primaryIntent: "shipping_policy_question",
      secondaryIntents: ["knowledge_lookup"],
      tone: "neutral",
      businessDomain: "shipping",
      confidence: 0.78,
      reasons: ["Shipping or restrictions terminology detected."]
    };
  }

  return {
    primaryIntent: "general_inquiry",
    secondaryIntents: [],
    tone: "neutral",
    businessDomain: "other",
    confidence: 0.55,
    reasons: ["No dominant specialist intent detected."]
  };
}

function heuristicFacts(email: EmailContentRecord): ExtractedEmailFacts {
  const attachmentText = email.attachments.map((attachment) => attachment.extractedText ?? "").join("\n");
  const text = `${email.envelope.subject ?? ""}\n${email.bodyText ?? ""}\n${attachmentText}`;
  const amountMatches = Array.from(
    text.matchAll(
      /\b(?:EUR|USD)\s?(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s?(EUR|USD|euros?|dollars?)\b|€\s?(\d+(?:[.,]\d+)?)|\$\s?(\d+(?:[.,]\d+)?)/gi
    )
  );
  const amounts = amountMatches.map((match) => {
    const currency = /EUR|€|euro/i.test(match[0]) ? "EUR" : "USD";
    const value = Number(
      (match[1] ?? match[2] ?? match[4] ?? match[5] ?? "0").replace(",", ".")
    );

    return {
      currency,
      value,
      confidence: 0.88,
      citations: [
        {
          sourceType: "email_body" as const,
          sourceId: email.envelope.id,
          excerpt: match[0]
        }
      ]
    };
  });

  const dates = Array.from(
    text.matchAll(
      /\b(\d{4}-\d{2}-\d{2}|\d{1,2}[./]\d{1,2}[./]\d{4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4})\b/gi
    )
  )
    .map((match) => {
      const rawDate = match[1];
      if (!rawDate) {
        return null;
      }

      const parsed = parseFlexibleDate(rawDate);
      if (!parsed) {
        return null;
      }

      return {
        label: "detected_date",
        isoDate: toIsoDate(parsed),
        confidence: 0.76,
        citations: [
          {
            sourceType: "email_body" as const,
            sourceId: email.envelope.id,
            excerpt: rawDate
          }
        ]
      };
    })
    .filter((value): value is NonNullable<typeof value> => Boolean(value));

  const entities: Record<string, string[]> = {};
  if (/vip/i.test(text) || /priority customer/i.test(text)) {
    entities.clientTier = ["VIP"];
  }

  const riskSignals = [
    /complaint|disappointed|unacceptable|angry/i.test(text) ? "negative-tone" : null,
    /urgent|asap|immediately/i.test(text) ? "urgency" : null
  ].filter((value): value is string => Boolean(value));

  const questionsAsked = text
    .split(/\?/g)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 6)
    .map((segment) => `${segment}?`);

  return {
    entities,
    amounts,
    dates,
    riskSignals,
    questionsAsked
  };
}

export async function understandEmail(
  workspaceId: string,
  email: EmailContentRecord
): Promise<{
  intent: EmailIntentResult;
  facts: ExtractedEmailFacts;
}> {
  const provider = new OpenRouterProvider();

  if (process.env.OPENROUTER_API_KEY) {
    try {
      const classificationRoute = await resolveModelRoute(workspaceId, "CLASSIFICATION");
      const extractionRoute = await resolveModelRoute(workspaceId, "FACT_EXTRACTION");

      const [intentResult, factResult] = await Promise.all([
        provider.chatJson<z.infer<typeof emailIntentSchema>>({
          route: classificationRoute,
          preferDemoModel: true,
          messages: [
            { role: "system", content: emailClassifierPrompt.system },
            {
              role: "user",
              content: emailClassifierPrompt.buildUserPrompt({
                subject: email.envelope.subject,
                sender: email.envelope.from.email,
                bodyText: email.bodyText ?? "",
                labels: email.envelope.labels
              })
            }
          ]
        }),
        provider.chatJson<z.infer<typeof factsSchema>>({
          route: extractionRoute,
          preferDemoModel: true,
          messages: [
            { role: "system", content: factExtractorPrompt.system },
            {
              role: "user",
              content: factExtractorPrompt.buildUserPrompt({
                emailId: email.envelope.id,
                bodyText: email.bodyText ?? "",
                attachmentSummaries: email.attachments.map(
                  (attachment) =>
                    `${attachment.filename}\n${attachment.extractedText ?? ""}`.trim()
                )
              })
            }
          ]
        })
      ]);

      return {
        intent: emailIntentSchema.parse(intentResult.result),
        facts: factsSchema.parse(factResult.result)
      };
    } catch {
      // Fall back to heuristics.
    }
  }

  return {
    intent: heuristicIntent(email),
    facts: heuristicFacts(email)
  };
}
