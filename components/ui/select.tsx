import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/ui";

export const Select = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, ...props }, ref) {
    return (
      <div className="relative w-full">
        <select
          ref={ref}
          className={cn(
            "h-12 w-full appearance-none rounded-[18px] border border-slate-200/90 bg-white/95 px-4 pr-11 text-sm text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/12 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:border-white/10 dark:bg-slate-950/85 dark:text-slate-100 dark:hover:border-white/15 dark:focus-visible:ring-white/18 dark:focus-visible:ring-offset-slate-950",
            className
          )}
          {...props}
        />
        <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500" />
      </div>
    );
  }
);
