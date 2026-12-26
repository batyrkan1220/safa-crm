'use client';
import { createContext, useContext, useEffect, useMemo } from 'react';
import { rememberCompany } from '@/lib/lastCompany';
import { setUserGroups } from '@/lib/userGroups';
import type { Refs } from '@/lib/refs';
import { extraOn, scopeOf } from '@/lib/rights';

function build(v: Refs) {
  // Менеджер тізімдері барлық жерде отделдермен шығуы үшін
  setUserGroups(v.profiles as any, (v.groups ?? []) as any);
  const userName = (id?: string | null) => v.profiles.find((p) => p.id === id)?.full_name ?? '—';
  const stage = (id?: number | null) => v.stages.find((s) => s.id === id);
  const pipeline = (id?: number | null) => v.pipelines.find((p) => p.id === id);
  const stagesOf = (pipelineId: number) =>
    v.stages.filter((s) => s.pipeline_id === pipelineId).sort((a, b) => a.sort - b.sort);
  const fieldsOf = (entity: string) => v.fields.filter((f) => f.entity === entity).sort((a, b) => a.sort - b.sort);
  /** Қосымша құқық (аналитика, импорт, файлдар, массовые действия…) */
  const can = (key: string) => extraOn(v.rights, key);
  /** Сделка/контакт әрекетінің аумағы: all | group | own | none */
  const scope = (entity: 'lead' | 'contact', action: 'add' | 'view' | 'edit' | 'delete' | 'export') => scopeOf(v.rights, entity, action);
  return { ...v, userName, stage, pipeline, stagesOf, fieldsOf, can, scope };
}

type Full = ReturnType<typeof build>;
const Ctx = createContext<Full | null>(null);

// Тұрақты объект: әр рендерде жаңа объект жасалмайды (әйтпесе useEffect/useCallback шексіз қайталанады)
export function RefsProvider({ value, children }: { value: Refs; children: React.ReactNode }) {
  // Соңғы кірген компания — ucrm.kz басты/кіру бетінде «Войти в …» батырмасы үшін
  useEffect(() => { if (value.tenant?.slug) rememberCompany(value.tenant.slug, value.tenant.name); }, [value.tenant?.slug, value.tenant?.name]);
  const full = useMemo(() => build(value), [value]);
  return <Ctx.Provider value={full}>{children}</Ctx.Provider>;
}

export function useRefs() {
  const v = useContext(Ctx);
  if (!v) throw new Error('RefsProvider жоқ');
  return v;
}
