import type { Route } from "next";
import Link from "next/link";
import { Menu } from "lucide-react";
import type { ReactNode } from "react";
import { NavigationWarmup } from "@/components/layout/navigation-warmup";
import { WorkspaceChatAssistant } from "@/components/chat/workspace-chat-assistant";
import { navigation, Sidebar } from "@/components/layout/sidebar";
import { cn } from "@/lib/ui";

export function DashboardShell({
  pathname,
  heading,
  description,
  children,
  actions,
  fitViewport = false
}: {
  pathname: Route | string;
  heading: string;
  description?: string;
  children: ReactNode;
  actions?: ReactNode;
  fitViewport?: boolean;
}) {
  return (
    <main
      className={cn(
        fitViewport ? "h-screen overflow-hidden" : "min-h-screen",
        "py-5 pl-3 pr-4 sm:pl-4 sm:pr-6 lg:pl-4 lg:pr-8"
      )}
    >
      <NavigationWarmup hrefs={[...navigation.map((item) => item.href), "/settings/ai"]} />
      <div className="grid h-full w-full gap-6 lg:grid-cols-[268px_minmax(0,1fr)] lg:gap-8">
        <Sidebar pathname={pathname} />
        <div className={cn("min-w-0 space-y-6", fitViewport && "flex min-h-0 flex-col")}>
          <nav className="flex items-center gap-2 overflow-x-auto rounded-xl border border-slate-200/80 bg-white/90 p-1.5 shadow-sm lg:hidden dark:border-aqua/25 dark:bg-panel">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-void/80 dark:text-frost/50">
              <Menu className="h-4 w-4" />
            </span>
            {navigation.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;

              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch
                  className={cn(
                    "flex items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition",
                    active
                      ? "bg-[#162033] text-white dark:bg-aqua dark:text-void dark:ring-1 dark:ring-aqua/40"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-frost/55 dark:hover:bg-aqua/10 dark:hover:text-frost"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <header className="shrink-0 border-b border-slate-200/90 pb-5 dark:border-aqua/20">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 space-y-1">
                <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-frost sm:text-[1.65rem]">
                  {heading}
                </h1>
                {description ? (
                  <p className="max-w-2xl text-[0.9375rem] leading-relaxed text-slate-600 dark:text-frost/70">
                    {description}
                  </p>
                ) : null}
              </div>
              {actions ? <div className="shrink-0 sm:pt-0.5">{actions}</div> : null}
            </div>
          </header>

          <div className={cn(fitViewport && "min-h-0 flex-1 overflow-hidden")}>{children}</div>
        </div>
      </div>
      <WorkspaceChatAssistant />
    </main>
  );
}
