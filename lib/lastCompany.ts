'use client';
/**
 * Соңғы кірген компаниялар (ucrm.kz негізгі доменінің cookie-інде, барлық субдоменге ортақ).
 * Басты бетте және кіру бетінде «Войти в <Компания>» батырмасы — адам басқа жерге кетіп қалмауы үшін.
 * Тек атауы мен субдомені сақталады (құпия дерек жоқ).
 */
export type LastCompany = { s: string; n: string };
const KEY = 'ucrm_companies';
const root = () => process.env.NEXT_PUBLIC_ROOT_DOMAIN || '';

export function readCompanies(): LastCompany[] {
  if (typeof document === 'undefined') return [];
  const m = document.cookie.match(new RegExp(`(?:^|; )${KEY}=([^;]*)`));
  if (!m) return [];
  try {
    const v = JSON.parse(decodeURIComponent(m[1]));
    return Array.isArray(v) ? v.filter((x) => x && typeof x.s === 'string' && /^[a-z0-9-]+$/.test(x.s) && typeof x.n === 'string').slice(0, 3) : [];
  } catch { return []; }
}

export function rememberCompany(slug: string, name: string) {
  if (typeof document === 'undefined' || !slug) return;
  const list = [{ s: slug, n: (name || slug).slice(0, 60) }, ...readCompanies().filter((x) => x.s !== slug)].slice(0, 3);
  const dom = root() ? `; domain=.${root()}` : '';
  document.cookie = `${KEY}=${encodeURIComponent(JSON.stringify(list))}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax${dom}${location.protocol === 'https:' ? '; secure' : ''}`;
}

export function forgetCompany(slug: string) {
  const list = readCompanies().filter((x) => x.s !== slug);
  const dom = root() ? `; domain=.${root()}` : '';
  document.cookie = `${KEY}=${encodeURIComponent(JSON.stringify(list))}; path=/; max-age=${list.length ? 60 * 60 * 24 * 365 : 0}; samesite=lax${dom}`;
}

/** Компанияның кіру сілтемесі (субдомен) */
export function companyUrl(slug: string, path = '/dashboard') {
  const r = root();
  return r ? `https://${slug}.${r}${path}` : path;
}
