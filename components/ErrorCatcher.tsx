'use client';
import { useEffect } from 'react';
import { reportError } from '@/lib/errorReporter';

/** Ұсталмаған JS қателері мен уәделерді журналға жібереді */
export function ErrorCatcher() {
  useEffect(() => {
    const onErr = (e: ErrorEvent) => {
      if (!e.message || /ResizeObserver loop|Script error\.?$/.test(e.message)) return;
      reportError(e.message, { area: 'browser', stack: e.error?.stack });
    };
    const onRej = (e: PromiseRejectionEvent) => {
      const r = e.reason;
      const msg = r instanceof Error ? r.message : typeof r === 'string' ? r : JSON.stringify(r ?? '');
      if (!msg || /AbortError|The user aborted/.test(msg)) return;
      reportError(msg, { area: 'browser', stack: r?.stack });
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
  }, []);
  return null;
}
