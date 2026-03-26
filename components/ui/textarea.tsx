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
        "min-h-[120px] w-full rounded-[20px] border border-slate-200/90 bg-white/95 px-4 py-3.5 text-sm text-slate-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)] transition placeholder:text-slate-400 hover:border-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/12 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:border-aqua/25 dark:bg-void/90 dark:text-frost dark:placeholder:text-frost/45 dark:shadow-none dark:hover:border-aqua/40 dark:focus-visible:ring-aqua/40 dark:focus-visible:ring-offset-panel",
        className
      )}
      {...props}
    />
  );
});
