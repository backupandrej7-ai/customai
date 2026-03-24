"use client";

import { MoonStar, User } from "lucide-react";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function AppSettingsPanel({ adminEmail }: { adminEmail: string }) {
  return (
    <div className="max-w-2xl space-y-6">
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border border-slate-200/80 bg-white text-slate-700 dark:border-white/10 dark:bg-slate-950 dark:text-slate-100">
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
            <div className="flex h-12 w-12 items-center justify-center rounded-[18px] border border-slate-200/80 bg-white text-slate-700 dark:border-white/10 dark:bg-slate-950 dark:text-slate-100">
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
    </div>
  );
}
