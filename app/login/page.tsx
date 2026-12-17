'use client';
import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { sb } from '@/lib/supabase/client';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    const supabase = sb();
    const res =
      mode === 'in'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password, options: { data: { full_name: name } } });
    setLoading(false);
    if (res.error) return setError(res.error.message);
    if (mode === 'up' && !res.data.session) return setError('Поштаңызға растау хаты жіберілді. Растап, қайта кіріңіз.');
    router.push(params.get('next') || '/dashboard');
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="w-[380px] rounded bg-white p-8 shadow-xl">
      <h1 className="mb-1 text-2xl font-bold">SAFA CRM</h1>
      <p className="mb-6 text-sm text-amo-muted">{mode === 'in' ? 'Жүйеге кіру' : 'Тіркелу (бірінші пайдаланушы — әкімші)'}</p>
      {mode === 'up' && (
        <input className="mb-3 w-full rounded border px-3 py-2" placeholder="Аты-жөні" value={name} onChange={(e) => setName(e.target.value)} required />
      )}
      <input className="mb-3 w-full rounded border px-3 py-2" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <input className="mb-4 w-full rounded border px-3 py-2" type="password" placeholder="Пароль" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
      {error && <div className="mb-3 text-sm text-red-600">{error}</div>}
      <button disabled={loading} className="w-full rounded bg-amo-blue py-2 font-semibold text-white disabled:opacity-60">
        {loading ? '...' : mode === 'in' ? 'Войти' : 'Зарегистрироваться'}
      </button>
      <button type="button" onClick={() => setMode(mode === 'in' ? 'up' : 'in')} className="mt-4 w-full text-sm text-amo-link">
        {mode === 'in' ? 'Тіркелу' : 'Кіру'}
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-side to-sky-800">
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
