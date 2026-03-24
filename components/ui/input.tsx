import * as React from "react";
import { cn } from "@/lib/ui";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return (
      <input
        ref={ref}
        className={cn(
          "h-12 w-full rounded-[18px] border border-slate-200/90 bg-white/95 px-4 text-sm text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition placeholder:text-slate-400 hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/12 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:border-white/10 dark:bg-slate-950/85 dark:text-slate-100 dark:placeholder:text-slate-500 dark:shadow-none dark:hover:border-white/15 dark:focus-visible:ring-white/18 dark:focus-visible:ring-offset-slate-950",
          className
        )}
        {...props}
      />
    );
  }
);
