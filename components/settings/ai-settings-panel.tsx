"use client";

import { useState, useTransition } from "react";
import { Bot, RefreshCcw, RotateCcw, Save, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

type ModelPurpose =
  | "CLASSIFICATION"
  | "FACT_EXTRACTION"
  | "RULE_PARSING"
  | "PLANNING"
  | "DRAFTING"
  | "DOCUMENT_QA";

interface RouteFormState {
  purpose: ModelPurpose;
  primaryModel: string;
  fallbackModel: string;
  demoModel: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
}

interface PolicyFormState {
  autoExecute: boolean;
  allowAutoSend: boolean;
  forceApprovalForAllActions: boolean;
}

const purposeDetails: Record<
  ModelPurpose,
  {
    label: string;
    description: string;
  }
> = {
  CLASSIFICATION: {
    label: "Classification",
    description: "Intent detection and high-level email categorization."
  },
  FACT_EXTRACTION: {
    label: "Fact extraction",
    description: "Structured entities, dates, amounts, and evidence-backed facts."
  },
  RULE_PARSING: {
    label: "Rule parsing",
    description: "Natural-language rules converted into the structured rule schema."
  },
  PLANNING: {
    label: "Planning",
    description: "Action planning, reasoning, and orchestration decisions."
  },
  DRAFTING: {
    label: "Drafting",
    description: "Reply drafting, knowledge-grounded answers, and outbound message text."
  },
  DOCUMENT_QA: {
    label: "Document QA",
    description: "Document-grounded answers and retrieval-backed file analysis."
  }
};

const defaultPolicyState: PolicyFormState = {
  autoExecute: false,
  allowAutoSend: false,
  forceApprovalForAllActions: false
};

function cloneRoutes(routes: RouteFormState[]) {
  return routes.map((route) => ({ ...route }));
}

function clonePolicy(policy: PolicyFormState) {
  return { ...policy };
}

function normalizeRoute(route: RouteFormState): RouteFormState {
  return {
    ...route,
    primaryModel: route.primaryModel.trim(),
    fallbackModel: route.fallbackModel.trim(),
    demoModel: route.demoModel.trim(),
    temperature: Number(route.temperature),
    maxTokens: Math.trunc(Number(route.maxTokens)),
    timeoutMs: Math.trunc(Number(route.timeoutMs))
  };
}

function normalizeRoutes(routes: RouteFormState[]) {
  return routes.map(normalizeRoute);
}

function parseNumberInput(value: string, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseIntegerInput(value: string, fallback: number) {
  return Math.trunc(parseNumberInput(value, fallback));
}

export function AISettingsPanel({
  workspaceId,
  initialRoutes,
  initialPolicy,
  defaultRoutes
}: {
  workspaceId: string;
  initialRoutes: RouteFormState[];
  initialPolicy: PolicyFormState;
  defaultRoutes: RouteFormState[];
}) {
  const [routes, setRoutes] = useState<RouteFormState[]>(() => cloneRoutes(initialRoutes));
  const [policy, setPolicy] = useState<PolicyFormState>(() => clonePolicy(initialPolicy));
  const [savedRoutes, setSavedRoutes] = useState<RouteFormState[]>(() => cloneRoutes(initialRoutes));
  const [savedPolicy, setSavedPolicy] = useState<PolicyFormState>(() => clonePolicy(initialPolicy));
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function updateRoute(purpose: ModelPurpose, updater: (route: RouteFormState) => RouteFormState) {
    setRoutes((current) =>
      current.map((route) => (route.purpose === purpose ? updater(route) : route))
    );
  }

  function resetToSavedState() {
    setRoutes(cloneRoutes(savedRoutes));
    setPolicy(clonePolicy(savedPolicy));
    setMessage(null);
    setError(null);
  }

  function restoreDefaultRoutes() {
    setRoutes(cloneRoutes(defaultRoutes));
    setPolicy(clonePolicy(defaultPolicyState));
    setMessage(null);
    setError(null);
  }

  async function saveSettings() {
    setMessage(null);
    setError(null);

    const response = await fetch("/api/ai-settings", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        workspaceId,
        routes: normalizeRoutes(routes),
        policy: clonePolicy(policy)
      })
    });

    const payload = (await response.json()) as
      | {
          ok: true;
          data: {
            routes: RouteFormState[];
            policy: PolicyFormState;
          };
        }
      | {
          ok: false;
          error?: {
            message?: string;
          };
        };

    if (!response.ok || !payload.ok) {
      throw new Error(payload.ok ? "Unexpected server response." : payload.error?.message ?? "Save failed.");
    }

    const nextRoutes = normalizeRoutes(payload.data.routes);
    const nextPolicy = clonePolicy(payload.data.policy);
    setRoutes(cloneRoutes(nextRoutes));
    setPolicy(clonePolicy(nextPolicy));
    setSavedRoutes(cloneRoutes(nextRoutes));
    setSavedPolicy(clonePolicy(nextPolicy));
    setMessage("AI settings saved.");
  }

  return (
    <div className="space-y-6">
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border border-slate-200/80 bg-white text-slate-700 dark:border-aqua/25 dark:bg-void dark:text-frost">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <CardTitle>AI routing and policy</CardTitle>
              <CardDescription>
                Control which models power each stage and how aggressively the workspace is allowed to act.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-6">
          <p className="text-sm leading-7 text-slate-600 dark:text-slate-400">
            Primary and fallback models are stored per purpose. Demo model is used when the app prefers the lowest-cost
            route for safe or non-critical stages.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                startTransition(() => {
                  void saveSettings().catch((saveError) => {
                    setMessage(null);
                    setError(saveError instanceof Error ? saveError.message : "Save failed.");
                  });
                });
              }}
              disabled={isPending}
            >
              <Save className="h-4 w-4" />
              {isPending ? "Saving..." : "Save AI settings"}
            </Button>
            <Button type="button" variant="outline" onClick={resetToSavedState} disabled={isPending}>
              <RotateCcw className="h-4 w-4" />
              Reset changes
            </Button>
            <Button type="button" variant="outline" onClick={restoreDefaultRoutes} disabled={isPending}>
              <RefreshCcw className="h-4 w-4" />
              Restore defaults
            </Button>
          </div>
          {message ? <p className="text-sm text-emerald-600 dark:text-emerald-300">{message}</p> : null}
          {error ? <p className="text-sm text-rose-600 dark:text-rose-300">{error}</p> : null}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border border-slate-200/80 bg-white text-slate-700 dark:border-aqua/25 dark:bg-void dark:text-frost">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <CardTitle>Workspace execution policy</CardTitle>
              <CardDescription>These switches decide how much automation can happen without a human stop.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-6">
          {[
            {
              key: "autoExecute" as const,
              title: "Allow auto-execution",
              description: "Permit low-risk actions to execute automatically when policy allows it."
            },
            {
              key: "allowAutoSend" as const,
              title: "Allow auto-send",
              description: "Permit outbound replies or forwards to send automatically when execution mode allows it."
            },
            {
              key: "forceApprovalForAllActions" as const,
              title: "Force approval for every action",
              description: "Override risk heuristics and require human approval before any action can execute."
            }
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-start gap-4 rounded-[20px] border border-slate-200/85 bg-white/70 px-4 py-4 dark:border-aqua/20 dark:bg-void/35"
            >
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 dark:border-aqua/35 dark:bg-void dark:text-aqua dark:focus:ring-aqua"
                checked={policy[item.key]}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setPolicy((current) => ({
                    ...current,
                    [item.key]: checked
                  }));
                }}
              />
              <div className="space-y-1">
                <div className="text-sm font-medium text-slate-900 dark:text-frost">{item.title}</div>
                <p className="text-sm leading-6 text-slate-600 dark:text-frost/65">{item.description}</p>
              </div>
            </label>
          ))}
        </CardContent>
      </Card>

      <div className="space-y-4">
        {routes.map((route) => {
          const detail = purposeDetails[route.purpose];

          return (
            <Card key={route.purpose} className="overflow-hidden">
              <CardHeader className="border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
                <div>
                  <CardTitle>{detail.label}</CardTitle>
                  <CardDescription>{detail.description}</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="space-y-5 pt-6">
                <div className="grid gap-4 lg:grid-cols-3">
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Primary model</label>
                    <Input
                      value={route.primaryModel}
                      onChange={(event) =>
                        updateRoute(route.purpose, (current) => ({
                          ...current,
                          primaryModel: event.target.value
                        }))
                      }
                      placeholder="openrouter/auto"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Fallback model</label>
                    <Input
                      value={route.fallbackModel}
                      onChange={(event) =>
                        updateRoute(route.purpose, (current) => ({
                          ...current,
                          fallbackModel: event.target.value
                        }))
                      }
                      placeholder="openrouter/auto"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Demo model</label>
                    <Input
                      value={route.demoModel}
                      onChange={(event) =>
                        updateRoute(route.purpose, (current) => ({
                          ...current,
                          demoModel: event.target.value
                        }))
                      }
                      placeholder="openrouter/free"
                    />
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Temperature</label>
                    <Select
                      value={String(route.temperature)}
                      onChange={(event) =>
                        updateRoute(route.purpose, (current) => ({
                          ...current,
                          temperature: parseNumberInput(event.target.value, current.temperature)
                        }))
                      }
                    >
                      {["0", "0.1", "0.2", "0.3", "0.5", "0.7", "1"].map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Max tokens</label>
                    <Input
                      type="number"
                      min={128}
                      max={16000}
                      value={route.maxTokens}
                      onChange={(event) =>
                        updateRoute(route.purpose, (current) => ({
                          ...current,
                          maxTokens: parseIntegerInput(event.target.value, current.maxTokens)
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Timeout (ms)</label>
                    <Input
                      type="number"
                      min={1000}
                      max={120000}
                      step={1000}
                      value={route.timeoutMs}
                      onChange={(event) =>
                        updateRoute(route.purpose, (current) => ({
                          ...current,
                          timeoutMs: parseIntegerInput(event.target.value, current.timeoutMs)
                        }))
                      }
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
