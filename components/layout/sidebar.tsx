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
    <aside className="sticky top-5 hidden h-[calc(100vh-2.5rem)] w-[268px] shrink-0 rounded-[28px] border border-slate-200/85 bg-white/84 p-5 shadow-[0_28px_68px_-40px_rgba(15,23,42,0.28)] ring-1 ring-inset ring-white/75 backdrop-blur lg:flex lg:flex-col dark:border-aqua/25 dark:bg-panel dark:shadow-[0_24px_48px_-24px_rgba(34,40,49,0.55)] dark:ring-aqua/12">
      <div className="border-b border-slate-200/80 pb-5 dark:border-aqua/20">
        <Link href="/" prefetch className="inline-flex items-center rounded-[18px] px-2 py-1">
          <span className="text-[0.72rem] font-semibold uppercase tracking-[0.3em] text-slate-500 dark:text-aqua">
            Supreme Mobility
          </span>
        </Link>
      </div>

      <nav className="flex flex-1 flex-col gap-1.5 py-5">
        {navigation.map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch
              className={cn(
                "group flex items-center gap-3 rounded-[18px] px-3.5 py-3 transition",
                active
                  ? "bg-[#162033] text-white shadow-[0_16px_36px_-24px_rgba(22,32,51,0.5)] dark:bg-aqua dark:text-void dark:shadow-[0_8px_24px_-8px_rgba(118,171,174,0.4)] dark:ring-1 dark:ring-aqua/50"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-950 dark:text-frost/55 dark:hover:bg-aqua/10 dark:hover:text-frost"
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-[16px] transition",
                  active
                    ? "bg-white/12 text-white dark:bg-transparent dark:text-void"
                    : "bg-slate-100 text-slate-700 dark:bg-void/60 dark:text-frost/70"
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="text-sm font-medium">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <form action="/api/auth/logout" method="post" className="pt-2">
        <Button type="submit" variant="secondary" className="w-full justify-center">
          Logout
        </Button>
      </form>
    </aside>
  );
}
