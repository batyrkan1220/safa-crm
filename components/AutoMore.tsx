'use client';
import { useEffect, useRef } from 'react';

/**
 * Шексіз айналдыру: тізімнің соңына жеткенде келесі бетті өзі жүктейді.
 * «Показать ещё» батырмасы жоқ — тек «Загружается…» анимациясы көрінеді.
 * count — қазір жүктелген жолдар саны: ол өзгермейінше қайта сұрамайды (қайталанып кетпейді).
 */
export function AutoMore({ hasMore, count, onMore, className }: { hasMore: boolean; count: number; onMore: () => unknown; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const asked = useRef<number | null>(null);
  const fn = useRef(onMore);
  useEffect(() => { fn.current = onMore; });

  useEffect(() => {
    const el = ref.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver(
      (ents) => {
        if (!ents.some((e) => e.isIntersecting) || asked.current === count) return;
        asked.current = count;
        fn.current();
      },
      { rootMargin: '800px 0px' },
    );
    io.observe(el); // count өзгергенде қайта бақылайды: әлі көрініп тұрса — тағы жүктейді
    return () => io.disconnect();
  }, [hasMore, count]);

  if (!hasMore) return null;
  return (
    <div ref={ref} className={className ?? 'flex items-center justify-center gap-2 py-4 text-xs text-amo-muted'}>
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-amo-blue/30 border-t-amo-blue" />
      Загружается…
    </div>
  );
}
