"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { FileText, Mail, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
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
  // For the saved-rules list we want "clean" text without trailing "..."
  // while still keeping the card compact.
  return naturalLanguage.length > 220 ? `${naturalLanguage.slice(0, 220)}` : naturalLanguage;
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
  const [showPreviewDetails, setShowPreviewDetails] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RuleRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const savingRef = useRef(false);
  const [isSavingRule, setIsSavingRule] = useState(false);
  const [showAllRules, setShowAllRules] = useState(false);
  const [rulesPage, setRulesPage] = useState(0);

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
  const expandedRulesPageSize = 6;
  const expandedRulesPageCount = Math.max(1, Math.ceil(savedRules.length / expandedRulesPageSize));
  const expandedVisibleRules = savedRules.slice(
    rulesPage * expandedRulesPageSize,
    (rulesPage + 1) * expandedRulesPageSize
  );

  useEffect(() => {
    if (rulesPage > expandedRulesPageCount - 1) {
      setRulesPage(expandedRulesPageCount - 1);
    }
  }, [expandedRulesPageCount, rulesPage]);

  function startAddingRule() {
    setShowAllRules(false);
    setEditorMode("creating");
    setSelectedRuleId("");
    setSelectedEmailProfileId("");
    setNaturalLanguage("");
    setPolicyPreview(null);
    setShowPreviewDetails(false);
    setMessage("Select the account you want this new rule to apply to.");
  }

  function selectRule(ruleId: string) {
    setShowAllRules(false);
    setSelectedRuleId(ruleId);
    const rule = savedRules.find((entry) => entry.id === ruleId) ?? null;
    const linkedProfileId = rule?.linkedProfileIds?.[0] ?? "";
    setSelectedEmailProfileId(linkedProfileId);

    if (rule) {
      // Make selection immediately visible in the editor (switching rules should be instant).
      // This overwrites any current editor text/preview, matching the "click another rule" expectation.
      loadRuleIntoEditor(rule);
    }
  }

  function selectAccountForNewRule(profileId: string) {
    setSelectedEmailProfileId(profileId);
    setMessage("Account selected. Write the rule instruction and save it when ready.");
  }

  function loadRuleIntoEditor(rule: RuleRecord) {
    setEditorMode("editing");
    setNaturalLanguage(rule.naturalLanguage);

    const linkedProfileId = rule.linkedProfileIds?.[0] ?? "";
    setSelectedEmailProfileId(linkedProfileId);

    const parsedRule =
      rule.parsedRule && typeof rule.parsedRule === "object"
        ? (rule.parsedRule as {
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
        warnings: rule.warnings ?? [],
        ambiguityWarnings: rule.ambiguityWarnings ?? [],
        parsedConfidence: 0,
        validationStatus: rule.validationStatus ?? "UNKNOWN"
      });
    } else {
      setPolicyPreview(null);
    }

    setShowPreviewDetails(false);
    setMessage(`Loaded "${rule.name}" into the editor.`);
  }

  function loadSelectedRuleIntoEditor() {
    if (!selectedRule) {
      setMessage("Select a saved rule to edit.");
      return;
    }

    loadRuleIntoEditor(selectedRule);
  }

  async function confirmDeleteRule() {
    if (!deleteTarget) {
      return;
    }

    setIsDeleting(true);
    setMessage(null);

    try {
      const response = await fetch("/api/rules", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          workspaceId,
          ruleId: deleteTarget.id
        })
      });

      const payload = (await response.json()) as
        | { ok: true; data: { deletedCount: number; reprocessed?: { emailCount?: number } } }
        | { ok: false; error?: { message?: string } };

      if (!response.ok || !payload.ok) {
        throw new Error(payload.ok ? "Delete failed." : payload.error?.message ?? "Delete failed.");
      }

      setSavedRules((current) => current.filter((rule) => rule.id !== deleteTarget.id));

      if (selectedRuleId === deleteTarget.id) {
        // Reset editor so we don't keep showing a deleted rule.
        setEditorMode("idle");
        setSelectedRuleId("");
        setSelectedEmailProfileId("");
        setNaturalLanguage("");
        setPolicyPreview(null);
      }

      setDeleteTarget(null);
      const reprocessedCount =
        typeof payload.data?.reprocessed?.emailCount === "number" ? payload.data.reprocessed.emailCount : 0;
      setMessage(
        reprocessedCount > 0
          ? `Deleted "${deleteTarget.name}" and refreshed ${reprocessedCount} recent email${reprocessedCount === 1 ? "" : "s"}.`
          : `Deleted "${deleteTarget.name}".`
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Delete failed.";
      setMessage(message);
    } finally {
      setIsDeleting(false);
    }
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
    setShowPreviewDetails(false);
    setMessage("Preview updated from the current rule text.");
  }

  async function saveRule() {
    if (savingRef.current) {
      return;
    }
    savingRef.current = true;
    setIsSavingRule(true);
    setMessage(null);

    try {
      if (!selectedEmailProfileId) {
        setMessage("Select the inbox for this rule before saving.");
        return;
      }

      if (!naturalLanguage.trim()) {
        setMessage("Write a rule before saving.");
        return;
      }

      const trimmedNaturalLanguage = naturalLanguage.trim();
      const resolvedRuleMode = inferRuleMode({
        naturalLanguage: trimmedNaturalLanguage,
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
          name: deriveRuleName(trimmedNaturalLanguage),
          naturalLanguage: trimmedNaturalLanguage,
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
            name: String(payload.data.name ?? deriveRuleName(trimmedNaturalLanguage)),
            naturalLanguage: String(payload.data.naturalLanguage ?? trimmedNaturalLanguage),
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
        loadRuleIntoEditor(savedRule);
      }

      const reprocessedCount =
        typeof payload.data?.reprocessed?.emailCount === "number" ? payload.data.reprocessed.emailCount : 0;
      const startedInBackground = payload.data?.reprocessed?.startedInBackground === true;
      setMessage(
        reprocessedCount > 0
          ? startedInBackground
            ? `Rule saved. It is active now, and background reprocessing started for ${reprocessedCount} recent email${reprocessedCount === 1 ? "" : "s"}.`
            : `Rule saved and applied to ${reprocessedCount} recent email${reprocessedCount === 1 ? "" : "s"}.`
          : "Rule saved and active for the selected inbox."
      );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Save failed.";
    setMessage(msg);
  } finally {
    savingRef.current = false;
    setIsSavingRule(false);
  }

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
    <div
      className={cn(
        "grid gap-6 xl:h-full xl:min-h-0 xl:overflow-hidden",
        showAllRules ? "xl:grid-cols-1" : "xl:grid-cols-[minmax(0,1fr)_320px]"
      )}
    >
      <Card
        className={cn(
          "overflow-hidden xl:min-h-0",
          showAllRules ? "hidden" : "xl:flex xl:h-full xl:flex-col"
        )}
      >
        <CardHeader className="gap-5 border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-3">
              <div className="text-[0.72rem] font-semibold uppercase tracking-[0.26em] text-slate-500 dark:text-slate-400">
                {editorMode === "creating" ? "New rule" : editorMode === "editing" ? "Rule editor" : "Rules workspace"}
              </div>
            </div>
            <Button variant="secondary" onClick={startAddingRule} className="shrink-0">
              <Plus className="mr-2 h-4 w-4" />
              Add Rule
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex-1 space-y-4 overflow-y-auto pt-5 xl:min-h-0">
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
            <div className="space-y-4">
              <div className="rounded-[20px] border border-slate-200/85 bg-white/78 p-4 dark:border-aqua/20 dark:bg-panel/80">
                <p className="text-[0.72rem] font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
                  Step 1
                </p>
                <h3 className="mt-2 text-xl font-semibold text-slate-950 dark:text-zinc-50">Select account for the new rule</h3>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                  Pick the connected inbox first so the rule is saved against the right account from the start.
                </p>
              </div>

              <div className="rounded-[20px] border border-slate-200/85 bg-white/82 p-4 dark:border-aqua/20 dark:bg-panel/80">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Connected inbox</label>
                <Select
                  value={selectedEmailProfileId}
                  onChange={(event) => selectAccountForNewRule(event.target.value)}
                  className="mt-3"
                >
                  <option value="" disabled>
                    Select an inbox
                  </option>
                  {emailProfiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.emailAddress}
                    </option>
                  ))}
                </Select>
                <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">
                  The dropdown stays usable even when you connect many accounts, so nothing gets pushed out of view.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="grid gap-5 lg:grid-cols-1">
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
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Rule instruction</label>
                <Textarea
                  value={naturalLanguage}
                  onChange={(event) => setNaturalLanguage(event.target.value)}
                  className="min-h-[180px] max-h-[24vh] resize-none leading-6 xl:min-h-[160px]"
                  placeholder="Write the rule you want to apply to this connected email account."
                />
              </div>

              <div className="rounded-[20px] border border-slate-200/85 bg-white/78 p-3 dark:border-aqua/20 dark:bg-panel/80">
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="text-[0.72rem] font-semibold uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
                      AI understanding preview
                    </p>
                      <p className="mt-2 text-sm leading-5 text-slate-600 dark:text-slate-300">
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
                  <div className="mt-3 space-y-3 text-sm">
                    <div className="rounded-[18px] border border-slate-200/80 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-white/5">
                      <p className="font-semibold text-slate-900 dark:text-zinc-50">{policyPreview.summary}</p>
                      <p className="mt-1 text-xs uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
                        {policyPreview.validationStatus} / confidence {policyPreview.parsedConfidence.toFixed(2)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-3">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setShowPreviewDetails((v) => !v)}
                        className="h-9 px-3"
                      >
                        {showPreviewDetails ? "Hide details" : "Show details"}
                      </Button>
                    </div>

                    {showPreviewDetails ? (
                      <div className="space-y-3">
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
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                    Preview the rule to see how the AI parsed it.
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-3 border-t border-slate-200/80 pt-4 dark:border-white/10 xl:flex-row xl:items-center xl:justify-between">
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
                  <Button
                    onClick={() => {
                      void saveRule();
                    }}
                    disabled={isSavingRule || isPending || !selectedEmailProfileId}
                  >
                    {isSavingRule || isPending ? "Saving..." : "Save Rule"}
                  </Button>
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card
        className={cn(
          "overflow-hidden",
          showAllRules ? "hidden" : "xl:flex xl:h-full xl:min-h-0 xl:flex-col"
        )}
      >
        <CardHeader className="gap-3 border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-center justify-between gap-3">
            <div className="text-[0.72rem] font-semibold uppercase tracking-[0.26em] text-slate-500 dark:text-slate-400">
              Saved rules
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                setRulesPage(0);
                setShowAllRules(true);
              }}
              className="shrink-0"
            >
              Show all
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex-1 space-y-3 overflow-y-auto pt-5 xl:min-h-0">
          {savedRules.length > 0 ? (
            savedRules.map((rule) => {
              const active = selectedRuleId === rule.id;
              const linkedEmail = rule.linkedProfileEmails?.[0] ?? "Unassigned inbox";

              return (
                <div
                  key={rule.id}
                  onClick={() => selectRule(rule.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      selectRule(rule.id);
                    }
                  }}
                  className={cn(
                    "w-full cursor-pointer rounded-[20px] border px-4 py-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-aqua/35",
                    active
                      ? "border-[#162033] bg-[#162033] text-white shadow-[0_18px_38px_-26px_rgba(22,32,51,0.6)] dark:border-aqua dark:bg-aqua dark:text-void"
                      : "border-slate-200/85 bg-white/82 hover:border-slate-300 hover:bg-slate-50 dark:border-aqua/20 dark:bg-panel/80 dark:hover:border-aqua/40 dark:hover:bg-aqua/20"
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-words text-[0.82rem] leading-5 font-semibold">{rule.name}</p>
                      <p
                        className={cn(
                          "mt-1 whitespace-nowrap text-[0.66rem] uppercase tracking-[0.22em] overflow-hidden",
                          active ? "text-slate-200 dark:text-slate-600" : "text-slate-500 dark:text-slate-400"
                        )}
                      >
                        {linkedEmail}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[16px] border",
                          active
                            ? "border-white/15 bg-white/10 dark:border-aqua/30 dark:bg-void"
                            : "border-slate-200/90 bg-slate-50 dark:border-white/10 dark:bg-white/5"
                        )}
                      >
                        <FileText
                          className={cn(
                            "h-4 w-4",
                            active ? "text-white dark:text-zinc-50" : "text-slate-500 dark:text-slate-300"
                          )}
                        />
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete rule ${rule.name}`}
                        disabled={isDeleting}
                        onClick={(event) => {
                          event.stopPropagation();
                          setDeleteTarget(rule);
                        }}
                        className="h-9 w-9 rounded-[16px] text-rose-300 hover:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/15"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <p
                    className={cn(
                      "mt-3 text-[0.78rem] leading-5",
                      active ? "text-slate-100 dark:text-slate-700" : "text-slate-600 dark:text-slate-300"
                    )}
                  >
                    {previewRule(rule.naturalLanguage)}
                  </p>
                </div>
              );
            })
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">No saved rules yet.</p>
          )}
        </CardContent>
      </Card>

      {showAllRules ? (
        <Card className="overflow-hidden xl:flex xl:h-full xl:min-h-0 xl:flex-col">
          <CardHeader className="gap-4 border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className="text-[0.72rem] font-semibold uppercase tracking-[0.26em] text-slate-500 dark:text-slate-400">
                  Show all rules
                </div>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
                  Desktop and TV view use pages instead of the narrow scrolling sidebar.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setRulesPage((current) => Math.max(0, current - 1))}
                  disabled={rulesPage === 0}
                >
                  Previous
                </Button>
                <div className="min-w-[110px] text-center text-xs font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                  Page {rulesPage + 1} / {expandedRulesPageCount}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    setRulesPage((current) => Math.min(expandedRulesPageCount - 1, current + 1))
                  }
                  disabled={rulesPage >= expandedRulesPageCount - 1}
                >
                  Next
                </Button>
                <Button type="button" variant="ghost" onClick={() => setShowAllRules(false)}>
                  Back to editor
                </Button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="flex-1 overflow-hidden pt-5 xl:min-h-0">
            {savedRules.length > 0 ? (
              <div className="grid gap-4 md:grid-cols-2 xl:h-full xl:min-h-0 xl:grid-cols-3">
                {expandedVisibleRules.map((rule) => {
                  const active = selectedRuleId === rule.id;
                  const linkedEmail = rule.linkedProfileEmails?.[0] ?? "Unassigned inbox";

                  return (
                    <div
                      key={rule.id}
                      onClick={() => selectRule(rule.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          selectRule(rule.id);
                        }
                      }}
                      className={cn(
                        "cursor-pointer rounded-[20px] border px-4 py-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-aqua/35",
                        active
                          ? "border-[#162033] bg-[#162033] text-white shadow-[0_18px_38px_-26px_rgba(22,32,51,0.6)] dark:border-aqua dark:bg-aqua dark:text-void"
                          : "border-slate-200/85 bg-white/82 hover:border-slate-300 hover:bg-slate-50 dark:border-aqua/20 dark:bg-panel/80 dark:hover:border-aqua/40 dark:hover:bg-aqua/20"
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="break-words text-[0.82rem] leading-5 font-semibold">{rule.name}</p>
                          <p
                            className={cn(
                              "mt-1 text-[0.66rem] uppercase tracking-[0.22em]",
                              active ? "text-slate-200 dark:text-slate-600" : "text-slate-500 dark:text-slate-400"
                            )}
                          >
                            {linkedEmail}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete rule ${rule.name}`}
                          disabled={isDeleting}
                          onClick={(event) => {
                            event.stopPropagation();
                            setDeleteTarget(rule);
                          }}
                          className="h-9 w-9 rounded-[16px] text-rose-300 hover:bg-rose-500/10 dark:text-rose-200 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>

                      <p
                        className={cn(
                          "mt-3 text-[0.78rem] leading-5",
                          active ? "text-slate-100 dark:text-slate-700" : "text-slate-600 dark:text-slate-300"
                        )}
                      >
                        {previewRule(rule.naturalLanguage)}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">No saved rules yet.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {deleteTarget ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[4px]"
          role="dialog"
          aria-modal="true"
          aria-label="Delete rule confirmation"
          onClick={() => {
            if (!isDeleting) {
              setDeleteTarget(null);
            }
          }}
        >
          <div
            className="w-full max-w-md rounded-[22px] border border-slate-200/85 bg-white/95 p-5 shadow-[0_36px_100px_-42px_rgba(15,23,42,0.52)] dark:border-aqua/20 dark:bg-panel/95"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-zinc-50">Delete rule</p>
                <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-frost/70">
                  Are you sure you want to delete{" "}
                  <span className="font-semibold text-slate-900 dark:text-zinc-50">{deleteTarget.name}</span>?
                </p>
                <p className="mt-2 text-xs text-slate-500 dark:text-frost/45">
                  This cannot be undone.
                </p>
              </div>
            </div>

            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={() => void confirmDeleteRule()}
                disabled={isDeleting}
              >
                {isDeleting ? "Deleting..." : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
