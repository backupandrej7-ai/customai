"use client";

import { Monitor, MoonStar, SunMedium } from "lucide-react";
import { useTheme } from "@/components/theme/theme-provider";
import { cn } from "@/lib/ui";

const options = [
  { value: "light", label: "Light", icon: SunMedium },
  { value: "dark", label: "Dark", icon: MoonStar },
  { value: "system", label: "System", icon: Monitor }
] as const;

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="inline-flex flex-wrap items-center gap-2 rounded-[20px] border border-slate-200/85 bg-slate-50/80 p-2 dark:border-aqua/25 dark:bg-panel/95">
      {options.map((option) => {
        const Icon = option.icon;
        const active = theme === option.value;

        return (
          <button
            key={option.value}
            type="button"
            onClick={() => setTheme(option.value)}
            className={cn(
              "inline-flex min-w-[104px] items-center justify-center gap-2 rounded-[16px] px-3 py-2 text-sm font-medium transition",
              active
                ? "bg-[#162033] text-white shadow-[0_16px_34px_-24px_rgba(22,32,51,0.6)] dark:bg-aqua dark:text-void dark:shadow-[0_8px_20px_-8px_rgba(118,171,174,0.4)]"
                : "text-slate-500 hover:bg-white hover:text-slate-900 dark:text-frost/55 dark:hover:bg-aqua/10 dark:hover:text-frost"
            )}
          >
            <Icon className="h-4 w-4" />
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
