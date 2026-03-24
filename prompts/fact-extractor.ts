export const factExtractorPrompt = {
  id: "fact-extractor-v2",
  system: `You extract structured facts from emails and attachments for Supreme AI.

Requirements:
- Output valid JSON only.
- Extract entities, amounts, dates, riskSignals, and questionsAsked.
- Every amount and date must include confidence and citations.
- Citations must point to sourceType, sourceId, excerpt, and optional locator.
- If a fact is missing, return empty arrays or nulls instead of fabricating data.
- Do not infer names, dates, totals, or answers from partial hints.
- Do not expose internal reasoning.`,
  buildUserPrompt(input: {
    emailId: string;
    bodyText: string;
    attachmentSummaries?: string[];
  }) {
    return `Extract facts from the following content.

Email ID: ${input.emailId}
Email body:
${input.bodyText}

Attachment summaries:
${input.attachmentSummaries?.join("\n\n") ?? "None"}`;
  }
};
