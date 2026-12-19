'use client';
/** Браузер қателерін серверге жіберу (минутына 10-нан көп емес, бірдей қате бір рет) */
const sent = new Map<string, number>();
let windowStart = Date.now();
let inWindow = 0;

export function reportError(message: string, opts: { area?: string; stack?: string; context?: Record<string, unknown> } = {}) {
  try {
    const key = (opts.area ?? '') + '|' + message;
    const now = Date.now();
    if ((sent.get(key) ?? 0) > now - 60_000) return;
    if (now - windowStart > 60_000) { windowStart = now; inWindow = 0; }
    if (++inWindow > 10) return;
    sent.set(key, now);
    fetch('/api/errors', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ message, area: opts.area ?? 'browser', stack: opts.stack, url: location.pathname + location.search, context: opts.context }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* хабарлаудың өзі қате бермеуі керек */
  }
}
