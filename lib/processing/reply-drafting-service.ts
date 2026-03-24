import { resolveModelRoute } from "@/lib/ai/model-routing-service";
import { OpenRouterProvider } from "@/lib/ai/openrouter-provider";
import { replyDrafterPrompt } from "@/prompts/reply-drafter";
import { EmailContentRecord } from "@/types/domain";

function heuristicDraft(input: {
  email: EmailContentRecord;
  threadSummary?: string;
  knowledgeItems: Array<{
    title: string;
    excerpt: string;
  }>;
}) {
  const subject = input.email.envelope.subject
    ? `Re: ${input.email.envelope.subject}`
    : "Re: your request";
  const snippets = input.knowledgeItems.slice(0, 2).map((item) => `- ${item.title}: ${item.excerpt}`);
  const bodyText = [
    "Hello,",
    "",
    input.threadSummary ? `Thread context: ${input.threadSummary}` : undefined,
    input.threadSummary ? "" : undefined,
    "Thank you for your email. I reviewed the available company information and prepared the following response draft:",
    snippets.length > 0 ? snippets.join("\n") : "We are reviewing the details and will follow up shortly.",
    "",
    "Please let me know if you would like any additional details.",
    "",
    "Best regards,"
  ].join("\n");

  return {
    subject,
    bodyText,
    tone: "professional",
    confidence: 0.71,
    citationsUsed: input.knowledgeItems.map((item) => item.title)
  };
}

export async function draftReply(input: {
  workspaceId: string;
  email: EmailContentRecord;
  threadSummary?: string;
  knowledgeItems: Array<{
    title: string;
    excerpt: string;
  }>;
}) {
  if (!process.env.OPENROUTER_API_KEY) {
    return heuristicDraft(input);
  }

  const provider = new OpenRouterProvider();

  try {
    const route = await resolveModelRoute(input.workspaceId, "DRAFTING");
    const { result } = await provider.chatJson<{
      subject: string;
      bodyText: string;
      tone: string;
      confidence: number;
      citationsUsed: string[];
    }>({
      route,
      preferDemoModel: true,
      messages: [
        {
          role: "system",
          content: replyDrafterPrompt.system
        },
        {
          role: "user",
          content: replyDrafterPrompt.buildUserPrompt({
            originalEmail: `${input.email.envelope.subject ?? ""}\n${input.email.bodyText ?? ""}`,
            threadContext: input.threadSummary ?? "No prior thread context.",
            answerSources: input.knowledgeItems
              .map((item) => `${item.title}\n${item.excerpt}`)
              .join("\n\n")
          })
        }
      ]
    });

    return result;
  } catch {
    return heuristicDraft(input);
  }
}
