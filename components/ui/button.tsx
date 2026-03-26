import * as React from "react";
import { cn } from "@/lib/ui";

const buttonVariants = {
  default:
    "bg-[#162033] text-white shadow-[0_18px_38px_-22px_rgba(22,32,51,0.5)] hover:bg-[#1f2b40] dark:bg-aqua dark:text-void dark:shadow-[0_10px_28px_-10px_rgba(118,171,174,0.45)] dark:hover:brightness-110",
  secondary:
    "border border-slate-200/90 bg-white/95 text-slate-900 shadow-[0_10px_24px_-18px_rgba(15,23,42,0.34)] hover:border-slate-300 hover:bg-slate-50 dark:border-aqua/30 dark:bg-void/80 dark:text-frost/90 dark:hover:border-aqua/50 dark:hover:bg-panel/95",
  outline:
    "border border-slate-300/90 bg-transparent text-slate-700 hover:border-slate-400 hover:bg-white/70 dark:border-aqua/35 dark:text-frost/90 dark:hover:border-aqua/55 dark:hover:bg-aqua/10",
  ghost:
    "text-slate-700 hover:bg-slate-100/80 dark:text-frost/85 dark:hover:bg-aqua/10",
  danger:
    "bg-rose-600 text-white shadow-[0_12px_30px_-16px_rgba(225,29,72,0.65)] hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400"
} as const;

const buttonSizes = {
  default: "h-11 rounded-[18px] px-4",
  sm: "h-9 rounded-[14px] px-3.5 text-xs",
  lg: "h-12 rounded-[18px] px-5 text-sm",
  icon: "h-11 w-11 rounded-[18px]"
} as const;

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof buttonVariants;
  size?: keyof typeof buttonSizes;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = "default", size = "default", ...props },
  ref
) {
  return (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/15 focus-visible:ring-offset-2 focus-visible:ring-offset-white disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 dark:focus-visible:ring-aqua/45 dark:focus-visible:ring-offset-panel",
        buttonVariants[variant],
        buttonSizes[size],
        className
      )}
      {...props}
    />
  );
});
