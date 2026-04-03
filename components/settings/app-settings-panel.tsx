"use client";

import Link from "next/link";
import { Bot, MoonStar, User } from "lucide-react";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function AppSettingsPanel({ adminEmail }: { adminEmail: string }) {
  return (
    <div className="max-w-2xl space-y-6">
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border border-slate-200/80 bg-white text-slate-700 dark:border-aqua/25 dark:bg-void dark:text-frost">
              <MoonStar className="h-5 w-5" />
            </div>
            <div>
              <CardTitle>Appearance</CardTitle>
              <CardDescription>Choose the theme mode that best fits your review environment.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-6">
          <ThemeToggle />
          <p className="text-sm leading-7 text-slate-600 dark:text-slate-400">
            System mode follows the device preference while preserving the app&apos;s restrained operational styling.
          </p>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border border-slate-200/80 bg-white text-slate-700 dark:border-aqua/25 dark:bg-void dark:text-frost">
              <User className="h-5 w-5" />
            </div>
            <div>
              <CardTitle>Admin email</CardTitle>
              <CardDescription>The primary workspace administrator on record.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-6">
          <Input value={adminEmail} readOnly aria-readonly="true" />
          <p className="text-sm leading-7 text-slate-600 dark:text-slate-400">
            This address is used as the authenticated admin identity for this workspace.
          </p>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border border-slate-200/80 bg-white text-slate-700 dark:border-aqua/25 dark:bg-void dark:text-frost">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <CardTitle>AI settings</CardTitle>
              <CardDescription>Review model routing and execution policy for this workspace.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-6">
          <p className="text-sm leading-7 text-slate-600 dark:text-slate-400">
            Open the dedicated AI settings screen to change model routes, fallback behavior, and approval policy.
          </p>
          <Link
            href="/settings/ai"
            className="inline-flex h-11 items-center justify-center rounded-[18px] border border-slate-200/90 bg-white/95 px-4 text-sm font-medium text-slate-900 shadow-[0_10px_24px_-18px_rgba(15,23,42,0.34)] transition hover:border-slate-300 hover:bg-slate-50 dark:border-aqua/30 dark:bg-void/80 dark:text-frost/90 dark:hover:border-aqua/50 dark:hover:bg-panel/95"
          >
            Open AI settings
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
