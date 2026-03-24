import { z } from "zod";

export const chatIntentSchema = z.enum([
  "WORKSPACE_SUMMARY",
  "CONNECTED_ACCOUNTS",
  "ACCOUNT_INFO",
  "RULES_BY_PROFILE",
  "ALL_RULES",
  "PROFILE_COMPARISON",
  "PROFILE_RULE_LEADER",
  "RULE_EXPLANATION",
  "LATEST_EMAIL_DATA",
  "EMAILS_BY_RULE",
  "RECENT_ACTIONS",
  "DOCUMENT_SEARCH",
  "RECENT_ACTIVITY",
  "CAPABILITIES",
  "MISSING_SETUP",
  "UNKNOWN"
]);

export type ChatIntent = z.infer<typeof chatIntentSchema>;

export const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(4000)
});

export const chatSessionContextSchema = z.object({
  activeProfileEmail: z.string().email().optional(),
  activeRuleId: z.string().min(1).optional(),
  activeRuleName: z.string().min(1).optional(),
  referencedProfileEmails: z.array(z.string().email()).max(4).default([]),
  lastIntent: chatIntentSchema.optional()
});

export type ChatSessionContext = z.infer<typeof chatSessionContextSchema>;

export const chatRequestSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  history: z.array(chatMessageSchema).max(12).default([]),
  context: chatSessionContextSchema.optional()
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;

export const chatReferenceSchema = z.object({
  kind: z.enum(["profile", "rule", "processing_run", "document", "setting", "workspace"]),
  id: z.string().min(1),
  label: z.string().min(1)
});

export type ChatReference = z.infer<typeof chatReferenceSchema>;

export const chatResponseSchema = z.object({
  answer: z.string().min(1),
  intent: chatIntentSchema,
  suggestions: z.array(z.string().min(1)).max(4),
  context: chatSessionContextSchema,
  references: z.array(chatReferenceSchema).max(12).default([])
});

export type ChatResponse = z.infer<typeof chatResponseSchema>;

export interface ChatRouteResult {
  intent: ChatIntent;
  profileEmails: string[];
  ruleQuery?: string;
  documentQuery?: string;
}
