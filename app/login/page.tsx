'use client';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { sb } from '@/lib/supabase/client';
import { AuthShell, Logo } from '@/components/AuthShell';
import { RecentCompaniesCard } from '@/components/RecentCompanies';

/** Supabase қателерін түсінікті орысша мәтінге айналдыру */
function authError(m: string) {
  if (/invalid login credentials/i.test(m)) return 'Неверный email или пароль';
  if (/email not confirmed/i.test(m)) return 'Email не подтверждён — проверьте почту';
  if (/user already registered/i.test(m)) return 'Пользователь с таким email уже зарегистрирован';
  if (/password should be at least/i.test(m)) return 'Пароль должен быть не короче 6 символов';
  if (/rate limit|too many/i.test(m)) return 'Слишком много попыток. Подождите минуту и попробуйте снова';
  if (/network|fetch/i.test(m)) return 'Нет соединения с сервером. Проверьте интернет';
  return m;
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'in' | 'reset'>('in');
  // Субдоменде кірсе — компания атауы көрсетіледі (safa.domain.com → «SAFA»)
  const [company, setCompany] = useState<string | null>(null);
  const [hostSlug, setHostSlug] = useState<string | null>(null);
  // Жүйеге кіріп тұрған адам кіру бетіне кездейсоқ түссе (мыс. «Назад») — бірден CRM-ге қайтарамыз
  useEffect(() => {
    if (params.get('blocked')) return;
    sb().auth.getSession().then((r: { data: { session: unknown } }) => { if (r.data.session) router.replace(params.get('next') || '/dashboard'); }).catch(() => null);
  }, [params, router]);
  useEffect(() => {
    const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
    const host = window.location.hostname;
    if (root && host.endsWith('.' + root)) {
      const slug = host.slice(0, -root.length - 1);
      setHostSlug(slug);
      fetch(`/api/tenant?slug=${encodeURIComponent(slug)}`).then((r) => r.json()).then((j) => setCompany(j.name ?? null)).catch(() => null);
    }
  }, []);
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setInfo('');
    const supabase = sb();
    if (mode === 'reset') {
      const r = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/profile` });
      setLoading(false);
      if (r.error) return setError(authError(r.error.message));
      return setInfo('Ссылка для восстановления пароля отправлена на почту.');
    }
    const res = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (res.error) return setError(authError(res.error.message));
    router.push(params.get('next') || '/dashboard');
    router.refresh();
  }

  const field = 'w-full rounded-lg border border-slate-300 bg-[#fff] px-3.5 py-2.5 text-[15px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-amo-blue focus:ring-4 focus:ring-amo-blue/15';
  const title = mode === 'in' ? (company ? `Вход в ${company}` : 'Вход в аккаунт') : 'Восстановление пароля';
  const sub = mode === 'in' ? 'Введите email и пароль вашего аккаунта' : 'Пришлём ссылку для смены пароля на почту';

  return (
    <form onSubmit={submit} className="w-full max-w-[400px]">
      <div className="mb-8 lg:hidden">
        <Logo />
      </div>
      {mode === 'in' && <RecentCompaniesCard exclude={hostSlug} title={hostSlug ? 'Вы также входили в' : 'Вы уже работали в uCRM — войдите в свою компанию'} className="mb-7" />}
      <h1 className="text-[28px] font-bold tracking-tight text-slate-900">{title}</h1>
      <p className="mb-7 mt-1.5 text-sm text-slate-500">{sub}</p>

      <label className="mb-4 block">
        <span className="mb-1.5 block text-sm font-medium text-slate-700">Email</span>
        <input className={field} type="email" placeholder="name@company.kz" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" autoFocus />
      </label>
      {mode !== 'reset' && (
        <label className="mb-2 block">
          <span className="mb-1.5 flex items-center justify-between text-sm font-medium text-slate-700">
            Пароль
            {mode === 'in' && (
              <button type="button" onClick={() => { setMode('reset'); setError(''); setInfo(''); }} className="text-[13px] font-normal text-amo-blue hover:underline">
                Забыли пароль?
              </button>
            )}
          </span>
          <span className="relative block">
            <input
              className={field + ' pr-12'}
              type={show ? 'text' : 'password'}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              autoComplete="current-password"
            />
            <button type="button" onClick={() => setShow((s) => !s)} className="absolute inset-y-0 right-0 px-3.5 text-[13px] text-slate-500 hover:text-slate-800" tabIndex={-1}>
              {show ? 'Скрыть' : 'Показать'}
            </button>
          </span>
        </label>
      )}

      {error && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">{error}</div>}
      {info && <div className="mt-3 rounded-lg border border-green-200 bg-green-50 px-3.5 py-2.5 text-sm text-green-700">{info}</div>}

      <button
        disabled={loading}
        className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-amo-blue py-3 text-[15px] font-semibold text-white shadow-lg shadow-amo-blue/25 transition hover:brightness-110 disabled:opacity-60"
      >
        {loading && <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
        {mode === 'in' ? 'Войти' : 'Отправить ссылку'}
      </button>

      <div className="mt-6 text-center text-sm text-slate-500">
        {mode === 'in' ? (
          <>Сотрудника добавляет администратор компании · <a href="/signup" className="text-amo-blue hover:underline">Зарегистрировать компанию</a></>
        ) : (
          <button type="button" onClick={() => { setMode('in'); setError(''); setInfo(''); }} className="text-amo-blue hover:underline">← Вернуться ко входу</button>
        )}
      </div>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthShell>
      <LoginForm />
    </AuthShell>
  );
}
