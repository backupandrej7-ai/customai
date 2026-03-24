import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AppSettingsPanel } from "@/components/settings/app-settings-panel";
import { getCurrentSession } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Settings"
};

export default async function SettingsPage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }

  return (
    <DashboardShell
      pathname="/settings"
      heading="Settings"
      description="Manage appearance preferences and review the primary administrator for this workspace."
    >
      <AppSettingsPanel adminEmail={session.email} />
    </DashboardShell>
  );
}
