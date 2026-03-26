import type { HTMLAttributes } from "react";
import { cn } from "@/lib/ui";

export function Card({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-[24px] border border-slate-200/85 bg-white/90 shadow-[0_28px_70px_-40px_rgba(15,23,42,0.28)] ring-1 ring-inset ring-white/75 backdrop-blur-xl dark:border-aqua/30 dark:bg-panel dark:ring-aqua/15 dark:shadow-[0_20px_48px_-20px_rgba(34,40,49,0.55)]",
        className
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-2.5 p-6 md:p-8", className)} {...props} />;
}

export function CardTitle({
  className,
  ...props
}: HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-lg font-semibold tracking-tight text-slate-950 dark:text-frost", className)} {...props} />;
}

export function CardDescription({
  className,
  ...props
}: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm leading-6 text-slate-600 dark:text-frost/75 md:max-w-[64ch]", className)} {...props} />;
}

export function CardContent({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("px-6 pb-6 md:px-8 md:pb-8", className)} {...props} />;
}

export function CardFooter({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex items-center gap-3 px-6 pb-6 md:px-8 md:pb-8", className)} {...props} />;
}
