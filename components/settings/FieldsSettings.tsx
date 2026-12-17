'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { amoConfirm } from '@/lib/confirm';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { FIELD_TYPE_LABELS, type CustomField, type FieldGroup, type FieldType } from '@/lib/types';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { Button, Card, Checkbox, Input, Modal, Select, Tabs, Textarea } from '../ui';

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

  async function save() {
    if (!edit) return;
    const row: any = { ...edit, entity, options: (edit.options ?? []).filter(Boolean) };
    if (!row.code) row.code = (row.name as string).toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '_').slice(0, 40) + '_' + Date.now().toString(36).slice(-4);
    const { error } = row.id ? await sb().from('custom_fields').update(row).eq('id', row.id) : await sb().from('custom_fields').insert({ ...row, sort: fields.length });
    if (error) return alert(error.message);
    setEdit(null);
    load();
    router.refresh();
  }
  async function remove(id: number) {
    if (!(await amoConfirm('Удалить поле? Значения в записях останутся в истории.'))) return;
    await sb().from('custom_fields').delete().eq('id', id);
    setEdit(null);
    load();
    router.refresh();
  }
  async function move(f: CustomField, dir: -1 | 1) {
    const i = fields.findIndex((x) => x.id === f.id);
    const o = fields[i + dir];
    if (!o) return;
    await sb().from('custom_fields').update({ sort: o.sort }).eq('id', f.id);
    await sb().from('custom_fields').update({ sort: f.sort }).eq('id', o.id);
    load();
  }
  async function addGroup() {
    const name = prompt('Название вкладки (группы полей)');
    if (!name) return;
    await sb().from('field_groups').insert({ entity, name, sort: groups.length });
    load();
    router.refresh();
  }
  async function delGroup(id: number) {
    await sb().from('field_groups').delete().eq('id', id);
    load();
    router.refresh();
  }

  const needsOptions = ['select', 'multiselect', 'radiobutton'].includes(edit?.type ?? '');
  return (
    <SettingsShell title="Поля и группы" actions={<Button variant="primary" onClick={() => setEdit({ type: 'text', options: [] })}>+ Добавить поле</Button>}>
      <AdminOnly>
        <Tabs tabs={ENT} value={entity} onChange={setEntity} />
        <Card title="Вкладки карточки" actions={<Button onClick={addGroup}>+ Вкладка</Button>}>
          <div className="flex flex-wrap gap-2">
            <span className="rounded border bg-gray-50 px-3 py-1 text-sm">Основное</span>
            <span className="rounded border bg-gray-50 px-3 py-1 text-sm">Статистика</span>
            {groups.map((g) => (
              <span key={g.id} className="rounded border px-3 py-1 text-sm">
                {g.name} <button className="ml-1 text-red-500" onClick={() => delGroup(g.id)}>×</button>
              </span>
            ))}
            <span className="rounded border bg-gray-50 px-3 py-1 text-sm">Файлы</span>
          </div>
        </Card>
        <Card title="Поля">
          {fields.map((f) => (
            <div key={f.id} className="flex items-center gap-3 border-b py-2 text-sm">
              <div className="flex flex-col text-xs text-amo-muted">
                <button onClick={() => move(f, -1)}>▲</button>
                <button onClick={() => move(f, 1)}>▼</button>
              </div>
              <button onClick={() => setEdit({ ...f })} className="flex-1 text-left font-semibold text-amo-link">{f.name}</button>
              <span className="w-40 text-amo-muted">{FIELD_TYPE_LABELS[f.type]}</span>
              <span className="w-32 text-amo-muted">{groups.find((g) => g.id === f.group_id)?.name ?? 'Основное'}</span>
              {f.is_api_only && <span className="rounded bg-gray-100 px-1.5 text-xs">Только из API</span>}
              {f.is_stats && <span className="rounded bg-gray-100 px-1.5 text-xs">Статистика</span>}
              {f.is_required && <span className="rounded bg-amber-100 px-1.5 text-xs">Обязательное</span>}
            </div>
          ))}
        </Card>
      </AdminOnly>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Поле' : 'Новое поле'}>
        {edit && (
          <div className="space-y-3">
            <Select value={edit.type} onChange={(e) => setEdit({ ...edit, type: e.target.value as FieldType })} options={Object.entries(FIELD_TYPE_LABELS)} />
            <Input placeholder="Название" value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            <Input placeholder="Код (для API)" value={edit.code ?? ''} onChange={(e) => setEdit({ ...edit, code: e.target.value })} />
            {needsOptions && (
              <Textarea rows={5} placeholder="Варианты — каждый с новой строки" value={(edit.options ?? []).join('\n')} onChange={(e) => setEdit({ ...edit, options: e.target.value.split('\n') })} />
            )}
            {(edit.type === 'number' || edit.type === 'price') && (
              <Input placeholder="Формула, например: {qty_helnix} * 25000" value={edit.formula ?? ''} onChange={(e) => setEdit({ ...edit, formula: e.target.value })} />
            )}
            <Select value={edit.group_id ?? ''} onChange={(e) => setEdit({ ...edit, group_id: e.target.value ? Number(e.target.value) : null })} placeholder="Вкладка: Основное" options={groups.map((g) => [g.id, g.name])} />
            <Checkbox label="Только из API" checked={!!edit.is_api_only} onChange={(e) => setEdit({ ...edit, is_api_only: e.target.checked })} />
            <Checkbox label="Обязательное" checked={!!edit.is_required} onChange={(e) => setEdit({ ...edit, is_required: e.target.checked })} />
            <Checkbox label="Метка статистики (utm и т.п.)" checked={!!edit.is_stats} onChange={(e) => setEdit({ ...edit, is_stats: e.target.checked })} />
            <div className="flex gap-2">
              <Button variant="primary" disabled={!edit.name} onClick={save}>Сохранить</Button>
              <Button variant="ghost" onClick={() => setEdit(null)}>Отменить</Button>
              {edit.id && <Button variant="ghost" className="ml-auto text-red-500" onClick={() => remove(edit.id!)}>Удалить</Button>}
            </div>
          </div>
        )}
      </Modal>
    </SettingsShell>
  );
}
