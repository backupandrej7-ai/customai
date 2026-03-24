import type { HTMLAttributes } from "react";
import { cn } from "@/lib/ui";

export function Card({
  className,
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-[24px] border border-slate-200/85 bg-white/90 shadow-[0_28px_70px_-40px_rgba(15,23,42,0.28)] ring-1 ring-inset ring-white/75 backdrop-blur-xl dark:border-white/10 dark:bg-slate-950/80 dark:ring-white/5 dark:shadow-[0_28px_72px_-38px_rgba(0,0,0,0.72)]",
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
  return <h3 className={cn("text-lg font-semibold tracking-tight text-slate-950 dark:text-slate-100", className)} {...props} />;
}

export function CardDescription({
  className,
  ...props
}: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={cn("text-sm leading-6 text-slate-600 dark:text-slate-400 md:max-w-[64ch]", className)} {...props} />;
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
