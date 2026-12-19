'use client';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { amoConfirm } from '@/lib/confirm';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { FIELD_TYPE_LABELS, type CustomField, type FieldGroup } from '@/lib/types';
import { FieldEditor, FIELD_ICONS } from './FieldEditor';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { Button, Card, Tabs } from '../ui';

const ENT: [string, string][] = [['lead', 'Сделки'], ['contact', 'Контакты'], ['company', 'Компании']];

/** Настройка свойств полей и групп */
export function FieldsSettings() {
  const router = useRouter();
  const [entity, setEntity] = useState('lead');
  const [fields, setFields] = useState<CustomField[]>([]);
  const [groups, setGroups] = useState<FieldGroup[]>([]);
  const [edit, setEdit] = useState<Partial<CustomField> | null>(null);

  const load = useCallback(async () => {
    const [f, g] = await Promise.all([
      sb().from('custom_fields').select('*').eq('entity', entity).order('sort'),
      sb().from('field_groups').select('*').eq('entity', entity).order('sort'),
    ]);
    setFields(f.data ?? []);
    setGroups(g.data ?? []);
  }, [entity]);

  useEffect(() => {
    load();
  }, [load]);

  const [adding, setAdding] = useState(false);
  const [newGroup, setNewGroup] = useState('');
  const done = () => {
    setEdit(null);
    setAdding(false);
    load();
    router.refresh();
  };

  async function move(f: CustomField, dir: -1 | 1) {
    const i = fields.findIndex((x) => x.id === f.id);
    const o = fields[i + dir];
    if (!o) return;
    await ok(sb().from('custom_fields').update({ sort: o.sort }).eq('id', f.id));
    await ok(sb().from('custom_fields').update({ sort: f.sort }).eq('id', o.id));
    load();
  }
  async function addGroup() {
    const name = newGroup.trim();
    if (!name) return;
    setNewGroup('');
    await ok(sb().from('field_groups').insert({ entity, name, sort: groups.length }));
    load();
    router.refresh();
  }
  async function delGroup(id: number) {
    if (!(await amoConfirm('Удалить вкладку? Поля из неё перейдут во вкладку «Основное».', 'Удалить'))) return;
    await ok(sb().from('field_groups').delete().eq('id', id));
    load();
    router.refresh();
  }

  return (
    <SettingsShell title="Поля и группы" actions={<Button variant="primary" onClick={() => { setEdit(null); setAdding(true); }}>+ Добавить поле</Button>}>
      <AdminOnly>
        <Tabs tabs={ENT} value={entity} onChange={(e) => { setEntity(e); setEdit(null); setAdding(false); }} />
        <Card title="Вкладки карточки">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded border bg-gray-50 px-3 py-1 text-sm">Основное</span>
            {groups.map((g) => (
              <span key={g.id} className="rounded border px-3 py-1 text-sm">
                {g.name} <button title="Удалить вкладку" className="ml-1 text-red-500" onClick={() => delGroup(g.id)}>×</button>
              </span>
            ))}
            <span className="rounded border bg-gray-50 px-3 py-1 text-sm text-amo-muted">Статистика</span>
            <span className="rounded border bg-gray-50 px-3 py-1 text-sm text-amo-muted">Файлы</span>
            <input
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addGroup()}
              placeholder="+ Новая вкладка"
              className="w-40 rounded border border-dashed border-amo-border px-2 py-1 text-sm outline-none focus:border-amo-blue"
            />
            {newGroup && <Button onClick={addGroup}>Добавить</Button>}
          </div>
        </Card>
        <Card title={`Поля (${fields.length})`}>
          {fields.length === 0 && !adding && <div className="py-4 text-sm text-amo-muted">Полей пока нет. Нажмите «+ Добавить поле».</div>}
          {fields.map((f, i) =>
            edit?.id === f.id ? (
              <div key={f.id} className="py-2">
                <FieldEditor entity={entity} initial={f} groups={groups} sortBase={f.sort} onSaved={done} onCancel={() => setEdit(null)} onDeleted={done} />
              </div>
            ) : (
              <div key={f.id} className="group flex items-center gap-3 border-b py-2 text-sm hover:bg-gray-50">
                <div className="flex flex-col text-[10px] leading-none text-amo-muted opacity-40 group-hover:opacity-100">
                  <button disabled={i === 0} onClick={() => move(f, -1)} title="Выше">▲</button>
                  <button disabled={i === fields.length - 1} onClick={() => move(f, 1)} title="Ниже">▼</button>
                </div>
                <span className="w-6 text-center text-amo-muted">{FIELD_ICONS[f.type]}</span>
                <button onClick={() => { setAdding(false); setEdit({ ...f }); }} className="flex-1 truncate text-left font-semibold text-amo-link">{f.name}</button>
                <span className="hidden w-36 text-amo-muted sm:block">{FIELD_TYPE_LABELS[f.type]}{f.options?.length ? ` · ${f.options.length}` : ''}</span>
                <span className="hidden w-28 truncate text-amo-muted md:block">{groups.find((g) => g.id === f.group_id)?.name ?? 'Основное'}</span>
                {f.is_required && <span className="rounded bg-amber-100 px-1.5 text-xs">Обязательное</span>}
                {f.is_api_only && <span className="rounded bg-gray-100 px-1.5 text-xs">API</span>}
                {f.is_stats && <span className="rounded bg-gray-100 px-1.5 text-xs">Статистика</span>}
                <button onClick={() => { setAdding(false); setEdit({ ...f }); }} className="text-amo-muted opacity-0 hover:text-amo-blue group-hover:opacity-100" title="Изменить">✎</button>
              </div>
            ),
          )}
          {adding ? (
            <div className="pt-3">
              <FieldEditor entity={entity} initial={{ type: 'text', options: [] }} groups={groups} sortBase={fields.length} onSaved={done} onCancel={() => setAdding(false)} />
            </div>
          ) : (
            <button onClick={() => { setEdit(null); setAdding(true); }} className="mt-3 text-sm text-amo-link">+ Добавить поле</button>
          )}
        </Card>
      </AdminOnly>
    </SettingsShell>
  );
}
