'use client';
import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { sb } from '@/lib/supabase/client';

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
  const [mode, setMode] = useState<'in' | 'up' | 'reset'>('in');
  const [name, setName] = useState('');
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
    const res =
      mode === 'in'
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({ email: email.trim(), password, options: { data: { full_name: name.trim() } } });
    setLoading(false);
    if (res.error) return setError(authError(res.error.message));
    if (mode === 'up' && !res.data.session) return setInfo('Мы отправили письмо для подтверждения. Подтвердите email и войдите.');
    router.push(params.get('next') || '/dashboard');
    router.refresh();
  }

  const field = 'w-full rounded-lg border border-slate-300 bg-[#fff] px-3.5 py-2.5 text-[15px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-amo-blue focus:ring-4 focus:ring-amo-blue/15';
  const title = mode === 'in' ? 'Вход в аккаунт' : mode === 'up' ? 'Регистрация' : 'Восстановление пароля';
  const sub = mode === 'in' ? 'Введите email и пароль, которые выдал администратор' : mode === 'up' ? 'Первый зарегистрированный пользователь становится администратором' : 'Пришлём ссылку для смены пароля на почту';

  return (
    <form onSubmit={submit} className="w-full max-w-[400px]">
      <div className="mb-8 lg:hidden">
        <Logo />
      </div>
      <h1 className="text-[28px] font-bold tracking-tight text-slate-900">{title}</h1>
      <p className="mb-7 mt-1.5 text-sm text-slate-500">{sub}</p>

      {mode === 'up' && (
        <label className="mb-4 block">
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Имя и фамилия</span>
          <input className={field} placeholder="Например, Айгерим Нурланова" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
        </label>
      )}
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
              autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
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
        {mode === 'in' ? 'Войти' : mode === 'up' ? 'Зарегистрироваться' : 'Отправить ссылку'}
      </button>

      <div className="mt-6 text-center text-sm text-slate-500">
        {mode === 'in' ? (
          <>Нет аккаунта? Попросите администратора добавить вас · <button type="button" onClick={() => { setMode('up'); setError(''); setInfo(''); }} className="text-amo-blue hover:underline">Регистрация</button></>
        ) : (
          <button type="button" onClick={() => { setMode('in'); setError(''); setInfo(''); }} className="text-amo-blue hover:underline">← Вернуться ко входу</button>
        )}
      </div>
    </form>
  );
}

function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-amo-blue text-lg font-black text-white shadow-lg">S</span>
      <span className={light ? 'text-xl font-bold tracking-wide text-white' : 'text-xl font-bold tracking-wide text-slate-900'}>SAFA CRM</span>
    </div>
  );
}

export default function LoginPage() {
  const features: [string, string][] = [
    ['💬', 'Все чаты WhatsApp в одном окне'],
    ['📊', 'Воронка продаж и сделки как в amoCRM'],
    ['🤖', 'Salesbot отвечает клиентам 24/7'],
    ['📈', 'Аналитика по менеджерам и источникам'],
  ];
  return (
    <div className="auth-light flex min-h-screen bg-[#fff]">
      {/* Сол жақ: бренд */}
      <div className="relative hidden w-[46%] overflow-hidden bg-gradient-to-br from-[#0f2236] via-[#13314f] to-[#0b4f7a] p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-sky-400/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-amo-blue/30 blur-3xl" />
        <Logo light />
        <div className="relative mt-auto mb-auto max-w-md">
          <h2 className="text-4xl font-bold leading-tight">Продажи под контролем — каждый клиент, каждый чат.</h2>
          <ul className="mt-8 space-y-4">
            {features.map(([i, t]) => (
              <li key={t} className="flex items-center gap-3 text-[15px] text-white/85">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-lg">{i}</span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative text-xs text-white/40">© {new Date().getFullYear()} SAFA CRM</div>
      </div>
      {/* Оң жақ: форма */}
      <div className="flex flex-1 items-center justify-center px-6 py-12">
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </div>
  );
}
