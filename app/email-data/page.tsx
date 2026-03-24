import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { EmailDataTable } from "@/components/email-data/email-data-table";
import { ExtractedDatasets } from "@/components/email-data/extracted-datasets";
import { getCurrentSession } from "@/lib/auth/session";
import { getEmailDataPageData } from "@/lib/dashboard/dashboard-service";

export const metadata: Metadata = {
  title: "Email Data"
};

export default async function EmailDataPage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }

  const emailDataPage = await getEmailDataPageData(session.workspaceId);

  return (
    <DashboardShell
      pathname="/email-data"
      heading="Email data"
      description="Review processed email records and extracted attachment data with clearer account and date visibility."
      actions={
        <a
          href="/api/extracted-data/export"
          className="inline-flex h-11 items-center justify-center rounded-[18px] border border-slate-200/90 bg-white/95 px-4 text-sm font-medium text-slate-700 shadow-[0_10px_24px_-18px_rgba(15,23,42,0.34)] transition hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950/85 dark:text-slate-100 dark:hover:border-white/20 dark:hover:bg-slate-900"
        >
          Export CSV
        </a>
      }
    >
      <section className="space-y-6">
        <ExtractedDatasets datasets={emailDataPage.extractedDatasets} />
        <EmailDataTable
          runs={emailDataPage.processingRuns}
          title="Processed email data"
          description="Subject, sender, matched rule, extracted data, run status, and date."
        />
      </section>
    </DashboardShell>
  );
}
