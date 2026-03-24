function Skeleton({
  className
}: {
  className: string;
}) {
  return <div className={`animate-pulse rounded-[18px] bg-slate-200/80 dark:bg-white/10 ${className}`} />;
}

export default function Loading() {
  return (
    <main className="min-h-screen px-4 py-5 sm:px-6 lg:px-8">
      <div className="mx-auto grid max-w-[1360px] gap-6 lg:grid-cols-[268px_minmax(0,1fr)]">
        <aside className="hidden rounded-[28px] border border-slate-200/85 bg-white/84 p-5 shadow-[0_28px_68px_-40px_rgba(15,23,42,0.28)] lg:flex lg:flex-col dark:border-white/10 dark:bg-slate-950/78">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="mt-4 h-24 w-full" />
          <div className="mt-8 space-y-2">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
          <Skeleton className="mt-auto h-11 w-full" />
        </aside>

          <div className="space-y-8">
            <div className="rounded-[24px] border border-slate-200/80 bg-white/80 px-6 py-6 shadow-[0_24px_54px_-42px_rgba(15,23,42,0.42)] dark:border-white/10 dark:bg-slate-950/72">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="mt-4 h-10 w-48" />
              <Skeleton className="mt-3 h-4 w-full max-w-2xl" />
            </div>

            <section className="space-y-6">
            <div className="rounded-[24px] border border-slate-200/85 bg-white/90 p-6 shadow-[0_28px_70px_-40px_rgba(15,23,42,0.28)] dark:border-white/10 dark:bg-slate-950/80 md:p-8">
              <Skeleton className="h-6 w-32" />
              <Skeleton className="mt-3 h-4 w-80 max-w-full" />
              <Skeleton className="mt-6 h-11 w-32" />
            </div>

            <div className="rounded-[24px] border border-slate-200/85 bg-white/90 p-6 shadow-[0_28px_70px_-40px_rgba(15,23,42,0.28)] dark:border-white/10 dark:bg-slate-950/80 md:p-8">
              <Skeleton className="h-6 w-44" />
              <Skeleton className="mt-3 h-4 w-96 max-w-full" />
              <div className="mt-6 overflow-hidden rounded-[20px] border border-slate-200/80 dark:border-white/10">
                <div className="border-b border-slate-200/80 bg-slate-50/80 px-5 py-3.5 dark:border-white/10 dark:bg-white/5">
                  <Skeleton className="h-3 w-full" />
                </div>
                <div className="space-y-3 px-5 py-4">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
