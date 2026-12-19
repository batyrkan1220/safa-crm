/** Беттер арасында ауысқанда бірден көрінетін жүктелу беті: жоғарыда жылжымалы жолақ + бет қаңқасы */
export default function Loading() {
  return (
    <div className="relative flex h-screen flex-col">
      <div className="absolute inset-x-0 top-0 z-10 h-[3px] overflow-hidden bg-amo-blue/15">
        <div className="h-full w-1/3 animate-[indeterminate_1.1s_ease-in-out_infinite] bg-gradient-to-r from-amo-blue to-amo-link" />
      </div>
      <div className="flex h-16 shrink-0 items-center gap-4 border-b border-amo-border bg-amo-panel px-6">
        <div className="h-4 w-40 animate-pulse rounded bg-amo-border" />
        <div className="h-8 flex-1 animate-pulse rounded-md bg-amo-border/50" />
        <div className="h-8 w-28 animate-pulse rounded-md bg-amo-blue/30" />
      </div>
      <div className="flex flex-1 gap-2.5 overflow-hidden px-3 pt-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="kanban-col space-y-1.5">
            <div className="mx-auto h-3 w-28 animate-pulse rounded bg-amo-border" />
            <div className="mx-auto mb-3 h-2 w-20 animate-pulse rounded bg-amo-border/60" />
            <div className="h-1 rounded-full bg-amo-border" />
            {Array.from({ length: 6 - (i % 3) }).map((__, j) => (
              <div key={j} className="space-y-2 rounded-sm border border-amo-border bg-amo-panel p-2.5" style={{ animationDelay: `${(i + j) * 80}ms` }}>
                <div className="flex justify-between">
                  <div className="h-2.5 w-24 animate-pulse rounded bg-amo-border" />
                  <div className="h-2.5 w-14 animate-pulse rounded bg-amo-border/70" />
                </div>
                <div className="h-3 w-40 animate-pulse rounded bg-amo-link/25" />
                <div className="h-4 w-32 animate-pulse rounded-sm bg-amo-border/60" />
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-8 flex justify-center">
        <div className="flex items-center gap-2 rounded-full border border-amo-border bg-amo-panel px-4 py-2 text-sm text-amo-muted shadow-lg">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-amo-link border-t-transparent" />
          Загрузка…
        </div>
      </div>
    </div>
  );
}
