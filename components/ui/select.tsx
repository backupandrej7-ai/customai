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
            "h-12 w-full appearance-none rounded-[18px] border border-slate-200/90 bg-white px-4 pr-11 text-sm font-medium text-slate-900 shadow-[0_10px_24px_-18px_rgba(15,23,42,0.18)] transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/15 focus-visible:ring-offset-2 focus-visible:ring-offset-white hover:border-slate-300 hover:bg-slate-50 dark:border-aqua/30 dark:bg-panel/90 dark:text-frost/95 dark:hover:border-aqua/50 dark:hover:bg-panel dark:focus-visible:ring-aqua/45 dark:focus-visible:ring-offset-panel",
            className
          )}
          {...props}
        />
        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 dark:text-frost/45">
          <ChevronDown className="h-4 w-4" />
        </span>
      </div>
    );
  }
);
