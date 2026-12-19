'use client';
import { useRefs } from './RefsProvider';

/** Бөлімге кіру құқығы жоқ болса — түсінікті хабар (мәзірден жасырылғанмен, сілтемемен кіріп кетпесін) */
export function NeedRight({ k, title, children }: { k: string; title: string; children: React.ReactNode }) {
  const refs = useRefs();
  if (!refs.can(k))
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-2 p-10 text-center">
        <div className="text-4xl">🔒</div>
        <div className="text-lg font-semibold">Нет доступа к разделу «{title}»</div>
        <div className="max-w-md text-sm text-amo-muted">Доступ выдаёт администратор: Настройки → Пользователи → права роли.</div>
      </div>
    );
  return <>{children}</>;
}
