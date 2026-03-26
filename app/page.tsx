import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { EmailDataTable } from "@/components/email-data/email-data-table";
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
      description="Recent processed email activity for this workspace."
    >
      <EmailDataTable
        runs={dashboard.processingRuns}
        title="Latest email data preview"
        description="The latest extracted data from processed emails."
        maxRows={5}
        showSearch={false}
      />
    </DashboardShell>
  );
}
