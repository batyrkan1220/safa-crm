/** Беттер арасында ауысқанда бірден көрінетін қаңқа (amo-дағыдай лезде жауап) */
export default function Loading() {
  return (
    <div className="flex h-screen flex-col">
      <div className="flex h-16 shrink-0 items-center gap-4 border-b border-amo-border bg-white px-6">
        <div className="h-4 w-40 animate-pulse rounded bg-amo-border" />
        <div className="h-8 flex-1 animate-pulse rounded bg-amo-border/50" />
        <div className="h-8 w-28 animate-pulse rounded bg-amo-blue/40" />
      </div>
      <div className="flex flex-1 gap-3 overflow-hidden p-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="w-[304px] shrink-0 space-y-2">
            <div className="mx-auto h-3 w-32 animate-pulse rounded bg-amo-border" />
            {Array.from({ length: 5 }).map((__, j) => (
              <div key={j} className="h-24 animate-pulse rounded border border-amo-border bg-white" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
