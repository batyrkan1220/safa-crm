'use client';
import { createContext, useContext } from 'react';
import type { Refs } from '@/lib/refs';

const Ctx = createContext<Refs | null>(null);

export function RefsProvider({ value, children }: { value: Refs; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRefs() {
  const v = useContext(Ctx);
  if (!v) throw new Error('RefsProvider жоқ');
  const userName = (id?: string | null) => v.profiles.find((p) => p.id === id)?.full_name ?? '—';
  const stage = (id?: number | null) => v.stages.find((s) => s.id === id);
  const pipeline = (id?: number | null) => v.pipelines.find((p) => p.id === id);
  const stagesOf = (pipelineId: number) =>
    v.stages.filter((s) => s.pipeline_id === pipelineId).sort((a, b) => a.sort - b.sort);
  const fieldsOf = (entity: string) => v.fields.filter((f) => f.entity === entity).sort((a, b) => a.sort - b.sort);
  return { ...v, userName, stage, pipeline, stagesOf, fieldsOf };
}
