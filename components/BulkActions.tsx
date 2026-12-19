'use client';
import { startJob } from '@/lib/progress';
import { humanError } from '@/lib/errors';
import { useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { addTagsBulk } from '@/lib/crud';
import { useRefs } from './RefsProvider';
import { Button, Input, Modal, Select, Textarea } from './ui';

type Kind = 'resp' | 'task' | 'stage' | 'field' | 'delete' | 'tags' | 'message' | null;

/** Үлкен тізімдерді бөліп жіберу (URL ұзындығы шектелмеуі үшін) */
const chunks = <T,>(a: T[], n = 200) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Массалық әрекеттер (amoCRM-дегідей): жауапты, этап/воронка, задача, өріс, теги, хабарлама, өшіру */
export function BulkActions({
  entity,
  ids,
  onDone,
  onExport,
  pipelineId,
}: {
  entity: 'lead' | 'contact' | 'company';
  ids: number[];
  onDone: (msg?: string) => void;
  onExport?: () => void;
  pipelineId?: number;
}) {
  const refs = useRefs();
  const [kind, setKind] = useState<Kind>(null);
  const [val, setVal] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const table = entity === 'lead' ? 'leads' : entity === 'contact' ? 'contacts' : 'companies';
  const set = (k: string, v: string) => setVal((x) => ({ ...x, [k]: v }));

  // Кірістірілген өрістер + қосымша өрістер
  const builtIn: [string, string][] =
    entity === 'lead'
      ? [['@price', 'Бюджет'], ['@name', 'Название сделки'], ['@source', 'Источник']]
      : entity === 'contact'
        ? [['@position', 'Должность']]
        : [['@web', 'Web'], ['@address', 'Адрес']];
  const custom = refs.fieldsOf(entity).filter((f) => !f.is_api_only);
  const selField = val.field?.startsWith('@') ? null : custom.find((f) => String(f.id) === val.field);

  async function run() {
    setBusy(true);
    setErr('');
    const supabase = sb();
    let n = ids.length;
    // Прогресс карточкасы: модаль жабылады, әрекет фонда пайызбен жүреді
    const job = startJob(`${({ resp: 'Смена ответственного', stage: 'Смена этапа', delete: 'Удаление', task: 'Задачи', field: 'Изменение поля', tags: 'Теги', message: 'Рассылка сообщений' } as Record<string, string>)[kind!] ?? 'Массовое действие'} · ${ids.length}`, kind === 'message' ? 0 : ids.length);
    const k = kind;
    setKind(null);
    try {
      // Бөліктер 4-тен параллель жіберіледі — мыңдаған жазба да тез өзгереді
      const parallel = async <T,>(parts: T[][], fn: (p: T[]) => Promise<{ error: any }>) => {
        for (let i = 0; i < parts.length; i += 4) {
          const batch = parts.slice(i, i + 4);
          const rs = await Promise.all(batch.map(fn));
          const e = rs.find((r) => r.error)?.error;
          if (e) throw e;
          job.add(batch.reduce((a, p) => a + p.length, 0));
        }
      };
      // Нақты өзгерген жазбалар саналады (рұқсат жоқ жазбалар «өзгерді» деп көрсетілмейді)
      let changed = 0;
      const upd = async (patch: Record<string, unknown>) => {
        await parallel(chunks(ids, 300), async (part) => {
          const r = await supabase.from(table).update(patch).in('id', part).select('id');
          changed += r.data?.length ?? 0;
          return r as any;
        });
        n = changed;
      };
      if (k === 'resp') {
        if (!val.user) throw new Error('Выберите ответственного');
        if (entity === 'lead') {
          // Сделканы басқа менеджерге беру — арнайы функция арқылы (тек «өз сделкасын көретін» менеджерде де жұмыс істейді)
          let cnt = 0;
          await parallel(chunks(ids, 300), async (part) => {
            const r = await supabase.rpc('reassign_leads', { p_ids: part, p_user: val.user });
            cnt += Number(r.data ?? 0);
            return r as any;
          });
          n = cnt;
        } else await upd({ responsible_id: val.user });
        // amo-дағыдай: ашық задачаларды да жаңа жауаптыға беру
        if (val.tasksToo === '1') {
          for (const part of chunks(ids)) {
            await supabase.from('tasks').update({ responsible_id: val.user }).eq('entity', entity).in('entity_id', part).eq('is_completed', false);
          }
        }
      }
      if (k === 'stage') {
        if (!val.stage) throw new Error('Выберите этап');
        const st = refs.stage(Number(val.stage));
        await upd({ stage_id: Number(val.stage), ...(st?.kind === 'lost' && val.reason ? { loss_reason_id: Number(val.reason) } : {}) });
      }
      if (k === 'delete') await upd({ deleted_at: new Date().toISOString() });
      if (k === 'task') {
        if (!val.due) throw new Error('Укажите срок задачи');
        for (const part of chunks(ids)) {
          const { error } = await supabase.from('tasks').insert(
            part.map((id) => ({
              entity,
              entity_id: id,
              text: val.text ?? '',
              type_id: Number(val.type || refs.taskTypes[0]?.id) || null,
              due_at: new Date(val.due).toISOString(),
              responsible_id: val.user || refs.me.id,
              created_by: refs.me.id,
            })),
          );
          if (error) throw error;
        }
      }
      if (k === 'field') {
        if (!val.field) throw new Error('Выберите поле');
        const v = val.value ?? '';
        if (val.field === '@price') await upd({ price: Number(v.replace(/\s/g, '')) || 0 });
        else if (val.field === '@name') await upd({ name: v });
        else if (val.field === '@source') await upd({ source_id: v ? Number(v) : null });
        else if (val.field.startsWith('@')) await upd({ [val.field.slice(1)]: v || null });
        else if (selField) {
          const key = selField.code ?? String(selField.id);
          const json = v === '' ? null : ['number', 'price'].includes(selField.type) ? Number(v) : selField.type === 'checkbox' ? v === '1' : v;
          let total = 0;
          for (const part of chunks(ids, 500)) {
            const { data, error } = await supabase.rpc('bulk_set_custom', { p_entity: entity, p_ids: part, p_key: key, p_value: json });
            if (error) throw error;
            job.add(part.length);
            total += Number(data ?? 0);
          }
          n = total;
        }
      }
      if (k === 'tags') {
        for (const part of chunks(ids)) {
          await addTagsBulk(entity, part, (val.tags ?? '').split(','), val.mode === 'remove');
          job.add(part.length);
        }
      }
      if (k === 'message') {
        const r = await fetch('/api/messages/bulk', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ entity, ids, text: val.text }),
        });
        if (!r.ok) throw new Error('Не удалось отправить сообщения');
      }
      const label = { resp: 'Ответственный изменён', stage: 'Этап изменён', delete: 'Перемещено в «Удаленные»', task: 'Задачи поставлены', field: 'Поле изменено', tags: 'Теги обновлены', message: 'Сообщения отправлены' }[k!];
      setVal({});
      job.finish(`${label}: ${n}${n < ids.length && ["resp","stage","delete","field"].includes(k!) ? ` из ${ids.length} (на остальные нет прав)` : ""}`);
      onDone(`${label}: ${n}${n < ids.length && ["resp","stage","delete","field"].includes(k!) ? ` из ${ids.length} (на остальные нет прав)` : ""}`);
    } catch (e) {
      const msg = humanError(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
      job.fail(msg);
      setErr(msg);
      setKind(k);
    } finally {
      setBusy(false);
    }
  }

  // Барлық воронкалардың этаптары (басқа воронкаға көшіру мүмкін), ағымдағы воронка бірінші
  const pipes = [...refs.pipelines].filter((p) => !p.is_archive).sort((a, b) => Number(b.id === pipelineId) - Number(a.id === pipelineId));
  const stageOpts: [number, string][] = pipes.flatMap((p) => refs.stagesOf(p.id).map((s) => [s.id, `${p.name} → ${s.name}`] as [number, string]));
  const userOpts = refs.profiles.filter((p) => p.is_active).map((p) => [p.id, p.full_name] as [string, string]);
  const chosenStage = refs.stage(Number(val.stage));

  // Кіші экранда тек белгіше, үлкенде — белгіше + мәтін
  const btn = (k: Kind, label: string, danger = false) => {
    const [icon, ...rest] = label.split(' ');
    return (
      <button
        title={rest.join(' ')}
        onClick={() => { setErr(''); setKind(k); }}
        className={(danger ? 'text-red-600 hover:bg-red-50' : 'text-amo-text hover:bg-gray-100 hover:text-amo-blue') + ' shrink-0 rounded px-2 py-1 text-sm'}
      >
        <span>{icon}</span>
        <span className="ml-1 hidden xl:inline">{rest.join(' ')}</span>
      </button>
    );
  };

  return (
    <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap">
      {btn('resp', '⟳ Сменить ответственного')}
      {entity === 'lead' && btn('stage', '◑ Сменить этап')}
      {btn('field', '✎ Изменить поле')}
      {btn('tags', '# Теги')}
      {entity !== 'company' && btn('message', '✉ Написать в мессенджеры')}
      {onExport && (
        <button onClick={onExport} title="Экспорт" className="shrink-0 rounded px-2 py-1 text-sm hover:bg-gray-100 hover:text-amo-blue">
          ⤓<span className="ml-1 hidden xl:inline">Экспорт</span>
        </button>
      )}
      {btn('delete', '🗑 Удалить', true)}

      <Modal open={kind !== null} onClose={() => setKind(null)} title={`Массовое действие · выбрано ${ids.length}`}>
        <div className="space-y-3">
          {kind === 'resp' && (
            <>
              <Select value={val.user ?? ''} onChange={(e) => set('user', e.target.value)} placeholder="Новый ответственный" options={userOpts} />
            </>
          )}
          {kind === 'stage' && (
            <>
              <Select value={val.stage ?? ''} onChange={(e) => set('stage', e.target.value)} placeholder="Воронка → этап" options={stageOpts} />
              {chosenStage?.kind === 'lost' && refs.lossReasons.length > 0 && (
                <Select value={val.reason ?? ''} onChange={(e) => set('reason', e.target.value)} placeholder="Причина отказа" options={refs.lossReasons.map((r) => [r.id, r.name])} />
              )}
            </>
          )}

          {kind === 'field' && (
            <>
              <Select
                value={val.field ?? ''}
                onChange={(e) => setVal({ field: e.target.value })}
                placeholder="Поле"
                options={[...builtIn, ...custom.map((f) => [String(f.id), f.name] as [string, string])]}
              />
              {val.field === '@source' ? (
                <Select value={val.value ?? ''} onChange={(e) => set('value', e.target.value)} placeholder="Источник" options={refs.sources.map((s) => [s.id, s.name])} />
              ) : selField && ['select', 'radiobutton'].includes(selField.type) ? (
                <Select value={val.value ?? ''} onChange={(e) => set('value', e.target.value)} placeholder="Значение" options={selField.options.map((o) => [o, o])} />
              ) : selField?.type === 'checkbox' ? (
                <Select value={val.value ?? ''} onChange={(e) => set('value', e.target.value)} options={[['1', 'Да'], ['', 'Нет']]} />
              ) : (
                <Input
                  type={val.field === '@price' || (selField && ['number', 'price'].includes(selField.type)) ? 'number' : selField?.type === 'date' ? 'date' : 'text'}
                  placeholder="Новое значение (пусто — очистить)"
                  value={val.value ?? ''}
                  onChange={(e) => set('value', e.target.value)}
                />
              )}
            </>
          )}
          {kind === 'tags' && (
            <>
              <Select value={val.mode ?? 'add'} onChange={(e) => set('mode', e.target.value)} options={[['add', 'Добавить теги'], ['remove', 'Удалить теги']]} />
              <Input placeholder="Теги через запятую" value={val.tags ?? ''} onChange={(e) => set('tags', e.target.value)} />
            </>
          )}
          {kind === 'message' && <Textarea rows={4} placeholder="Текст сообщения" value={val.text ?? ''} onChange={(e) => set('text', e.target.value)} />}
          {kind === 'delete' && <p className="text-sm">Выбранные записи ({ids.length}) будут перемещены в «Удаленные». Их можно восстановить.</p>}
          {err && <div className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{err}</div>}
          <div className="flex gap-2 pt-2">
            <Button variant={kind === 'delete' ? 'danger' : 'primary'} disabled={busy} onClick={run}>
              {busy ? 'Выполняется…' : kind === 'delete' ? 'Удалить' : 'Применить'}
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

/** amo-дағыдай төменгі бекітілген панель: саны, жылдам таңдау 30/50/100/барлығы, әрекеттер */
export function BulkBar({
  count,
  total,
  scopeLabel,
  onSelectAll,
  onSelectCount,
  onClear,
  children,
}: {
  count: number;
  total?: number;
  /** Жылдам таңдау қай аумақта істейді, мысалы «в этапе «Переговоры»» */
  scopeLabel?: string;
  onSelectAll?: () => void;
  onSelectCount?: (n: number) => void;
  onClear: () => void;
  children: React.ReactNode;
}) {
  if (!count) return null;
  return (
    <div className="fixed bottom-0 left-[65px] right-0 z-40 border-t border-amo-border bg-white px-3 py-2 shadow-[0_-4px_12px_rgba(0,0,0,0.08)] sm:px-6 sm:py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="shrink-0 text-sm font-semibold">Выбрано: {count}</span>
        {scopeLabel && <span className="shrink-0 text-xs text-amo-muted">{scopeLabel}</span>}
        {(onSelectCount || onSelectAll) && (
          <div className="flex shrink-0 items-center overflow-hidden rounded border border-amo-border text-xs">
            {onSelectCount &&
              [30, 50, 100].map((n) => (
                <button key={n} onClick={() => onSelectCount(n)} className={'px-2.5 py-1 hover:bg-gray-100 ' + (count === n ? 'bg-blue-50 font-semibold text-amo-blue' : '')}>
                  {n}
                </button>
              ))}
            {onSelectAll && total !== undefined && (
              <button onClick={onSelectAll} className={'border-l border-amo-border px-2.5 py-1 hover:bg-gray-100 ' + (count === total ? 'bg-blue-50 font-semibold text-amo-blue' : '')}>
                Все {total}
              </button>
            )}
          </div>
        )}
        <div className="order-last w-full min-w-0 sm:order-none sm:w-auto sm:flex-1">{children}</div>
        <button onClick={onClear} title="Снять выделение" className="ml-auto shrink-0 text-sm text-amo-muted hover:text-amo-text sm:ml-0">
          ✕<span className="ml-1 hidden md:inline">Снять выделение</span>
        </button>
      </div>
    </div>
  );
}

/** Тізім режимі үшін amo-дағыдай жоғарғы жол: әрекеттер + жылдам таңдау + «Выбрано N на ₸…» */
export function BulkInline({
  count,
  sumText,
  total,
  onSelectAll,
  onSelectCount,
  children,
}: {
  count: number;
  sumText?: string;
  total?: number;
  onSelectAll?: () => void;
  onSelectCount?: (n: number) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="min-w-0 flex-1">{children}</div>
      {(onSelectCount || onSelectAll) && (
        <div className="flex shrink-0 items-center overflow-hidden rounded border border-amo-border bg-white text-xs">
          {onSelectCount &&
            [30, 50, 100].map((n) => (
              <button key={n} onClick={() => onSelectCount(n)} className={'px-2.5 py-1 hover:bg-gray-100 ' + (count === n ? 'bg-blue-50 font-semibold text-amo-blue' : '')}>
                {n}
              </button>
            ))}
          {onSelectAll && total !== undefined && (
            <button onClick={onSelectAll} className={'border-l border-amo-border px-2.5 py-1 hover:bg-gray-100 ' + (count === total ? 'bg-blue-50 font-semibold text-amo-blue' : '')}>
              Все {total}
            </button>
          )}
        </div>
      )}
      <span className="shrink-0 whitespace-nowrap text-sm text-amo-muted">
        Выбрано <b className="text-amo-text">{count}</b>
        {sumText ? <> на <b className="text-amo-text">{sumText}</b></> : null}
      </span>
    </div>
  );
}
