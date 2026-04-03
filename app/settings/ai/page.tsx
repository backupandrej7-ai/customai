import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AISettingsPanel } from "@/components/settings/ai-settings-panel";
import { defaultModelRoutes } from "@/lib/ai/models";
import { getCurrentSession } from "@/lib/auth/session";
import { requireWorkspaceAccess } from "@/lib/auth/workspace-access";
import { getAISettings } from "@/lib/settings/model-config-service";

export const metadata: Metadata = {
  title: "AI Settings"
};

export default async function AISettingsPage() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }

  await requireWorkspaceAccess(session, session.workspaceId, { minimumRole: "ADMIN" });
  const settings = await getAISettings(session.workspaceId);
  const initialRoutes = settings.routes.map((route) => ({
    purpose: route.purpose,
    primaryModel: route.primaryModel,
    fallbackModel: route.fallbackModel ?? "",
    demoModel: route.demoModel ?? "",
    temperature: route.temperature,
    maxTokens: route.maxTokens,
    timeoutMs: route.timeoutMs
  }));
  const defaultRoutes = Object.values(defaultModelRoutes).map((route) => ({
    purpose: route.purpose,
    primaryModel: route.primaryModel,
    fallbackModel: route.fallbackModel ?? "",
    demoModel: route.demoModel ?? "",
    temperature: route.temperature,
    maxTokens: route.maxTokens,
    timeoutMs: route.timeoutMs
  }));

  return (
    <DashboardShell
      pathname="/settings"
      heading="AI settings"
      description="Manage model routing, fallbacks, and workspace-wide automation policy."
      actions={
        <Link
          href="/settings"
          className="inline-flex h-11 items-center justify-center rounded-[18px] border border-slate-200/90 bg-white/95 px-4 text-sm font-medium text-slate-700 shadow-[0_10px_24px_-18px_rgba(15,23,42,0.34)] transition hover:border-slate-300 hover:bg-slate-50 dark:border-aqua/30 dark:bg-void/75 dark:text-frost/90 dark:hover:border-aqua/50 dark:hover:bg-panel/90"
        >
          Back to settings
        </Link>
      }
    >
      <AISettingsPanel
        workspaceId={session.workspaceId}
        initialRoutes={initialRoutes}
        initialPolicy={{
          autoExecute: Boolean(settings.policy.autoExecute),
          allowAutoSend: Boolean(settings.policy.allowAutoSend),
          forceApprovalForAllActions: Boolean(settings.policy.forceApprovalForAllActions)
        }}
        defaultRoutes={defaultRoutes}
      />
    </DashboardShell>
  );
}
