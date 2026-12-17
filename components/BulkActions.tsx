'use client';
import { useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { addTagsBulk } from '@/lib/crud';
import { useRefs } from './RefsProvider';
import { Button, Input, Modal, Select, Textarea } from './ui';

type Kind = 'resp' | 'task' | 'stage' | 'field' | 'delete' | 'tags' | 'message' | null;

export function BulkActions({
  entity,
  ids,
  onDone,
  onExport,
  pipelineId,
}: {
  entity: 'lead' | 'contact' | 'company';
  ids: number[];
  onDone: () => void;
  onExport?: () => void;
  pipelineId?: number;
}) {
  const refs = useRefs();
  const [kind, setKind] = useState<Kind>(null);
  const [val, setVal] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const table = entity === 'lead' ? 'leads' : entity === 'contact' ? 'contacts' : 'companies';
  const set = (k: string, v: string) => setVal((x) => ({ ...x, [k]: v }));

  async function run() {
    setBusy(true);
    const supabase = sb();
    try {
      if (kind === 'resp') await supabase.from(table).update({ responsible_id: val.user || null }).in('id', ids);
      if (kind === 'stage') await supabase.from('leads').update({ stage_id: Number(val.stage) }).in('id', ids);
      if (kind === 'delete') await supabase.from(table).update({ deleted_at: new Date().toISOString() }).in('id', ids);
      if (kind === 'task') {
        await supabase.from('tasks').insert(
          ids.map((id) => ({
            entity,
            entity_id: id,
            text: val.text ?? '',
            type_id: Number(val.type || refs.taskTypes[0]?.id) || null,
            due_at: new Date(val.due || Date.now() + 3600_000).toISOString(),
            responsible_id: val.user || refs.me.id,
            created_by: refs.me.id,
          })),
        );
      }
      if (kind === 'field') {
        const f = refs.fields.find((x) => String(x.id) === val.field);
        if (f) {
          const key = f.code ?? String(f.id);
          const { data } = await supabase.from(table).select('id, custom').in('id', ids);
          for (const r of data ?? []) {
            await supabase.from(table).update({ custom: { ...(r.custom ?? {}), [key]: val.value } }).eq('id', r.id);
          }
        }
      }
      if (kind === 'tags') await addTagsBulk(entity, ids, (val.tags ?? '').split(','), val.mode === 'remove');
      if (kind === 'message') {
        await fetch('/api/messages/bulk', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ entity, ids, text: val.text }),
        });
      }
      setKind(null);
      setVal({});
      onDone();
    } finally {
      setBusy(false);
    }
  }

  const stages = refs.stages.filter((s) => !pipelineId || s.pipeline_id === pipelineId);
  const userOpts = refs.profiles.filter((p) => p.is_active).map((p) => [p.id, p.full_name] as [string, string]);

  const btn = (k: Kind, label: string) => (
    <button onClick={() => setKind(k)} className="mr-4 text-sm text-amo-text hover:text-amo-blue">
      {label}
    </button>
  );

  return (
    <div className="flex flex-wrap items-center">
      <span className="mr-4 text-sm font-semibold">Выбрано: {ids.length}</span>
      {btn('resp', '⟳ см. отв.')}
      {btn('task', '⊕ доб. задачу')}
      {entity === 'lead' && btn('stage', '◑ изм. этап')}
      {btn('field', '✎ изм. поле')}
      {btn('tags', '# ред. теги')}
      {entity !== 'company' && btn('message', '✉ написать в мессенджеры')}
      {onExport && (
        <button onClick={onExport} className="mr-4 text-sm hover:text-amo-blue">
          ⤓ экспорт
        </button>
      )}
      {btn('delete', '🗑 удалить')}

      <Modal open={kind !== null} onClose={() => setKind(null)} title={`Массовое действие (${ids.length})`}>
        <div className="space-y-3">
          {kind === 'resp' && <Select value={val.user ?? ''} onChange={(e) => set('user', e.target.value)} placeholder="Выберите ответственного" options={userOpts} />}
          {kind === 'stage' && (
            <Select value={val.stage ?? ''} onChange={(e) => set('stage', e.target.value)} placeholder="Этап" options={stages.map((s) => [s.id, `${refs.pipeline(s.pipeline_id)?.name} → ${s.name}`])} />
          )}
          {kind === 'task' && (
            <>
              <Select value={val.type ?? ''} onChange={(e) => set('type', e.target.value)} options={refs.taskTypes.map((t) => [t.id, t.name])} />
              <Input type="datetime-local" value={val.due ?? ''} onChange={(e) => set('due', e.target.value)} />
              <Select value={val.user ?? ''} onChange={(e) => set('user', e.target.value)} placeholder="Ответственный: я" options={userOpts} />
              <Textarea placeholder="Текст задачи" value={val.text ?? ''} onChange={(e) => set('text', e.target.value)} />
            </>
          )}
          {kind === 'field' && (
            <>
              <Select value={val.field ?? ''} onChange={(e) => set('field', e.target.value)} placeholder="Поле" options={refs.fieldsOf(entity).map((f) => [f.id, f.name])} />
              <Input placeholder="Новое значение" value={val.value ?? ''} onChange={(e) => set('value', e.target.value)} />
            </>
          )}
          {kind === 'tags' && (
            <>
              <Select value={val.mode ?? 'add'} onChange={(e) => set('mode', e.target.value)} options={[['add', 'Добавить теги'], ['remove', 'Удалить теги']]} />
              <Input placeholder="Теги через запятую" value={val.tags ?? ''} onChange={(e) => set('tags', e.target.value)} />
            </>
          )}
          {kind === 'message' && <Textarea rows={4} placeholder="Текст сообщения" value={val.text ?? ''} onChange={(e) => set('text', e.target.value)} />}
          {kind === 'delete' && <p className="text-sm">Выбранные записи будут перемещены в «Удаленные». Их можно восстановить.</p>}
          <div className="flex gap-2 pt-2">
            <Button variant={kind === 'delete' ? 'danger' : 'primary'} disabled={busy} onClick={run}>
              {kind === 'delete' ? 'Удалить' : 'Сохранить'}
            </Button>
            <Button variant="ghost" onClick={() => setKind(null)}>
              Отменить
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
