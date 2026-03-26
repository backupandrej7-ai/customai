"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { Download, FileSpreadsheet, Search } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { ExtractedDatasetView } from "@/lib/extractions/view";

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(new Date(value));
}

const exportLinkClassName =
  "inline-flex h-11 items-center justify-center gap-2 rounded-[18px] border border-slate-200/90 bg-white/95 px-4 text-sm font-medium text-slate-700 shadow-[0_10px_24px_-18px_rgba(15,23,42,0.34)] transition hover:border-slate-300 hover:bg-slate-50 dark:border-aqua/30 dark:bg-void/75 dark:text-frost/90 dark:hover:border-aqua/50 dark:hover:bg-panel/90";

export function ExtractedDatasets({
  datasets
}: {
  datasets: ExtractedDatasetView[];
}) {
  const [query, setQuery] = useState("");
  const [selectedRuleId, setSelectedRuleId] = useState("all");
  const [selectedProfileEmail, setSelectedProfileEmail] = useState("all");
  const deferredQuery = useDeferredValue(query);

  const ruleOptions = useMemo(
    () =>
      Array.from(new Map(datasets.map((dataset) => [dataset.ruleId, dataset.ruleName])).entries()).map(
        ([id, label]) => ({
          id,
          label
        })
      ),
    [datasets]
  );
  const profileOptions = useMemo(
    () =>
      Array.from(
        new Set(datasets.flatMap((dataset) => dataset.rows.map((row) => row.profileEmail)))
      ).sort(),
    [datasets]
  );

  const filteredDatasets = useMemo(() => {
    const normalizedQuery = deferredQuery.trim().toLowerCase();

    return datasets
      .filter((dataset) => selectedRuleId === "all" || dataset.ruleId === selectedRuleId)
      .map((dataset) => ({
        ...dataset,
        rows: dataset.rows.filter((row) => {
          if (selectedProfileEmail !== "all" && row.profileEmail !== selectedProfileEmail) {
            return false;
          }

          if (!normalizedQuery) {
            return true;
          }

          const haystack = [
            dataset.ruleName,
            row.profileEmail,
            row.emailSubject,
            row.senderAddress,
            row.sourceFilename,
            ...Object.values(row.values).map((value) => String(value ?? ""))
          ]
            .join(" ")
            .toLowerCase();

          return haystack.includes(normalizedQuery);
        })
      }))
      .filter((dataset) => dataset.rows.length > 0);
  }, [datasets, deferredQuery, selectedProfileEmail, selectedRuleId]);

  return (
    <Card className="overflow-hidden">
      <CardHeader className="gap-4 border-b border-slate-200/80 bg-slate-50/55 dark:border-aqua/20 dark:bg-void/50">
        <div>
          <CardTitle>Extracted document data</CardTitle>
          <CardDescription>
            Structured rows extracted from matching email attachments, grouped by the rule that produced them.
          </CardDescription>
        </div>

        <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_220px_240px_auto] xl:items-center">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-aqua/50" />
            <Input
              className="pl-10"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search extracted data"
            />
          </div>
          <Select value={selectedRuleId} onChange={(event) => setSelectedRuleId(event.target.value)}>
            <option value="all">All rules</option>
            {ruleOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
          <Select value={selectedProfileEmail} onChange={(event) => setSelectedProfileEmail(event.target.value)}>
            <option value="all">All accounts</option>
            {profileOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
          <a href="/api/extracted-data/export" className={exportLinkClassName}>
            <Download className="h-4 w-4" />
            Export all CSV
          </a>
        </div>
      </CardHeader>

      <CardContent className="space-y-6 pt-6">
        {filteredDatasets.length === 0 ? (
          <EmptyState
            title="No extracted document data yet"
            description="Structured attachment rows will appear here once a saved rule requests document field extraction."
            icon={FileSpreadsheet}
          />
        ) : (
          filteredDatasets.map((dataset) => (
            <div
              key={dataset.id}
              className="overflow-hidden rounded-[22px] border border-slate-200/85 bg-white/75 dark:border-aqua/15 dark:bg-void/60"
            >
              <div className="flex flex-col gap-3 border-b border-slate-200/80 bg-slate-50/65 px-5 py-4 dark:border-aqua/15 dark:bg-panel lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-950 dark:text-frost">{dataset.title}</h3>
                  <p className="text-sm leading-6 text-slate-500 dark:text-frost/70">
                    {dataset.ruleName} / {dataset.rowCount} row{dataset.rowCount === 1 ? "" : "s"} /{" "}
                    {dataset.mode.toLowerCase().replaceAll("_", " ")}
                  </p>
                </div>
                <a
                  href={`/api/extracted-data/export?ruleId=${encodeURIComponent(dataset.ruleId)}`}
                  className={exportLinkClassName}
                >
                  <Download className="h-4 w-4" />
                  Export rule CSV
                </a>
              </div>

              <div className="overflow-x-auto">
                <table className="min-w-full table-fixed text-left">
                  <thead className="border-b border-slate-200/85 bg-slate-50/85 dark:border-aqua/15 dark:bg-panel">
                    <tr className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600 dark:text-frost/65">
                      <th className="w-[10%] px-5 py-3.5 font-medium">Date</th>
                      <th className="w-[16%] px-5 py-3.5 font-medium">Account</th>
                      <th className="w-[16%] px-5 py-3.5 font-medium">Subject</th>
                      <th className="w-[14%] px-5 py-3.5 font-medium">Sender</th>
                      <th className="w-[14%] px-5 py-3.5 font-medium">File</th>
                      {dataset.columns.map((column) => (
                        <th key={column.key} className="w-[15%] px-5 py-3.5 font-medium">
                          {column.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/80 bg-white/75 dark:divide-aqua/10 dark:bg-void/40">
                    {dataset.rows.map((row) => (
                      <tr key={row.id} className="align-top transition-colors hover:bg-slate-50/85 dark:hover:bg-panel">
                        <td className="px-5 py-4 text-sm tabular-nums text-slate-500 dark:text-frost/55">
                          {formatTimestamp(row.extractedAt)}
                        </td>
                        <td className="break-words px-5 py-4 text-sm text-slate-700 dark:text-frost/85">
                          <span className="[font-family:ui-monospace,SFMono-Regular,Consolas,monospace]">
                            {row.profileEmail}
                          </span>
                        </td>
                        <td className="break-words px-5 py-4 text-sm font-semibold text-slate-950 dark:text-frost">
                          {row.emailSubject}
                        </td>
                        <td className="break-words px-5 py-4 text-sm text-slate-600 dark:text-frost/85">
                          {row.senderAddress}
                        </td>
                        <td className="break-words px-5 py-4 text-sm text-slate-600 dark:text-frost/85">
                          {row.sourceFilename}
                        </td>
                        {dataset.columns.map((column) => (
                          <td key={column.key} className="break-words px-5 py-4 text-sm leading-relaxed text-slate-600 dark:text-frost/75">
                            {String(row.values[column.key] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
