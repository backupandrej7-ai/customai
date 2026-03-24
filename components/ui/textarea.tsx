import * as React from "react";
import { cn } from "@/lib/ui";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(
        "min-h-[120px] w-full rounded-[20px] border border-slate-200/90 bg-white/95 px-4 py-3.5 text-sm text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition placeholder:text-slate-400 hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/12 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:border-white/10 dark:bg-slate-950/85 dark:text-slate-100 dark:placeholder:text-slate-500 dark:shadow-none dark:hover:border-white/15 dark:focus-visible:ring-white/18 dark:focus-visible:ring-offset-slate-950",
        className
      )}
      {...props}
    />
  );
});
