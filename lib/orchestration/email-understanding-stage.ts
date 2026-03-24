import { resolveModelRoute } from "@/lib/ai/model-routing-service";
import { OpenRouterProvider } from "@/lib/ai/openrouter-provider";
import { emailUnderstandingSchema } from "@/lib/orchestration/schema";
import { emailUnderstandingPrompt } from "@/prompts/email-understanding";
import { EmailUnderstandingRecord, NormalizedEmailRecord } from "@/types/orchestration";

function heuristicEmailUnderstanding(email: NormalizedEmailRecord): EmailUnderstandingRecord {
  const text = `${email.subject}\n${email.bodyText}\n${email.attachments
    .map((attachment) => attachment.extractedText)
    .join("\n")}`.toLowerCase();
  const sender = email.fromAddress.toLowerCase();
  const isVip = email.labels.some((label) => label.toLowerCase().includes("vip")) || text.includes("vip");
  const complaintDetected = /complaint|disappointed|unacceptable|angry|frustrated/i.test(text);
  const urgent = /urgent|asap|immediately|today|deadline/i.test(text);
  const followUpDetected =
    email.threadContext.length > 0 &&
    (/\bfollow(?:ing)? up\b|\bchecking in\b|\bany update\b/i.test(text) ||
      email.subject.toLowerCase().startsWith("re:"));

  let primaryIntent = "general_inquiry";
  let businessDomain = "other";
  let requestedAction = "review and respond";

  if (/invoice|billing|payment/i.test(text)) {
    primaryIntent = "invoice_review";
    businessDomain = "finance";
    requestedAction = "review invoice";
  } else if (/contract|renewal|expiry|expiration/i.test(text)) {
    primaryIntent = "contract_review";
    businessDomain = "contracts";
    requestedAction = "check contract expiry";
  } else if (/quote|pricing|price matrix/i.test(text)) {
    primaryIntent = "quote_request";
    businessDomain = "sales";
    requestedAction = "prepare quote";
  } else if (/shipping|battery|restriction|policy/i.test(text)) {
    primaryIntent = "shipping_policy_question";
    businessDomain = "shipping";
    requestedAction = "answer policy question";
  } else if (complaintDetected) {
    primaryIntent = "complaint";
    businessDomain = "support";
    requestedAction = "escalate complaint";
  } else if (email.attachments.some((attachment) => attachment.documentType === "spreadsheet")) {
    primaryIntent = "spreadsheet_review";
    businessDomain = "other";
    requestedAction = "summarize spreadsheet findings";
  }

  return {
    summary: `${email.subject} from ${email.fromAddress}. ${requestedAction}.`,
    primaryIntent,
    secondaryIntents: [
      ...(isVip ? ["vip_customer"] : []),
      ...(followUpDetected ? ["follow_up"] : [])
    ],
    businessDomain,
    customerType: isVip ? "vip" : sender.endsWith(".example") ? "internal" : "external",
    requestedAction,
    urgency: urgent ? (complaintDetected || isVip ? "critical" : "high") : "medium",
    sentiment: complaintDetected ? "negative" : "neutral",
    complaintDetected,
    confidence: 0.78,
    reasons: [
      primaryIntent.replace(/_/g, " "),
      followUpDetected ? "Follow-up context detected." : "No follow-up context detected.",
      isVip ? "VIP signal detected." : "No VIP signal detected.",
      complaintDetected ? "Negative service language detected." : "No complaint language detected."
    ]
  };
}

export async function understandNormalizedEmail(
  workspaceId: string,
  email: NormalizedEmailRecord
): Promise<EmailUnderstandingRecord> {
  if (!process.env.OPENROUTER_API_KEY) {
    return heuristicEmailUnderstanding(email);
  }

  const provider = new OpenRouterProvider();

  try {
    const route = await resolveModelRoute(workspaceId, "CLASSIFICATION");
    const { result } = await provider.chatSchema(
      {
        route,
        preferDemoModel: true,
        messages: [
          { role: "system", content: emailUnderstandingPrompt.system },
          {
            role: "user",
            content: emailUnderstandingPrompt.buildUserPrompt({
              subject: email.subject,
              sender: email.fromAddress,
              recipients: email.toAddresses,
              labels: email.labels,
              bodyText: email.bodyText,
              attachmentNames: email.attachments.map((attachment) => attachment.filename),
              threadSummary:
                email.threadContext.length > 0
                  ? email.threadContext
                      .map((item) => `${item.fromAddress}: ${item.snippet ?? item.subject ?? ""}`)
                      .join("\n")
                  : "No prior thread context."
            })
          }
        ]
      },
      emailUnderstandingSchema
    );

    return {
      ...result,
      complaintDetected: result.complaintDetected ?? false,
      secondaryIntents: result.secondaryIntents ?? [],
      customerType: result.customerType ?? "unknown",
      requestedAction: result.requestedAction ?? "review",
      reasons: result.reasons ?? []
    };
  } catch {
    return heuristicEmailUnderstanding(email);
  }
}
