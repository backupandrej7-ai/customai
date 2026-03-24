import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { getCurrentSession } from "@/lib/auth/session";

export const metadata: Metadata = {
  title: "Login"
};

export default async function LoginPage() {
  const session = await getCurrentSession();
  if (session) {
    redirect("/");
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10 sm:px-6 lg:px-8">
      <div className="grid w-full max-w-[1080px] gap-10 lg:grid-cols-[minmax(0,1fr)_460px] lg:items-center">
        <section className="space-y-6">
          <div className="space-y-3">
            <p className="text-[0.72rem] font-semibold uppercase tracking-[0.3em] text-slate-500 dark:text-slate-400">
              Supreme Mobility
            </p>
            <h1 className="max-w-xl text-4xl font-semibold tracking-tight text-slate-950 dark:text-slate-100 sm:text-5xl">
              Secure operational control for Supreme AI
            </h1>
            <p className="max-w-xl text-base leading-8 text-slate-600 dark:text-slate-400">
              Sign in to manage confidential workflows, mailbox rules, and extracted email data in a controlled
              internal workspace.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {[
              "Confidential data handling",
              "Disciplined mailbox rules",
              "Operational continuity"
            ].map((item) => (
              <div
                key={item}
                className="rounded-[20px] border border-slate-200/80 bg-white/72 px-4 py-4 text-sm font-medium text-slate-700 shadow-[0_18px_40px_-34px_rgba(15,23,42,0.28)] dark:border-white/10 dark:bg-slate-950/60 dark:text-slate-200"
              >
                {item}
              </div>
            ))}
          </div>
        </section>

        <div className="space-y-6">
          <div className="space-y-2 text-center lg:text-left">
            <p className="text-[0.72rem] font-semibold uppercase tracking-[0.28em] text-slate-500 dark:text-slate-400">
              Supreme AI
            </p>
            <h2 className="text-3xl font-semibold tracking-tight text-slate-950 dark:text-slate-100">Welcome back</h2>
          </div>
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
