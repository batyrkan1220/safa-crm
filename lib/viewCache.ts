/**
 * Беттер арасындағы жылдам кэш: бетке қайта келгенде соңғы көрген деректер бірден шығады,
 * артынан үнсіз жаңарады (stale-while-revalidate). Жадта + sessionStorage-та (бет жаңартылса да қалады).
 */
const mem = new Map<string, { t: number; v: unknown }>();
const MAX_AGE = 30 * 60 * 1000;

export function cacheGet<T>(key: string): T | null {
  const m = mem.get(key);
  if (m && Date.now() - m.t < MAX_AGE) return m.v as T;
  try {
    const raw = sessionStorage.getItem('vc:' + key);
    if (!raw) return null;
    const p = JSON.parse(raw) as { t: number; v: T };
    if (Date.now() - p.t > MAX_AGE) return null;
    mem.set(key, p);
    return p.v;
  } catch {
    return null;
  }
}

export function cacheSet(key: string, v: unknown) {
  const e = { t: Date.now(), v };
  mem.set(key, e);
  try {
    const s = JSON.stringify(e);
    if (s.length < 1_500_000) sessionStorage.setItem('vc:' + key, s);
  } catch {
    // Орын толса — ескі кэшті тазалап, тек жадта қалдырамыз
    try {
      Object.keys(sessionStorage).filter((k) => k.startsWith('vc:')).forEach((k) => sessionStorage.removeItem(k));
    } catch { /* */ }
  }
}
