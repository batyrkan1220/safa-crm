'use client';
import { createContext, useContext, useMemo } from 'react';
import type { Refs } from '@/lib/refs';

function build(v: Refs) {
  const userName = (id?: string | null) => v.profiles.find((p) => p.id === id)?.full_name ?? '—';
  const stage = (id?: number | null) => v.stages.find((s) => s.id === id);
  const pipeline = (id?: number | null) => v.pipelines.find((p) => p.id === id);
  const stagesOf = (pipelineId: number) =>
    v.stages.filter((s) => s.pipeline_id === pipelineId).sort((a, b) => a.sort - b.sort);
  const fieldsOf = (entity: string) => v.fields.filter((f) => f.entity === entity).sort((a, b) => a.sort - b.sort);
  return { ...v, userName, stage, pipeline, stagesOf, fieldsOf };
}

type Full = ReturnType<typeof build>;
const Ctx = createContext<Full | null>(null);

// Тұрақты объект: әр рендерде жаңа объект жасалмайды (әйтпесе useEffect/useCallback шексіз қайталанады)
export function RefsProvider({ value, children }: { value: Refs; children: React.ReactNode }) {
  const full = useMemo(() => build(value), [value]);
  return <Ctx.Provider value={full}>{children}</Ctx.Provider>;
}

export function useRefs() {
  const v = useContext(Ctx);
  if (!v) throw new Error('RefsProvider жоқ');
  return v;
}
