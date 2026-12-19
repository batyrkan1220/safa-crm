'use client';
let t: ReturnType<typeof setTimeout> | null = null;
/**
 * Этап / жауапты ауысқан соң: базада кезекке түскен Salesbot-тарды крон (2 мин) күтпей бірден іске қосу.
 * Бірнеше өзгеріс қатар болса — бір сұраныс.
 */
export function kickBots() {
  if (typeof window === 'undefined') return;
  if (t) clearTimeout(t);
  t = setTimeout(() => {
    t = null;
    fetch('/api/bots/kick', { method: 'POST' }).catch(() => null);
  }, 800);
}
