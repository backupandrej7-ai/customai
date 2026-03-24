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
        <div className="min-w-0 space-y-8">
          <nav className="flex items-center gap-2 overflow-x-auto rounded-[22px] border border-slate-200/85 bg-white/84 p-2 shadow-[0_18px_40px_-34px_rgba(15,23,42,0.35)] backdrop-blur lg:hidden dark:border-white/10 dark:bg-slate-950/80">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[16px] bg-slate-100 text-slate-600 dark:bg-white/5 dark:text-slate-300">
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
                    "flex items-center gap-2 whitespace-nowrap rounded-[16px] px-4 py-2.5 text-sm font-medium transition",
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

          <header className="rounded-[24px] border border-slate-200/80 bg-white/80 px-5 py-5 shadow-[0_24px_54px_-42px_rgba(15,23,42,0.42)] ring-1 ring-inset ring-white/75 backdrop-blur sm:px-6 dark:border-white/10 dark:bg-slate-950/72 dark:ring-white/5">
            <div className="flex flex-col gap-4">
              <div className="text-[0.72rem] font-semibold uppercase tracking-[0.28em] text-slate-500 dark:text-slate-400">
                Supreme Mobility
              </div>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <div className="space-y-2">
                  <h1 className="text-3xl font-semibold tracking-tight text-slate-950 dark:text-slate-100 lg:text-[2.4rem]">
                    {heading}
                  </h1>
                  {description ? (
                    <p className="max-w-3xl text-sm leading-7 text-slate-600 dark:text-slate-400">{description}</p>
                  ) : null}
                </div>
                {actions ? <div className="shrink-0">{actions}</div> : null}
              </div>
            </div>
          </header>

          {children}
        </div>
      </div>
      <WorkspaceChatAssistant />
    </main>
  );
}
