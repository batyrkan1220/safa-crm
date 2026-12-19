'use client';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { dismissJob, useJobs, type Job } from '@/lib/progress';

const fmt = (n: number) => n.toLocaleString('ru-RU');

function eta(j: Job) {
  if (j.status !== 'run' || !j.done || !j.total) return '';
  const spent = (Date.now() - j.startedAt) / 1000;
  const left = Math.max(0, Math.round((spent / j.done) * (j.total - j.done)));
  if (left < 2) return 'почти готово';
  return left < 60 ? `осталось ~${left} с` : `осталось ~${Math.ceil(left / 60)} мин`;
}

/** Ұзақ әрекеттердің прогресс карточкалары (экранның төменгі оң жағы) */
export function ProgressHost() {
  const jobs = useJobs();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!jobs.some((j) => j.status === 'run')) return;
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [jobs]);
  if (!jobs.length) return null;
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex w-[340px] max-w-[calc(100vw-90px)] flex-col gap-2">
      {jobs.map((j) => {
        const pct = j.total ? Math.round((j.done / j.total) * 100) : j.status === 'ok' ? 100 : 0;
        return (
          <div key={j.id} className="overflow-hidden rounded-lg border border-amo-border bg-amo-panel shadow-xl">
            <div className="flex items-start gap-3 px-4 pb-2 pt-3">
              <div
                className={clsx(
                  'mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                  j.status === 'ok' ? 'bg-green-500/15 text-green-500' : j.status === 'error' ? 'bg-red-500/15 text-red-500' : 'bg-amo-blue/15 text-amo-link',
                )}
              >
                {j.status === 'ok' ? '✓' : j.status === 'error' ? '!' : j.total ? `${pct}%` : <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-amo-text">{j.title}</div>
                <div className="mt-0.5 text-xs text-amo-muted">
                  {j.status === 'error'
                    ? <span className="text-red-500">{j.message}</span>
                    : j.status === 'ok'
                      ? j.message ?? 'Готово'
                      : j.total
                        ? `${fmt(j.done)} из ${fmt(j.total)} · ${eta(j) || 'выполняется…'}`
                        : 'выполняется…'}
                </div>
              </div>
              {j.status !== 'run' && (
                <button onClick={() => dismissJob(j.id)} className="text-lg leading-none text-amo-muted hover:text-amo-text">×</button>
              )}
            </div>
            <div className="h-1.5 bg-amo-border/60">
              <div
                className={clsx(
                  'h-full transition-[width] duration-300',
                  j.status === 'ok' ? 'bg-green-500' : j.status === 'error' ? 'bg-red-500' : 'progress-stripes bg-amo-blue',
                  !j.total && j.status === 'run' && 'w-1/3 animate-[indeterminate_1.2s_ease-in-out_infinite]',
                )}
                style={j.total || j.status !== 'run' ? { width: `${j.status === 'run' ? pct : 100}%` } : undefined}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Беттер арасында ауысқанда жоғарыдағы жіңішке жүктелу жолағы */
export function RouteProgress() {
  const path = usePathname();
  const search = useSearchParams();
  const [w, setW] = useState(0);
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Сілтемені басқанда — жолақ басталады
  useEffect(() => {
    const start = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as HTMLElement).closest('a');
      if (!a || a.target === '_blank' || !a.href.startsWith(location.origin)) return;
      const url = new URL(a.href);
      if (url.pathname === location.pathname && url.search === location.search) return;
      setOn(true);
      setW(12);
      if (timer.current) clearInterval(timer.current);
      timer.current = setInterval(() => setW((x) => (x < 85 ? x + (90 - x) * 0.12 : x)), 200);
    };
    document.addEventListener('click', start, true);
    return () => document.removeEventListener('click', start, true);
  }, []);

  // Бет ауысқанда — 100% және жасыру
  useEffect(() => {
    if (!on) return;
    if (timer.current) clearInterval(timer.current);
    setW(100);
    const t = setTimeout(() => {
      setOn(false);
      setW(0);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, search]);

  if (!on) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-[3px]">
      <div className="h-full bg-gradient-to-r from-amo-blue to-amo-link shadow-[0_0_8px_rgb(var(--amo-blue))] transition-[width] duration-200" style={{ width: `${w}%` }} />
    </div>
  );
}
