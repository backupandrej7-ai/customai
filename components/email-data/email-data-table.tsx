"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { FileText, Search } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { ProcessingRunListItem } from "@/lib/processing/processing-run-view";
import { cn } from "@/lib/ui";

function formatTimestamp(value: string) {
  const date = new Date(value);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

function formatStatus(status: string) {
  return status.replaceAll("_", " ").toLowerCase();
}

function extractMatchedRule(run: ProcessingRunListItem) {
  return run.matchedRuleName ?? "No rule";
}

function extractFactSummary(run: ProcessingRunListItem) {
  return run.extractedDataSummary;
}

function extractActionSummary(run: ProcessingRunListItem) {
  if (run.actions.length === 0) {
    return "No actions";
  }

  return run.actions
    .slice(0, 2)
    .map((action) => `${action.type.replaceAll("_", " ").toLowerCase()} (${action.status.toLowerCase()})`)
    .join(" | ");
}

function truncate(value: string, length = 88) {
  if (value.length <= length) {
    return value;
  }

  return `${value.slice(0, length - 3)}...`;
}

export function EmailDataTable({
  runs,
  title = "Email data",
  description = "Processed email data.",
  maxRows,
  showSearch = true
}: {
  runs: ProcessingRunListItem[];
  title?: string;
  description?: string;
  maxRows?: number;
  showSearch?: boolean;
}) {
  const limitedRuns = maxRows ? runs.slice(0, maxRows) : runs;
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);

  const filteredRuns = useMemo(() => {
    const normalizedQuery = deferredQuery.trim().toLowerCase();
    if (!normalizedQuery) {
      return limitedRuns;
    }

    return limitedRuns.filter((run) =>
      [
        run.emailMessage?.subject,
        run.profileEmail,
        run.emailMessage?.fromAddress,
        run.summary,
        extractMatchedRule(run),
        extractFactSummary(run)
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery))
    );
  }, [deferredQuery, limitedRuns]);

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b border-slate-200/80 bg-slate-50/55 dark:border-aqua/20 dark:bg-void/50">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <CardTitle>{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </div>
          {showSearch ? (
            <div className="relative max-w-sm lg:w-full">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-aqua/50" />
              <Input
                className="pl-10"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search email data"
              />
            </div>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="pt-6">
        {filteredRuns.length === 0 ? (
          <EmptyState
            title="No processed email data yet"
            description="Processed email records will appear here once connected inboxes are evaluated against saved rules."
            icon={FileText}
          />
        ) : (
          <div className="overflow-hidden rounded-[22px] border border-slate-200/85 dark:border-aqua/15 dark:bg-void/60">
            <div className="overflow-x-auto">
              <table className="min-w-full table-fixed text-left">
                <thead className="border-b border-slate-200/85 bg-slate-50/85 dark:border-aqua/15 dark:bg-panel">
                  <tr className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600 dark:text-frost/65">
                    <th className="w-[20%] px-5 py-3.5 font-medium">Subject</th>
                    <th className="w-[16%] px-5 py-3.5 font-medium">Account</th>
                    <th className="w-[16%] px-5 py-3.5 font-medium">Sender</th>
                    <th className="w-[16%] px-5 py-3.5 font-medium">Matched Rule</th>
                    <th className="w-[16%] px-5 py-3.5 font-medium">Extracted Data</th>
                    <th className="w-[12%] px-5 py-3.5 font-medium">Actions</th>
                    <th className="w-[8%] px-5 py-3.5 font-medium">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80 bg-white/75 dark:divide-aqua/10 dark:bg-void/40">
                  {filteredRuns.map((run) => (
                    <tr
                      key={run.id}
                      className="align-top transition-colors hover:bg-slate-50/85 dark:hover:bg-panel"
                    >
                      <td className="px-5 py-4 text-sm text-slate-950 dark:text-frost/95">
                        <p className="font-semibold text-slate-950 dark:text-frost">
                          {run.emailMessage?.subject ?? "Untitled email"}
                        </p>
                        <div className="mt-2">
                          <span
                            className={cn(
                              "inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.14em]",
                              "border-slate-200/80 bg-slate-100 text-slate-700 dark:border-aqua/40 dark:bg-aqua/15 dark:text-frost"
                            )}
                          >
                            {formatStatus(run.status)}
                          </span>
                        </div>
                      </td>
                      <td className="break-words px-5 py-4 text-sm text-slate-700 dark:text-frost/85">
                        <span className="font-medium [font-family:ui-monospace,SFMono-Regular,Consolas,monospace]">
                          {run.profileEmail ?? "Unknown account"}
                        </span>
                      </td>
                      <td className="break-words px-5 py-4 text-sm text-slate-600 dark:text-frost/85">
                        {run.emailMessage?.fromAddress ?? "Unknown sender"}
                      </td>
                      <td className="break-words px-5 py-4 text-sm text-slate-600 dark:text-frost/85">
                        {extractMatchedRule(run)}
                      </td>
                      <td className="break-words px-5 py-4 text-sm leading-relaxed text-slate-600 dark:text-frost/75">
                        {truncate(extractFactSummary(run))}
                      </td>
                      <td className="break-words px-5 py-4 text-sm leading-relaxed text-slate-600 dark:text-frost/75">
                        {truncate(extractActionSummary(run), 72)}
                      </td>
                      <td className="px-5 py-4 text-sm tabular-nums text-slate-500 dark:text-frost/55">
                        {formatTimestamp(run.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
