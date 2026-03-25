import type { Route } from "next";
import Link from "next/link";
import { Menu } from "lucide-react";
import type { ReactNode } from "react";
import { WorkspaceChatAssistant } from "@/components/chat/workspace-chat-assistant";
import { navigation, Sidebar } from "@/components/layout/sidebar";
import { cn } from "@/lib/ui";

export function DashboardShell({
  pathname,
  heading,
  description,
  children,
  actions
}: {
  pathname: Route | string;
  heading: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <main className="min-h-screen px-4 py-5 sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-[1360px] gap-6 lg:grid-cols-[268px_minmax(0,1fr)]">
        <Sidebar pathname={pathname} />
        <div className="min-w-0 space-y-6">
          <nav className="flex items-center gap-2 overflow-x-auto rounded-xl border border-slate-200/80 bg-white/90 p-1.5 shadow-sm lg:hidden dark:border-white/10 dark:bg-slate-950/90">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300">
              <Menu className="h-4 w-4" />
            </span>
            {navigation.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition",
                    active
                      ? "bg-[#162033] text-white dark:bg-slate-100 dark:text-slate-950"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/5 dark:hover:text-white"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <header className="border-b border-slate-200/90 pb-5 dark:border-white/[0.12]">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-50 sm:text-[1.65rem]">
                  {heading}
                </h1>
                {description ? (
                  <p className="max-w-2xl text-[0.9375rem] leading-relaxed text-slate-600 dark:text-slate-400">
                    {description}
                  </p>
                ) : null}
              </div>
              {actions ? <div className="shrink-0 sm:pt-0.5">{actions}</div> : null}
            </div>
          </header>

          {children}
        </div>
      </div>
      <WorkspaceChatAssistant />
    </main>
  );
}
