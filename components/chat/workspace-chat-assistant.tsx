"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bot,
  LoaderCircle,
  MessageSquareText,
  SendHorizonal,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import type { ChatResponse, ChatSessionContext } from "@/lib/chat/schema";
import { cn } from "@/lib/ui";

const storageKey = "supreme-ai-chat-session-v1";

const defaultSuggestions = [
  "Rules by profile",
  "Connected accounts",
  "Latest email data",
  "Recent actions",
  "Workspace summary"
];

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

function createMessage(role: ChatMessage["role"], content: string): ChatMessage {
  return {
    id: crypto.randomUUID(),
    role,
    content
  };
}

function parseStoredState(raw: string | null) {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as {
      messages?: ChatMessage[];
      context?: ChatSessionContext;
      suggestions?: string[];
    };

    return {
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      context: parsed.context ?? {},
      suggestions:
        Array.isArray(parsed.suggestions) && parsed.suggestions.length > 0
          ? parsed.suggestions
          : defaultSuggestions
    };
  } catch {
    return null;
  }
}

export function WorkspaceChatAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(false);
  const [context, setContext] = useState<ChatSessionContext>({ referencedProfileEmails: [] });
  const [suggestions, setSuggestions] = useState<string[]>(defaultSuggestions);
  const [error, setError] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const stored = parseStoredState(window.sessionStorage.getItem(storageKey));
    if (stored) {
      setMessages(stored.messages);
      setContext({
        referencedProfileEmails: [],
        ...stored.context
      });
      setSuggestions(stored.suggestions);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) {
      return;
    }

    window.sessionStorage.setItem(
      storageKey,
      JSON.stringify({
        messages,
        context,
        suggestions
      })
    );
  }, [context, hydrated, messages, suggestions]);

  useEffect(() => {
    if (!open || !viewportRef.current) {
      return;
    }

    viewportRef.current.scrollTop = viewportRef.current.scrollHeight;
  }, [loading, messages, open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const timeout = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 80);

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.clearTimeout(timeout);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const visibleSuggestions = useMemo(
    () => (suggestions.length > 0 ? suggestions : defaultSuggestions).slice(0, 4),
    [suggestions]
  );

  async function submitQuestion(question: string) {
    const trimmed = question.trim();
    if (!trimmed || loading) {
      return;
    }

    const nextMessages = [...messages, createMessage("user", trimmed)];
    setMessages(nextMessages);
    setDraft("");
    setLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          message: trimmed,
          history: nextMessages.slice(-8).map((message) => ({
            role: message.role,
            content: message.content
          })),
          context
        })
      });
      const payload = (await response.json()) as
        | {
            ok: true;
            data: ChatResponse;
          }
        | {
            ok: false;
            error?: {
              message?: string;
            };
          };

      if (!response.ok || !payload.ok) {
        throw new Error(
          payload.ok ? "Unexpected server response." : payload.error?.message ?? "Chat request failed."
        );
      }

      setMessages((current) => [...current, createMessage("assistant", payload.data.answer)]);
      setContext(payload.data.context);
      setSuggestions(payload.data.suggestions);
    } catch (fetchError) {
      const message = fetchError instanceof Error ? fetchError.message : "I couldn't answer that right now.";
      setError(message);
      setMessages((current) => [
        ...current,
        createMessage("assistant", `I couldn't complete that request: ${message}`)
      ]);
    } finally {
      setLoading(false);
    }
  }

  function clearConversation() {
    setMessages([]);
    setContext({ referencedProfileEmails: [] });
    setSuggestions(defaultSuggestions);
    setError(null);
    window.sessionStorage.removeItem(storageKey);
  }

  return (
    <>
      <div className="fixed bottom-5 right-5 z-40 flex items-center gap-3">
        <Button
          type="button"
          size="lg"
          className="rounded-full px-5 shadow-[0_22px_40px_-20px_rgba(22,32,51,0.58)]"
          onClick={() => setOpen(true)}
        >
          <Sparkles className="h-4 w-4" />
          Assistant
        </Button>
      </div>

      {open ? (
        <div
          className="fixed inset-0 z-50 bg-[radial-gradient(circle_at_top_right,rgba(118,171,174,0.16),transparent_32%),linear-gradient(180deg,rgba(34,40,49,0.5),rgba(49,54,63,0.42))] backdrop-blur-[6px]"
          onClick={() => setOpen(false)}
        >
          <Card
            className="absolute inset-3 flex min-h-0 flex-col overflow-hidden rounded-[28px] border border-slate-200/90 bg-[linear-gradient(180deg,rgba(255,255,255,0.98),rgba(248,250,252,0.96))] shadow-[0_36px_100px_-42px_rgba(15,23,42,0.52)] sm:inset-4 lg:bottom-6 lg:right-6 lg:left-auto lg:top-6 lg:w-[min(620px,calc(100vw-3rem))] dark:border-aqua/25 dark:bg-[linear-gradient(180deg,rgba(49,54,63,0.98),rgba(34,40,49,0.98))]"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Supreme AI Assistant"
          >
            <div className="border-b border-slate-200/85 bg-[linear-gradient(135deg,rgba(22,32,51,0.98),rgba(30,41,59,0.94))] px-4 py-3.5 text-white dark:border-aqua/25 dark:bg-[linear-gradient(135deg,rgba(49,54,63,0.98),rgba(34,40,49,0.98))] sm:px-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10">
                    <Bot className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-semibold text-white dark:text-frost">Supreme AI Assistant</h2>
                    <p className="truncate text-[11px] leading-4 text-white/55 dark:text-frost/45">
                      Answers use this workspace only - rules, inboxes, and email data.
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={clearConversation}
                    aria-label="Clear chat"
                    className="h-8 w-8 bg-white/8 text-white hover:bg-white/14 hover:text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setOpen(false)}
                    aria-label="Close chat"
                    className="h-8 w-8 bg-white/8 text-white hover:bg-white/14 hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {visibleSuggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="rounded-full border border-white/12 bg-white/[0.07] px-2.5 py-1 text-[11px] font-medium text-white/88 transition hover:border-white/22 hover:bg-white/12 disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={() => {
                      void submitQuestion(suggestion);
                    }}
                    disabled={loading}
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto]">
              <div
                ref={viewportRef}
                className="min-h-0 space-y-4 overflow-y-auto bg-[linear-gradient(180deg,rgba(248,250,252,0.86),rgba(255,255,255,0.98))] px-4 py-3 sm:px-5 sm:py-4 dark:bg-[linear-gradient(180deg,rgba(49,54,63,0.35),rgba(34,40,49,0.92))]"
              >
                {messages.length === 0 ? (
                  <div className="flex gap-2.5 rounded-2xl border border-slate-200/70 bg-white/70 px-3.5 py-2.5 dark:border-aqua/15 dark:bg-void/50">
                    <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-aqua/50" />
                    <p className="text-[12px] leading-5 text-slate-600 dark:text-frost/65">
                      Type a question or tap a shortcut above. Examples: which inboxes are connected, latest processed
                      email, or rules for a specific address.
                    </p>
                  </div>
                ) : (
                  messages.map((message) =>
                    message.role === "user" ? (
                      <div key={message.id} className="flex flex-col items-end gap-1">
                        <span className="px-0.5 text-[11px] font-medium text-slate-500 dark:text-frost/45">
                          You
                        </span>
                        <div
                          className={cn(
                            "max-w-[min(100%,85%)] rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-sm",
                            "bg-[#162033] text-white dark:bg-aqua dark:text-void dark:shadow-[0_4px_16px_-4px_rgba(118,171,174,0.35)]"
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words">{message.content}</p>
                        </div>
                      </div>
                    ) : (
                      <div key={message.id} className="flex max-w-[min(100%,36rem)] flex-col items-start gap-1">
                        <span className="px-0.5 text-[11px] font-medium text-slate-500 dark:text-frost/45">
                          Assistant
                        </span>
                        <div
                          className={cn(
                            "w-full rounded-2xl border border-slate-200/85 bg-white/96 px-3.5 py-2.5 text-sm leading-relaxed text-slate-700 shadow-sm",
                            "dark:border-aqua/20 dark:bg-panel/85 dark:text-frost/95"
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words">{message.content}</p>
                        </div>
                      </div>
                    )
                  )
                )}

                {loading ? (
                  <div className="flex max-w-[min(100%,36rem)] flex-col items-start gap-1">
                    <span className="px-0.5 text-[11px] font-medium text-slate-500 dark:text-frost/45">Assistant</span>
                    <div className="inline-flex w-full items-center gap-2 rounded-2xl border border-slate-200/85 bg-white/96 px-3.5 py-2.5 text-sm text-slate-600 dark:border-aqua/20 dark:bg-panel/85 dark:text-frost/75">
                      <LoaderCircle className="h-4 w-4 shrink-0 animate-spin" />
                      Thinking through your workspace data...
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="border-t border-slate-200/85 bg-white/92 px-4 py-3 dark:border-aqua/20 dark:bg-panel sm:px-5">
                <form
                  className="flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitQuestion(draft);
                  }}
                >
                  <Textarea
                    ref={textareaRef}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey) {
                        event.preventDefault();
                        void submitQuestion(draft);
                      }
                    }}
                    placeholder="Message..."
                    rows={2}
                    className="min-h-[4.5rem] max-h-[min(12rem,35vh)] resize-y rounded-2xl py-2.5 text-sm leading-6"
                  />
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                    <p className="order-2 text-[11px] leading-4 text-slate-500 sm:order-1 dark:text-frost/45">
                      <kbd className="rounded border border-slate-300/80 bg-slate-100 px-1 py-px font-mono text-[10px] text-slate-600 dark:border-aqua/25 dark:bg-void/80 dark:text-frost/70">
                        Enter
                      </kbd>{" "}
                      send |{" "}
                      <kbd className="rounded border border-slate-300/80 bg-slate-100 px-1 py-px font-mono text-[10px] text-slate-600 dark:border-aqua/25 dark:bg-void/80 dark:text-frost/70">
                        Shift+Enter
                      </kbd>{" "}
                      new line
                    </p>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={loading || !draft.trim()}
                      className="order-1 w-full shrink-0 sm:order-2 sm:w-auto"
                    >
                      <SendHorizonal className="h-3.5 w-3.5" />
                      Send
                    </Button>
                  </div>
                  {error ? <p className="text-[11px] text-rose-600 dark:text-rose-300">{error}</p> : null}
                </form>
              </div>
            </div>
          </Card>
        </div>
      ) : null}
    </>
  );
}
