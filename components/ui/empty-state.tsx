import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/ui";

export function EmptyState({
  title,
  description,
  action,
  icon: Icon = Inbox,
  className
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[220px] flex-col items-center justify-center rounded-[24px] border border-dashed border-slate-300/80 bg-[linear-gradient(180deg,rgba(248,250,252,0.92),rgba(255,255,255,0.72))] px-6 py-10 text-center shadow-[0_20px_45px_-38px_rgba(15,23,42,0.45)] dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(15,23,42,0.54),rgba(15,23,42,0.3))]",
        className
      )}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border border-slate-200/90 bg-white shadow-sm shadow-slate-200/60 dark:border-white/10 dark:bg-slate-900">
        <Icon className="h-5 w-5 text-slate-500 dark:text-slate-300" />
      </div>
      <h3 className="mt-4 text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-100">{title}</h3>
      <p className="mt-2 max-w-md text-sm leading-6 text-slate-600 dark:text-slate-400">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
