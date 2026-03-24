import type { Route } from "next";
import Link from "next/link";
import { BrainCircuit, Gauge, Mail, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/ui";

export const navigation = [
  {
    href: "/" as Route,
    label: "Dashboard",
    icon: Gauge
  },
  {
    href: "/rules" as Route,
    label: "Rules",
    icon: BrainCircuit
  },
  {
    href: "/email-data" as Route,
    label: "Email Data",
    icon: Mail
  },
  {
    href: "/settings" as Route,
    label: "Settings",
    icon: Settings2
  }
];

export function Sidebar({ pathname }: { pathname: string }) {
  return (
    <aside className="sticky top-5 hidden h-[calc(100vh-2.5rem)] w-[268px] shrink-0 rounded-[28px] border border-slate-200/85 bg-white/84 p-5 shadow-[0_28px_68px_-40px_rgba(15,23,42,0.28)] ring-1 ring-inset ring-white/75 backdrop-blur lg:flex lg:flex-col dark:border-white/10 dark:bg-slate-950/78 dark:ring-white/5 dark:shadow-[0_28px_72px_-38px_rgba(0,0,0,0.74)]">
      <div className="space-y-4 border-b border-slate-200/80 pb-6 dark:border-white/10">
        <Link href="/" className="inline-flex items-center rounded-[18px] px-2 py-1">
          <span className="text-[0.72rem] font-semibold uppercase tracking-[0.3em] text-slate-500 dark:text-slate-400">
            Supreme Mobility
          </span>
        </Link>
        <div className="rounded-[22px] border border-slate-200/80 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-white/5">
          <p className="text-[0.72rem] font-semibold uppercase tracking-[0.26em] text-slate-500 dark:text-slate-400">
            Supreme AI
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
            Internal operations workspace for controlled rules, email processing, and secure review.
          </p>
        </div>
      </div>

      <nav className="flex flex-1 flex-col gap-1.5 py-6">
        {navigation.map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "group flex items-center gap-3 rounded-[18px] px-3.5 py-3 transition",
                active
                  ? "bg-[#162033] text-white shadow-[0_16px_36px_-24px_rgba(22,32,51,0.5)] dark:bg-slate-100 dark:text-slate-950"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-white"
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-[16px] transition",
                  active
                    ? "bg-white/12 text-white dark:bg-slate-950 dark:text-slate-100"
                    : "bg-slate-100 text-slate-700 dark:bg-white/5 dark:text-slate-200"
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="text-sm font-medium">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <div className="rounded-[20px] border border-slate-200/80 bg-slate-50/80 p-4 text-sm leading-6 text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
        Controlled access only. Workspace activity should remain aligned with confidentiality and continuity policies.
      </div>

      <form action="/api/auth/logout" method="post" className="pt-4">
        <Button type="submit" variant="secondary" className="w-full justify-center">
          Logout
        </Button>
      </form>
    </aside>
  );
}
