"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  async function handleSubmit() {
    setMessage(null);
    const trimmedEmail = email.trim();
    const hints: string[] = [];
    if (!trimmedEmail) hints.push("Email is required.");
    if (!password) hints.push("Password is required.");
    if (hints.length) {
      setMessage(hints.join(" "));
      return;
    }

    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        email: trimmedEmail,
        password
      })
    });

    const payload = await response.json();
    if (!payload.ok) {
      setMessage(payload.error?.message ?? "Login failed.");
      return;
    }

    router.push("/");
    router.refresh();
  }

  return (
    <Card className="w-full max-w-[460px] overflow-hidden">
      <CardHeader className="border-b border-slate-200/80 bg-slate-50/55 dark:border-white/10 dark:bg-white/5">
        <div className="space-y-3">
          <div className="text-[0.72rem] font-semibold uppercase tracking-[0.26em] text-slate-500 dark:text-slate-400">
            Secure access
          </div>
          <div>
            <CardTitle className="text-[1.7rem]">Sign in</CardTitle>
            <CardDescription>Use your authorized admin account to access the workspace.</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="pt-6">
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            startTransition(() => {
              void handleSubmit();
            });
          }}
        >
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Admin email</label>
            <Input
              type="email"
              autoComplete="email"
              inputMode="email"
              spellCheck={false}
              placeholder="you@company.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700 dark:text-slate-200">Password</label>
            <Input
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={isPending}>
            {isPending ? "Signing in..." : "Access workspace"}
          </Button>
          <p className="text-xs leading-6 text-slate-500 dark:text-slate-400">
            Access is limited to approved Supreme Mobility administrators.
          </p>
          <div className="min-h-[20px]">
            {message ? <p className="text-sm text-rose-600 dark:text-rose-300">{message}</p> : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
