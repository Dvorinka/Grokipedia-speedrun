import { Skeleton } from "@/components/ui/skeleton";

export default function ArticleLoading() {
  return (
    <div className="flex w-full flex-1 flex-col gap-8 lg:flex-row lg:items-start lg:gap-10">
      <aside className="sticky top-24 hidden w-60 flex-shrink-0 lg:block">
        <div className="rounded-2xl border border-border/70 bg-slate-950/70 px-3 py-4 text-sm shadow-sm">
          <Skeleton className="mb-3 h-3 w-24" />
          <div className="space-y-2">
            <Skeleton className="h-2 w-40" />
            <Skeleton className="h-2 w-32" />
            <Skeleton className="h-2 w-20" />
          </div>
        </div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col gap-6 rounded-3xl border border-border/70 bg-slate-950/70 p-5 shadow-lg">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-full max-w-md" />
        </div>
        <section className="flex flex-col gap-3">
          <Skeleton className="h-4 w-40" />
          <div className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-slate-950/70 p-3">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        </section>
        <section className="flex flex-col gap-3">
          <Skeleton className="h-4 w-40" />
          <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-slate-950/70 p-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        </section>
      </div>
    </div>
  );
}
