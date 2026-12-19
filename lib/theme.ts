'use client';
/** Интерфейс тақырыбы: light (әдепкі) / dark / auto (жүйе баптауы бойынша) */
export type Theme = 'light' | 'dark' | 'auto';
export const THEME_KEY = 'crm-ui-theme';

export function getTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'dark' || t === 'auto' || t === 'light') return t;
  } catch {}
  return 'light';
}

let mq: MediaQueryList | null = null;
const onSys = () => document.documentElement.classList.toggle('theme-dark', !!mq?.matches);

export function applyTheme(t: Theme) {
  try { localStorage.setItem(THEME_KEY, t); } catch {}
  // Сервер келесі жолы да дұрыс тақырыпты берсін (жыпылықтамау үшін)
  document.cookie = `${THEME_KEY}=${t};path=/;max-age=31536000;samesite=lax`;
  mq?.removeEventListener('change', onSys);
  mq = null;
  if (t === 'auto') {
    mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', onSys);
    onSys();
  } else document.documentElement.classList.toggle('theme-dark', t === 'dark');
  window.dispatchEvent(new CustomEvent('crm-theme', { detail: t }));
}
