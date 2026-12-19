'use client';
import { Suspense } from 'react';

export function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-amo-blue text-lg font-black text-white shadow-lg">S</span>
      <span className={light ? 'text-xl font-bold tracking-wide text-white' : 'text-xl font-bold tracking-wide text-slate-900'}>SAFA CRM</span>
    </div>
  );
}

export function AuthShell({ children }: { children: React.ReactNode }) {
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
        <Suspense>{children}</Suspense>
      </div>
    </div>
  );
}

