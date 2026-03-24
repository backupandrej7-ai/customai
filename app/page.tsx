import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { EmailDataTable } from "@/components/email-data/email-data-table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentSession } from "@/lib/auth/session";
import { getDashboardHomeData } from "@/lib/dashboard/dashboard-service";

export const metadata: Metadata = {
  title: "Dashboard"
};

export default async function HomePage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }

  const dashboard = await getDashboardHomeData(session.workspaceId);

  return (
    <DashboardShell
      pathname="/"
      heading="Dashboard"
      description="A focused operational view for rule maintenance and the latest processed email records."
    >
      <section className="space-y-6">
        <Card className="max-w-4xl overflow-hidden">
          <CardHeader className="gap-4 border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
            <div className="text-[0.72rem] font-semibold uppercase tracking-[0.26em] text-slate-500 dark:text-slate-400">
              Rule management
            </div>
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <CardTitle className="text-[1.8rem]">Maintain inbox rules with precision</CardTitle>
                <CardDescription>
                  Create and revise rules for connected operational inboxes without adding noise to the workflow.
                </CardDescription>
              </div>
              <Link href="/rules" className="inline-flex">
                <span className="inline-flex h-11 items-center justify-center rounded-[18px] bg-[#162033] px-4 text-sm font-medium text-white shadow-[0_18px_38px_-22px_rgba(22,32,51,0.5)] transition hover:bg-[#1f2b40] dark:bg-slate-100 dark:text-slate-950 dark:hover:bg-white">
                  Open Rules
                </span>
              </Link>
            </div>
          </CardHeader>
          <CardContent className="pt-6">
            <p className="max-w-2xl text-sm leading-7 text-slate-600 dark:text-slate-400">
              Keep routing instructions explicit, aligned to the correct inbox, and easy to review when priorities
              shift.
            </p>
          </CardContent>
        </Card>

        <EmailDataTable
          runs={dashboard.processingRuns}
          title="Latest email data preview"
          description="The latest extracted data from processed emails."
          maxRows={5}
          showSearch={false}
        />
      </section>
    </DashboardShell>
  );
}
