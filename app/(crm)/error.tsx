'use client';
import { useEffect } from 'react';
import { reportError } from '@/lib/errorReporter';

/** Бет құлаған кезде: қате журналға жазылады, пайдаланушыға «қайта жүктеу» батырмасы */
export default function CrmError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportError(error.message || 'Ошибка страницы', { area: 'page', stack: error.stack, context: { digest: error.digest } });
  }, [error]);
  return (
    <div className="flex min-h-[70vh] items-center justify-center p-6">
      <div className="max-w-md rounded-xl border border-amo-border bg-amo-panel p-6 text-center shadow-lg">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15 text-2xl text-red-500">!</div>
        <div className="text-lg font-semibold text-amo-text">Что-то пошло не так</div>
        <div className="mt-1 text-sm text-amo-muted">Ошибка уже отправлена администратору. Попробуйте обновить страницу.</div>
        <div className="mt-4 flex justify-center gap-2">
          <button onClick={reset} className="rounded-md bg-amo-blue px-4 py-1.5 text-sm font-semibold text-white">Повторить</button>
          <button onClick={() => location.reload()} className="rounded-md border border-amo-border px-4 py-1.5 text-sm">Обновить страницу</button>
        </div>
      </div>
    </div>
  );
}
