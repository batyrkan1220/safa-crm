/** uCRM бренді: белгі (иконка) және толық логотип. Барлық жерде осы компонент қолданылады. */
import { useId } from 'react';

export const BRAND = 'uCRM';

/** Белгі: көк градиентті шаршы ішінде «u» + клиент нүктесі */
export function BrandMark({ size = 40, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`ug${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3B82F6" />
          <stop offset="1" stopColor="#1D4ED8" />
        </linearGradient>
        <linearGradient id={`ugl${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".22" />
          <stop offset=".55" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="16" fill={`url(#ug${id})`} />
      <rect width="64" height="64" rx="16" fill={`url(#ugl${id})`} />
      <path d="M19 20v14a13 13 0 0 0 26 0v-5" fill="none" stroke="#fff" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="45" cy="18.5" r="5" fill="#fff" />
    </svg>
  );
}

/** Толық логотип: белгі + «uCRM» */
export function BrandLogo({ size = 40, light, className }: { size?: number; light?: boolean; className?: string }) {
  return (
    <span className={'inline-flex items-center gap-2.5 ' + (className ?? '')}>
      <BrandMark size={size} />
      <span className="font-extrabold leading-none tracking-tight" style={{ fontSize: Math.round(size * 0.58) }}>
        <span className={light ? 'text-sky-300' : 'text-[#2563EB]'}>u</span>
        <span className={light ? 'text-white' : 'text-slate-900'}>CRM</span>
      </span>
    </span>
  );
}
