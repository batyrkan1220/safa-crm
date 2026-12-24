'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sb } from '@/lib/supabase/client';
import { AuthShell, Logo } from '@/components/AuthShell';
import { slugOk, suggestSlug, TRIAL_DAYS } from '@/lib/tenantSlug';

const ROOT = process.env.NEXT_PUBLIC_ROOT_DOMAIN;

/** Жаңа компанияны тіркеу: 14 күн тегін. Компания өз адресін алады (safa → safa.домен), барлық деректері бөлек. */
function SignupForm() {
  const router = useRouter();
  const [company, setCompany] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugState, setSlugState] = useState<{ free: boolean | null; reason: string | null }>({ free: null, reason: null });
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [stage, setStage] = useState('');
  const checkT = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Атаудан адрес ұсыну (қолмен өзгертпесе)
  useEffect(() => {
    if (!slugTouched) setSlug(suggestSlug(company));
  }, [company, slugTouched]);

  // Адрес бос па — терген сайын тексеру
  useEffect(() => {
    if (checkT.current) clearTimeout(checkT.current);
    if (!slug) return setSlugState({ free: null, reason: null });
    if (!slugOk(slug)) return setSlugState({ free: false, reason: 'Латинские буквы, цифры и дефис, от 3 символов' });
    checkT.current = setTimeout(() => {
      fetch(`/api/signup?slug=${encodeURIComponent(slug)}`).then((r) => r.json()).then((j) => setSlugState({ free: !!j.free, reason: j.reason ?? null })).catch(() => null);
    }, 350);
  }, [slug]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (slugState.free === false) return setError(slugState.reason ?? 'Адрес недоступен');
    setLoading(true);
    setStage('Создаём компанию…');
    const r = await fetch('/api/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ company, slug, name, email, password }),
    }).then((x) => x.json()).catch(() => ({ error: 'Нет соединения с сервером' }));
    if (r.error) {
      setLoading(false);
      setStage('');
      return setError(r.error);
    }
    setStage('Входим в аккаунт…');
    // Бірден кіру
    const { error: e2 } = await sb().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (e2) {
      setLoading(false);
      return router.push('/login');
    }
    if (ROOT && !window.location.hostname.startsWith(slug + '.')) {
      // Жаңа адрестің SSL-і дайын болғанша күтеміз — қате беті шықпасын
      const base = `${window.location.protocol}//${slug}.${ROOT}`;
      setStage(`Готовим адрес ${slug}.${ROOT}…`);
      for (let i = 0; i < 60; i++) {
        const ok = await fetch(`${base}/api/tenant?slug=${slug}&t=${Date.now()}`, { mode: 'no-cors', cache: 'no-store' }).then(() => true).catch(() => false);
        if (ok) break;
        await new Promise((res) => setTimeout(res, 2000));
      }
      window.location.href = `${base}/dashboard`;
    }
    else {
      router.push('/dashboard');
      router.refresh();
    }
  }

  const field = 'w-full rounded-lg border border-slate-300 bg-[#fff] px-3.5 py-2.5 text-[15px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-amo-blue focus:ring-4 focus:ring-amo-blue/15';
  return (
    <form onSubmit={submit} className="w-full max-w-[420px]">
      <div className="mb-8 lg:hidden">
        <Logo />
      </div>
      <h1 className="text-[28px] font-bold tracking-tight text-slate-900">Регистрация компании</h1>
      <p className="mb-6 mt-1.5 text-sm text-slate-500">{TRIAL_DAYS} дней бесплатно, без карты. Данные вашей компании хранятся отдельно и недоступны другим.</p>

      <label className="mb-4 block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Название компании</span>
        <input className={field} placeholder="Например, Safa Group" value={company} onChange={(e) => setCompany(e.target.value)} required autoFocus />
      </label>

      <label className="mb-4 block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Адрес аккаунта</span>
        <span className="flex items-stretch overflow-hidden rounded-lg border border-slate-300 focus-within:border-amo-blue focus-within:ring-4 focus-within:ring-amo-blue/15">
          <input
            className="min-w-0 flex-1 bg-[#fff] px-3.5 py-2.5 text-[15px] text-slate-900 outline-none"
            placeholder="safa"
            value={slug}
            onChange={(e) => { setSlugTouched(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')); }}
            required
          />
          {ROOT && <span className="flex items-center bg-slate-50 px-3 text-sm text-slate-500">.{ROOT}</span>}
        </span>
        <span className={'mt-1 block text-xs ' + (slugState.free === false ? 'text-red-600' : slugState.free ? 'text-green-600' : 'text-slate-400')}>
          {slugState.free === false ? slugState.reason : slugState.free ? '✓ Адрес свободен' : 'Ваш адрес в CRM. Изменить потом нельзя.'}
        </span>
      </label>

      <label className="mb-4 block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Ваше имя</span>
        <input className={field} placeholder="Имя и фамилия" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
      </label>
      <label className="mb-4 block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Email</span>
        <input className={field} type="email" placeholder="name@company.kz" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
      </label>
      <label className="mb-2 block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Пароль</span>
        <span className="relative block">
          <input className={field + ' pr-12'} type={show ? 'text' : 'password'} placeholder="Не меньше 8 символов" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 px-3.5 text-[13px] text-slate-500 hover:text-slate-800" tabIndex={-1}>
            {show ? 'Скрыть' : 'Показать'}
          </button>
        </span>
      </label>

      {loading && stage.startsWith('Готовим') && <div className="mt-3 rounded-lg bg-amo-blue/[0.07] px-3.5 py-2.5 text-sm text-slate-600">Компания создана ✓ Подключаем защищённый адрес — обычно это занимает до 30 секунд.</div>}
      {error && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</div>}

      <button
        disabled={loading}
        className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-amo-blue py-3 text-[15px] font-semibold text-white shadow-lg shadow-amo-blue/25 transition hover:brightness-110 disabled:opacity-60"
      >
        {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
        {loading && stage ? stage : 'Создать компанию'}
      </button>
      <div className="mt-6 text-center text-sm text-slate-500">
        Уже есть аккаунт? <a href="/login" className="text-amo-blue hover:underline">Войти</a>
      </div>
    </form>
  );
}

export default function SignupPage() {
  return (
    <AuthShell>
      <SignupForm />
    </AuthShell>
  );
}
