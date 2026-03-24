"use client";

import { useMemo, useState, useTransition } from "react";
import { FileText, Mail, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/ui";

type RuleRecord = {
  id: string;
  name: string;
  naturalLanguage: string;
  mode?: RuleMode;
  linkedProfileIds?: string[];
  linkedProfileEmails?: string[];
  parsedRule?: unknown;
  warnings?: string[];
  ambiguityWarnings?: string[];
  validationStatus?: string;
};

type RuleMode = "SUGGEST_ONLY" | "AUTO_LABEL_ONLY" | "AUTO_DRAFT" | "FULL_AUTO_LOW_RISK";

type EmailProfileOption = {
  id: string;
  emailAddress: string;
};

function deriveRuleName(naturalLanguage: string) {
  const line = naturalLanguage.trim().split(/[\n.]/).find(Boolean)?.trim() ?? "New rule";
  return line.slice(0, 80);
}

function previewRule(naturalLanguage: string) {
  return naturalLanguage.length > 148 ? `${naturalLanguage.slice(0, 145)}...` : naturalLanguage;
}

type ParsedPreview = {
  summary: string;
  when: string[];
  extract: string[];
  actions: string[];
  avoid: string[];
  warnings: string[];
  ambiguityWarnings: string[];
  parsedConfidence: number;
  validationStatus: string;
};

function inferRuleMode(input: {
  naturalLanguage: string;
  parsedActions?: string[];
}): RuleMode {
  const detectedActions = new Set(
    (input.parsedActions ?? [])
      .map((value) => value.toUpperCase().trim())
      .filter(Boolean)
  );
  const lower = input.naturalLanguage.toLowerCase();

  if (detectedActions.size === 0) {
    if (/\bdraft\b|\bprepare reply\b|\bcreate draft\b|\bdraft response\b|\bquote\b/i.test(lower)) {
      return "AUTO_DRAFT";
    }

    if (/\blabel\b|\btag\b|\barchive\b|\bmark read\b|\bmark unread\b/i.test(lower)) {
      return "AUTO_LABEL_ONLY";
    }

    return "SUGGEST_ONLY";
  }

  if (["REPLY", "REPLY_ALL", "FORWARD", "ESCALATE", "CREATE_TASK"].some((action) => detectedActions.has(action))) {
    return "SUGGEST_ONLY";
  }

  if ([...detectedActions].every((action) => ["APPLY_LABEL", "REMOVE_LABEL", "MARK_READ", "MARK_UNREAD", "ARCHIVE"].includes(action))) {
    return "AUTO_LABEL_ONLY";
  }

  if ([...detectedActions].every((action) => ["CREATE_DRAFT", "ANSWER_WITH_KNOWLEDGE"].includes(action))) {
    return "AUTO_DRAFT";
  }

  return "FULL_AUTO_LOW_RISK";
}

export function RuleBuilder({
  workspaceId,
  emailProfiles,
  rules
}: {
  workspaceId: string;
  emailProfiles: EmailProfileOption[];
  rules: RuleRecord[];
}) {
  const [savedRules, setSavedRules] = useState(rules);
  const [selectedRuleId, setSelectedRuleId] = useState<string>("");
  const [selectedEmailProfileId, setSelectedEmailProfileId] = useState<string>("");
  const [naturalLanguage, setNaturalLanguage] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [policyPreview, setPolicyPreview] = useState<ParsedPreview | null>(null);
  const [editorMode, setEditorMode] = useState<"idle" | "creating" | "editing">("idle");
  const [isPending, startTransition] = useTransition();
  const [isPreviewPending, startPreviewTransition] = useTransition();

  const selectedRule = useMemo(
    () => savedRules.find((rule) => rule.id === selectedRuleId) ?? null,
    [savedRules, selectedRuleId]
  );
  const selectedProfile = useMemo(
    () => emailProfiles.find((profile) => profile.id === selectedEmailProfileId) ?? null,
    [emailProfiles, selectedEmailProfileId]
  );
  const isEditorActive = editorMode !== "idle";
  const isChoosingAccount = editorMode === "creating" && !selectedEmailProfileId;

  function startAddingRule() {
    setEditorMode("creating");
    setSelectedRuleId("");
    setSelectedEmailProfileId("");
    setNaturalLanguage("");
    setPolicyPreview(null);
    setMessage("Select the account you want this new rule to apply to.");
  }

  function selectRule(ruleId: string) {
    setSelectedRuleId(ruleId);
    const rule = savedRules.find((entry) => entry.id === ruleId) ?? null;
    const linkedProfileId = rule?.linkedProfileIds?.[0] ?? "";
    setSelectedEmailProfileId(linkedProfileId);

    if (editorMode === "idle") {
      setMessage(`Selected "${rule?.name ?? "rule"}". Click Edit Rule to load it into the editor.`);
    }
  }

  function selectAccountForNewRule(profileId: string) {
    setSelectedEmailProfileId(profileId);
    setMessage("Account selected. Write the rule instruction and save it when ready.");
  }

  function loadSelectedRuleIntoEditor() {
    if (!selectedRule) {
      setMessage("Select a saved rule to edit.");
      return;
    }

    setEditorMode("editing");
    setNaturalLanguage(selectedRule.naturalLanguage);
    const linkedProfileId = selectedRule.linkedProfileIds?.[0] ?? "";
    setSelectedEmailProfileId(linkedProfileId);

    const parsedRule =
      selectedRule.parsedRule && typeof selectedRule.parsedRule === "object"
        ? (selectedRule.parsedRule as {
            parsedIntent?: { summary?: string };
            rulePreview?: {
              summary?: string;
              when?: string[];
              extract?: string[];
              actions?: string[];
              avoid?: string[];
            };
          })
        : null;

    if (parsedRule?.rulePreview) {
      setPolicyPreview({
        summary:
          parsedRule.rulePreview.summary ??
          parsedRule.parsedIntent?.summary ??
          "No preview summary available.",
        when: parsedRule.rulePreview.when ?? [],
        extract: parsedRule.rulePreview.extract ?? [],
        actions: parsedRule.rulePreview.actions ?? [],
        avoid: parsedRule.rulePreview.avoid ?? [],
        warnings: selectedRule.warnings ?? [],
        ambiguityWarnings: selectedRule.ambiguityWarnings ?? [],
        parsedConfidence: 0,
        validationStatus: selectedRule.validationStatus ?? "UNKNOWN"
      });
    } else {
      setPolicyPreview(null);
    }

    setMessage(`Loaded "${selectedRule.name}" into the editor.`);
  }

  async function previewUnderstanding() {
    setMessage(null);

    if (!selectedEmailProfileId) {
      setMessage("Select an inbox before previewing the rule.");
      return;
    }

    if (!naturalLanguage.trim()) {
      setMessage("Write a rule before previewing it.");
      return;
    }

    const response = await fetch("/api/rules/parse", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        workspaceId,
        naturalLanguage: naturalLanguage.trim()
      })
    });

    const payload = await response.json();
    if (!payload.ok) {
      setMessage(payload.error?.message ?? "Preview failed.");
      return;
    }

    const parsedRule = payload.data?.structuredRule;
    const preview = parsedRule?.rulePreview ?? {};
    const parsedActions = Array.isArray(preview.actions) ? preview.actions.map((value: unknown) => String(value)) : [];
    setPolicyPreview({
      summary:
        String(preview.summary ?? parsedRule?.parsedIntent?.summary ?? "No policy summary generated."),
      when: Array.isArray(preview.when) ? preview.when.map((value: unknown) => String(value)) : [],
      extract: Array.isArray(preview.extract) ? preview.extract.map((value: unknown) => String(value)) : [],
      actions: parsedActions,
      avoid: Array.isArray(preview.avoid) ? preview.avoid.map((value: unknown) => String(value)) : [],
      warnings: Array.isArray(payload.data?.warnings) ? payload.data.warnings.map((value: unknown) => String(value)) : [],
      ambiguityWarnings: Array.isArray(payload.data?.ambiguityWarnings)
        ? payload.data.ambiguityWarnings.map((value: unknown) => String(value))
        : [],
      parsedConfidence: Number(payload.data?.parsedConfidence ?? 0),
      validationStatus: String(payload.data?.validationStatus ?? "UNKNOWN")
    });
    setMessage("Preview updated from the current rule text.");
  }

  async function saveRule() {
    setMessage(null);

    if (!selectedEmailProfileId) {
      setMessage("Select the inbox for this rule before saving.");
      return;
    }

    if (!naturalLanguage.trim()) {
      setMessage("Write a rule before saving.");
      return;
    }

    const resolvedRuleMode = inferRuleMode({
      naturalLanguage,
      parsedActions: policyPreview?.actions
    });

    const response = await fetch("/api/rules", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        workspaceId,
        emailProfileId: selectedEmailProfileId,
        name: deriveRuleName(naturalLanguage),
        naturalLanguage: naturalLanguage.trim(),
        mode: resolvedRuleMode,
        priority: 100
      })
    });

    const payload = await response.json();
    if (!payload.ok) {
      setMessage(payload.error?.message ?? "Save failed.");
      return;
    }

    const savedRule = payload.data
      ? {
          id: String(payload.data.id),
          name: String(payload.data.name ?? deriveRuleName(naturalLanguage)),
          naturalLanguage: String(payload.data.naturalLanguage ?? naturalLanguage),
          mode:
            typeof payload.data.mode === "string"
              ? (payload.data.mode as RuleMode)
              : resolvedRuleMode,
          linkedProfileIds: Array.isArray(payload.data.linkedProfileIds)
            ? payload.data.linkedProfileIds.map((value: unknown) => String(value))
            : selectedEmailProfileId
              ? [selectedEmailProfileId]
              : [],
          linkedProfileEmails: Array.isArray(payload.data.linkedProfileEmails)
            ? payload.data.linkedProfileEmails.map((value: unknown) => String(value))
            : selectedProfile?.emailAddress
              ? [selectedProfile.emailAddress]
              : [],
          parsedRule:
            payload.data.parsedRule && typeof payload.data.parsedRule === "object"
              ? (((payload.data.parsedRule as { parsedRule?: unknown }).parsedRule ??
                  payload.data.parsedRule) as RuleRecord["parsedRule"])
              : null,
          warnings: Array.isArray(payload.data.warnings)
            ? payload.data.warnings.map((value: unknown) => String(value))
            : [],
          ambiguityWarnings: Array.isArray(payload.data.ambiguityWarnings)
            ? payload.data.ambiguityWarnings.map((value: unknown) => String(value))
            : [],
          validationStatus:
            typeof payload.data.validationStatus === "string" ? payload.data.validationStatus : "UNKNOWN"
        }
      : null;

    if (savedRule) {
      setSavedRules((currentRules) => [
        savedRule,
        ...currentRules.filter((rule) => rule.id !== savedRule.id)
      ]);
      setSelectedRuleId(savedRule.id);
      setEditorMode("editing");
    }

    await previewUnderstanding();
    const reprocessedCount =
      typeof payload.data?.reprocessed?.emailCount === "number" ? payload.data.reprocessed.emailCount : 0;
    setMessage(
      reprocessedCount > 0
        ? `Rule saved and applied to ${reprocessedCount} recent email${reprocessedCount === 1 ? "" : "s"}.`
        : "Rule saved and linked to the selected inbox."
    );
  }

  if (emailProfiles.length === 0) {
    return (
      <Card>
        <CardContent className="pt-6">
          <EmptyState
            title="No connected inboxes available"
            description="Connect an email inbox before creating mailbox rules for this workspace."
            icon={Mail}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Card className="overflow-hidden">
        <CardHeader className="gap-5 border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
            <div className="space-y-3">
              <div className="text-[0.72rem] font-semibold uppercase tracking-[0.26em] text-slate-500 dark:text-slate-400">
                {editorMode === "creating" ? "New rule" : editorMode === "editing" ? "Rule editor" : "Rules workspace"}
              </div>
              <div>
                <CardTitle className="text-[1.8rem]">Operational rule workspace</CardTitle>
                <CardDescription>
                  Add a rule from the Rules tab, choose the connected account first, then write the instruction you want
                  saved against that inbox.
                </CardDescription>
              </div>
            </div>

            <div className="min-w-[240px] rounded-[20px] border border-slate-200/85 bg-white/80 p-4 dark:border-white/10 dark:bg-slate-950/70">
              <p className="text-[0.72rem] font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
                Selected inbox
              </p>
              <p className="mt-2 break-all text-sm font-semibold text-slate-950 dark:text-slate-100">
                {selectedProfile?.emailAddress ?? "Choose an account"}
              </p>
              <p className="mt-2 text-xs leading-6 text-slate-500 dark:text-slate-400">
                {emailProfiles.length} connected email address{emailProfiles.length === 1 ? "" : "es"} available.
              </p>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-6">
          {!isEditorActive ? (
            <EmptyState
              title="Create a new rule or open an existing one"
              description="Use Add Rule to start a new inbox rule, then choose the account it belongs to before writing the instruction."
              icon={FileText}
              action={
                <Button onClick={startAddingRule}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Rule
                </Button>
              }
            />
          ) : isChoosingAccount ? (
            <div className="space-y-5">
              <div className="rounded-[20px] border border-slate-200/85 bg-white/78 p-5 dark:border-white/10 dark:bg-slate-950/60">
                <p className="text-[0.72rem] font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
                  Step 1
                </p>
                <h3 className="mt-2 text-xl font-semibold text-slate-950 dark:text-slate-100">Select account for the new rule</h3>
                <p className="mt-2 text-sm leading-7 text-slate-600 dark:text-slate-300">
                  Pick the connected inbox first so the rule is saved against the right account from the start.
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                {emailProfiles.map((profile) => (
                  <button
                    key={profile.id}
                    type="button"
                    onClick={() => selectAccountForNewRule(profile.id)}
                    className="rounded-[20px] border border-slate-200/85 bg-white/82 px-4 py-4 text-left transition hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950/60 dark:hover:border-white/15 dark:hover:bg-slate-900"
                  >
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-10 w-10 items-center justify-center rounded-[16px] border border-slate-200/90 bg-slate-50 dark:border-white/10 dark:bg-white/5">
                        <Mail className="h-4 w-4 text-slate-500 dark:text-slate-300" />
                      </span>
                      <div className="min-w-0">
                        <p className="break-all text-sm font-semibold text-slate-950 dark:text-slate-100">
                          {profile.emailAddress}
                        </p>
                        <p className="mt-1 text-xs uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                          Connected inbox
                        </p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-5 lg:grid-cols-[minmax(0,340px)_1fr]">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Connected inbox</label>
                  <Select value={selectedEmailProfileId} onChange={(event) => setSelectedEmailProfileId(event.target.value)}>
                    <option value="" disabled>
                      Select an inbox
                    </option>
                    {emailProfiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.emailAddress}
                      </option>
                    ))}
                  </Select>
                  <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">
                    Only real connected email addresses are shown here. Generic labels such as Primary are hidden.
                  </p>
                </div>

                <div className="rounded-[20px] border border-slate-200/85 bg-white/72 p-4 dark:border-white/10 dark:bg-slate-950/60">
                  <p className="text-[0.72rem] font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
                    Writing guidance
                  </p>
                  <p className="mt-2 text-sm leading-7 text-slate-600 dark:text-slate-300">
                    Describe every action you want in one rule. Supreme AI now infers whether the rule should auto-label,
                    auto-draft, or stay review-only from the combined actions it detects.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Rule instruction</label>
                <Textarea
                  value={naturalLanguage}
                  onChange={(event) => setNaturalLanguage(event.target.value)}
                  className="min-h-[440px] resize-y leading-7"
                  placeholder="Write the rule you want to apply to this connected email account."
                />
              </div>

              <div className="rounded-[20px] border border-slate-200/85 bg-white/78 p-4 dark:border-white/10 dark:bg-slate-950/60">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-[0.72rem] font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
                      AI understanding preview
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                      Review how Supreme AI interprets the rule before saving or simulating it.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      startPreviewTransition(() => {
                        void previewUnderstanding();
                      })
                    }
                    disabled={isPreviewPending}
                  >
                    {isPreviewPending ? "Previewing..." : "Preview Understanding"}
                  </Button>
                </div>

                {policyPreview ? (
                  <div className="mt-4 space-y-4 text-sm">
                    <div className="rounded-[18px] border border-slate-200/80 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-white/5">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{policyPreview.summary}</p>
                      <p className="mt-2 text-xs uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                        {policyPreview.validationStatus} / confidence {policyPreview.parsedConfidence.toFixed(2)}
                      </p>
                    </div>

                    {policyPreview.when.length > 0 ? (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">When</p>
                        <p className="mt-2 leading-6 text-slate-700 dark:text-slate-200">{policyPreview.when.join(" | ")}</p>
                      </div>
                    ) : null}

                    {policyPreview.extract.length > 0 ? (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">Extract</p>
                        <p className="mt-2 leading-6 text-slate-700 dark:text-slate-200">{policyPreview.extract.join(" | ")}</p>
                      </div>
                    ) : null}

                    {policyPreview.actions.length > 0 ? (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">Allowed Actions</p>
                        <p className="mt-2 leading-6 text-slate-700 dark:text-slate-200">{policyPreview.actions.join(" | ")}</p>
                      </div>
                    ) : null}

                    {policyPreview.avoid.length > 0 ? (
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">No-Action / Avoid</p>
                        <p className="mt-2 leading-6 text-slate-700 dark:text-slate-200">{policyPreview.avoid.join(" | ")}</p>
                      </div>
                    ) : null}

                    {policyPreview.ambiguityWarnings.length > 0 ? (
                      <div className="rounded-[16px] border border-amber-200/80 bg-amber-50/80 p-4 text-amber-900 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-100">
                        {policyPreview.ambiguityWarnings.join(" ")}
                      </div>
                    ) : null}

                    {policyPreview.warnings.length > 0 ? (
                      <div className="rounded-[16px] border border-slate-200/80 bg-slate-50/80 p-4 text-slate-700 dark:border-white/10 dark:bg-white/5 dark:text-slate-200">
                        {policyPreview.warnings.join(" ")}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                    Preview the rule to see parsed intent, evidence gates, and no-action behavior.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-4 border-t border-slate-200/80 pt-5 dark:border-white/10 xl:flex-row xl:items-center xl:justify-between">
                <div className="min-h-[24px]">
                  {message ? (
                    <p
                      className={cn(
                        "text-sm",
                        /failed|write|select/i.test(message)
                          ? "text-rose-600 dark:text-rose-300"
                          : "text-slate-600 dark:text-slate-300"
                      )}
                    >
                      {message}
                    </p>
                  ) : (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Saved rules stay minimal, reviewable, and linked to the selected inbox profile.
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" onClick={loadSelectedRuleIntoEditor} disabled={isPending || !selectedRule}>
                    Edit Rule
                  </Button>
                  <Button
                    onClick={() =>
                      startTransition(() => {
                        void saveRule();
                      })
                    }
                    disabled={isPending || !selectedEmailProfileId}
                  >
                    {isPending ? "Saving..." : "Save Rule"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="gap-3 border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[0.72rem] font-semibold uppercase tracking-[0.26em] text-slate-500 dark:text-slate-400">
              Saved rules
            </div>
            <Button variant="secondary" onClick={startAddingRule} className="shrink-0">
              <Plus className="mr-2 h-4 w-4" />
              Add Rule
            </Button>
          </div>
          <div>
            <CardTitle>Review and reload</CardTitle>
            <CardDescription>Select a saved rule to edit it, or start a new one with Add Rule.</CardDescription>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 pt-6">
          {savedRules.length > 0 ? (
            savedRules.map((rule) => {
              const active = selectedRuleId === rule.id;
              const linkedEmail = rule.linkedProfileEmails?.[0] ?? "Unassigned inbox";

              return (
                <button
                  key={rule.id}
                  type="button"
                  onClick={() => selectRule(rule.id)}
                  className={cn(
                    "w-full rounded-[20px] border px-4 py-4 text-left transition",
                    active
                      ? "border-[#162033] bg-[#162033] text-white shadow-[0_18px_38px_-26px_rgba(22,32,51,0.6)] dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950"
                      : "border-slate-200/85 bg-white/82 hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950/60 dark:hover:border-white/15 dark:hover:bg-slate-900"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{rule.name}</p>
                      <p
                        className={cn(
                          "mt-1 break-all text-[0.72rem] uppercase tracking-[0.22em]",
                          active ? "text-slate-200 dark:text-slate-600" : "text-slate-500 dark:text-slate-400"
                        )}
                      >
                        {linkedEmail}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[16px] border",
                        active
                          ? "border-white/15 bg-white/10 dark:border-slate-800 dark:bg-slate-950"
                          : "border-slate-200/90 bg-slate-50 dark:border-white/10 dark:bg-white/5"
                      )}
                    >
                      <FileText
                        className={cn(
                          "h-4 w-4",
                          active ? "text-white dark:text-slate-100" : "text-slate-500 dark:text-slate-300"
                        )}
                      />
                    </span>
                  </div>

                  <p
                    className={cn(
                      "mt-3 text-sm leading-6",
                      active ? "text-slate-100 dark:text-slate-700" : "text-slate-600 dark:text-slate-300"
                    )}
                  >
                    {previewRule(rule.naturalLanguage)}
                  </p>
                </button>
              );
            })
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">No saved rules yet.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
