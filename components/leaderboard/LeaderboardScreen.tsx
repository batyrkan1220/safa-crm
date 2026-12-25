'use client';
import Link from 'next/link';
import { useRef } from 'react';
import { Leaderboard } from './Leaderboard';
import { useRefs } from '../RefsProvider';

/** CRM ішіндегі лидерборд: «На весь экран» және (әкімшіге) баптауларға сілтеме */
export function LeaderboardScreen() {
  const { me } = useRefs();
  const box = useRef<HTMLDivElement>(null);
  return (
    <div ref={box} className="relative bg-[#F4F5F7]">
      <Leaderboard embedded />
      <div className="fixed bottom-4 right-4 z-20 flex gap-2">
        {me.role === 'admin' && <Link href="/settings/leaderboard" className="rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:border-[#2563EB]">Настройки</Link>}
        <button onClick={() => box.current?.requestFullscreen?.().catch(() => {})} className="rounded-xl bg-[#2563EB] px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:brightness-110">⛶ На весь экран</button>
      </div>
    </div>
  );
}
