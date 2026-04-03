import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RuleBuilder } from "@/components/rules/rule-builder";
import { getCurrentSession } from "@/lib/auth/session";
import { getRulesPageData } from "@/lib/dashboard/dashboard-service";

export const metadata: Metadata = {
  title: "Rules"
};

export default async function RulesPage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }

  const rulesPage = await getRulesPageData(session.workspaceId, session.userId);

  return (
    <DashboardShell
      pathname="/rules"
      heading="Rules"
      description="Write, review, and save inbox rules against real connected email addresses."
      fitViewport
    >
      <RuleBuilder
        workspaceId={session.workspaceId}
        emailProfiles={rulesPage.emailProfiles}
        rules={rulesPage.rules}
      />
    </DashboardShell>
  );
}
