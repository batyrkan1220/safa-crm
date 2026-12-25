'use client';
import { useEffect, useState } from 'react';
import { BrandMark } from './Brand';
import { companyUrl, forgetCompany, readCompanies, type LastCompany } from '@/lib/lastCompany';

/** Бұрын кірген компаниялар (cookie) — бірінші рендерден кейін оқылады */
export function useRecentCompanies(exclude?: string | null) {
  const [list, setList] = useState<LastCompany[]>([]);
  useEffect(() => { setList(readCompanies().filter((c) => c.s !== exclude)); }, [exclude]);
  return [list, (s: string) => { forgetCompany(s); setList((l) => l.filter((x) => x.s !== s)); }] as const;
}

/** Ашық фондағы карточка: «Войти в <Компания>» (кіру беті және басты бет) */
export function RecentCompaniesCard({ exclude, title = 'Вы уже работали в uCRM', className }: { exclude?: string | null; title?: string; className?: string }) {
  const [list, forget] = useRecentCompanies(exclude);
  if (!list.length) return null;
  return (
    <div className={'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ' + (className ?? '')}>
      <div className="mb-3 text-[13px] font-medium text-slate-500">{title}</div>
      <div className="space-y-2">
        {list.map((c) => (
          <div key={c.s} className="group flex items-center gap-3 rounded-xl border border-slate-200 p-2.5 transition hover:border-[#2563EB]/50 hover:bg-blue-50/40">
            <BrandMark size={36} />
            <a href={companyUrl(c.s)} className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold text-slate-900">{c.n}</div>
              <div className="truncate text-[12.5px] text-slate-500">{c.s}.{process.env.NEXT_PUBLIC_ROOT_DOMAIN || 'ucrm.kz'}</div>
            </a>
            <a href={companyUrl(c.s)} className="shrink-0 rounded-lg bg-[#2563EB] px-3.5 py-2 text-[13.5px] font-semibold text-white hover:brightness-110">Войти →</a>
            <button onClick={() => forget(c.s)} title="Убрать из списка" className="shrink-0 px-1 text-slate-300 opacity-0 transition hover:text-slate-500 group-hover:opacity-100">✕</button>
          </div>
        ))}
      </div>
    </div>
  );
}
