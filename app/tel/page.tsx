'use client';
import { useEffect, useState } from 'react';

/**
 * Telegram Mini App ішінен tel: ашылмайды → Mini App осы бетті сыртқы браузерде ашады,
 * ол бірден телефонның қоңырау экранын шақырады (iOS/Android). Сәтсіз болса — үлкен батырма.
 */
export default function TelPage() {
  const [p, setP] = useState('');
  useEffect(() => {
    const d = (new URLSearchParams(location.search).get('p') ?? '').replace(/\D/g, '').slice(0, 15);
    setP(d);
    if (d.length >= 5) location.href = `tel:+${d}`;
  }, []);
  const pretty = p.length === 11 ? `+${p[0]} ${p.slice(1, 4)} ${p.slice(4, 7)} ${p.slice(7, 9)} ${p.slice(9)}` : p ? `+${p}` : '';
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-gradient-to-br from-indigo-600 via-blue-600 to-cyan-500 p-8 text-center text-white">
      <div className="text-sm text-white/80">uCRM · звонок</div>
      <div className="text-3xl font-extrabold tabular-nums">{pretty || '—'}</div>
      {p && (
        <a href={`tel:+${p}`} className="flex h-16 w-full max-w-xs items-center justify-center gap-2 rounded-2xl bg-white text-xl font-bold text-emerald-600 shadow-xl">
          📞 Позвонить
        </a>
      )}
      <div className="max-w-xs text-xs text-white/70">После звонка вернитесь в Telegram</div>
    </div>
  );
}
