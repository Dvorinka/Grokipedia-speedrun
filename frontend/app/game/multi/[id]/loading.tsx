import { Skeleton } from "@/components/ui/skeleton";

export default function MultiGameLoading() {
  return (
    <div className="flex w-full flex-1 flex-col gap-8">
      <section className="flex flex-col gap-2">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-7 w-56" />
        <Skeleton className="h-4 w-full max-w-md" />
      </section>

      <div className="flex flex-col gap-6 rounded-3xl border border-border/70 bg-slate-950/70 p-5 shadow-lg lg:flex-row lg:items-start lg:gap-10">
        <aside className="sticky top-24 hidden w-64 flex-shrink-0 text-sm lg:block">
          <div className="mb-4 space-y-2 rounded-2xl border border-border/70 bg-slate-950/80 p-3 shadow-md">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-28" />
          </div>
          <div className="space-y-2 rounded-2xl border border-border/70 bg-slate-950/80 p-3 shadow-md">
            <Skeleton className="h-3 w-16" />
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton key={index} className="h-3 w-full" />
            ))}
          </div>
          <div className="mt-4 space-y-2 rounded-2xl border border-border/70 bg-slate-950/80 p-3 shadow-md">
            <Skeleton className="h-3 w-20" />
            {Array.from({ length: 5 }).map((_, index) => (
              <Skeleton key={index} className="h-3 w-full" />
            ))}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-6">
          <div className="flex flex-col gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-6 w-56" />
          </div>
          <section className="flex flex-col gap-3">
            <Skeleton className="h-4 w-40" />
            <div className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-slate-950/80 p-3">
              {Array.from({ length: 5 }).map((_, index) => (
                <Skeleton key={index} className="h-4 w-full" />
              ))}
            </div>
          </section>
          <section className="flex flex-col gap-3">
            <Skeleton className="h-4 w-40" />
            <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-slate-950/80 p-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-4 w-full" />
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
