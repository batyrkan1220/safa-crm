'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef } from 'react';
import clsx from 'clsx';
import { ACTION_LABEL, OPS, uid, waitsForReply, type Cond, type Step, type StepType } from '@/lib/bots/engine';
import type { useRefs } from '../RefsProvider';

export interface EditorCtx {
  refs: ReturnType<typeof useRefs>;
  labels: string[];
  bots: { id: number; name: string }[];
  fields: [string, string][];
}

export const STEP_STYLE: Record<StepType, { icon: string; cls: string }> = {
  message: { icon: '💬', cls: 'bg-amo-blue/20' },
  internal: { icon: '🔔', cls: 'bg-gray-500/20' },
  pause: { icon: '⏱', cls: 'bg-pink-500/20' },
  condition: { icon: '⑂', cls: 'bg-violet-500/25 text-violet-400' },
  action: { icon: '⚙', cls: 'bg-green-500/20 text-green-500' },
  validator: { icon: '✔', cls: 'bg-teal-500/20 text-teal-400' },
  start_bot: { icon: '🤖', cls: 'bg-cyan-500/20' },
  stop: { icon: '■', cls: 'bg-red-500/20 text-red-400' },
};

const VARS: [string, string][] = [
  ['{{contact.name}}', 'Имя клиента'],
  ['{{contact.phone}}', 'Телефон клиента'],
  ['{{lead.name}}', 'Название сделки'],
  ['{{lead.id}}', 'Номер сделки'],
  ['{{manager}}', 'Ответственный'],
  ['{{reply}}', 'Последний ответ клиента'],
];

const sel = 'w-full rounded-md border border-amo-border bg-amo-bg px-2 py-1 text-[13px] outline-none focus:border-amo-blue';
const inp = sel;

/** Секундпен берілген уақытты «сан + бірлік» түрінде өңдеу */
function Duration({ sec, onChange, disabled }: { sec: number; onChange: (s: number) => void; disabled?: boolean }) {
  const units: [number, string][] = [[60, 'мин'], [3600, 'ч'], [86400, 'дн']];
  const unit = [...units].reverse().find(([u]) => sec >= u && sec % u === 0)?.[0] ?? 60;
  return (
    <span className="inline-flex items-center gap-1">
      <input
        type="number"
        min={1}
        disabled={disabled}
        value={Math.max(1, Math.round(sec / unit))}
        onChange={(e) => onChange(Math.max(1, Number(e.target.value) || 1) * unit)}
        className="w-14 rounded border border-amo-border bg-amo-bg px-1.5 py-0.5 text-[13px] outline-none focus:border-amo-blue"
      />
      <select disabled={disabled} value={unit} onChange={(e) => onChange(Math.max(1, Math.round(sec / unit)) * Number(e.target.value))} className="rounded border border-amo-border bg-amo-bg px-1 py-0.5 text-[13px] outline-none">
        {units.map(([u, l]) => <option key={u} value={u}>{l}</option>)}
      </select>
    </span>
  );
}

function AutoText({ value, onChange, placeholder, disabled, className }: { value: string; onChange: (v: string) => void; placeholder?: string; disabled?: boolean; className?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(320, el.scrollHeight + 2) + 'px';
  }, [value]);
  return <textarea ref={ref} rows={2} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={clsx('w-full resize-none outline-none', className)} />;
}

function Out({ label, children, tone }: { label: React.ReactNode; children: React.ReactNode; tone?: 'red' | 'amber' }) {
  return (
    <div className={clsx('flex items-center justify-end gap-2 py-1 text-[12.5px]', tone === 'red' ? 'text-red-400' : tone === 'amber' ? 'text-amber-500' : 'text-amo-muted')}>
      <span className="min-w-0 truncate">{label}</span>
      {children}
    </div>
  );
}

/** Шарт мәніне арналған өріс: этап, менеджер, көз, арна — тізім; қалғаны — мәтін */
function ValueInput({ field, value, onChange, ctx, disabled }: { field: string; value: string; onChange: (v: string) => void; ctx: EditorCtx; disabled?: boolean }) {
  const { refs } = ctx;
  let opts: [string, string][] | null = null;
  if (field === 'stage') opts = refs.stages.filter((s) => s.kind !== 'unsorted').map((s) => [String(s.id), `${refs.pipeline(s.pipeline_id)?.name ?? ''}: ${s.name}`]);
  else if (field === 'pipeline') opts = refs.pipelines.map((p) => [String(p.id), p.name]);
  else if (field === 'responsible') opts = refs.profiles.map((p) => [p.id, p.full_name]);
  else if (field === 'source') opts = refs.sources.map((s) => [String(s.id), s.name]);
  else if (field === 'channel') opts = ctx.labels.map((l) => [l, l]);
  else if (field === 'messenger') opts = [['whatsapp', 'WhatsApp'], ['telegram', 'Telegram'], ['instagram', 'Instagram']];
  if (opts)
    return (
      <select disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} className={sel}>
        <option value="">— выберите —</option>
        {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    );
  return <input disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)} placeholder={field === 'message' ? 'текст (несколько вариантов через |)' : 'значение'} className={inp} />;
}

export function StepBody({ step: s, onChange, handle, ctx, readOnly }: { step: Step; onChange: (s: Step) => void; handle: (key: string, target?: string | null) => React.ReactNode; ctx: EditorCtx; readOnly?: boolean }) {
  const set = (p: Partial<Step>) => onChange({ ...s, ...p });
  const { refs } = ctx;

  if (s.type === 'message') {
    const buttons = s.buttons ?? [];
    const waiting = waitsForReply(s);
    const forced = buttons.some((b) => b.text?.trim());
    return (
      <div className="space-y-2">
        <div className="text-[12px] text-amo-muted">Кому: <span className="text-amo-text">клиенту в чат сделки (WhatsApp)</span></div>
        <div className="rounded-xl bg-[#2f5f9e] p-2.5 text-white">
          <AutoText disabled={readOnly} value={s.text ?? ''} onChange={(v) => set({ text: v })} placeholder="Введите сообщение бота…" className="bg-transparent text-[13.5px] placeholder:text-white/50" />
          {buttons.map((b, i) => (
            <div key={b.id} className="mt-1.5 flex items-center gap-1.5">
              <span className="w-4 text-right text-xs text-white/70">{i + 1}.</span>
              <input
                disabled={readOnly}
                value={b.text}
                onChange={(e) => set({ buttons: buttons.map((x) => (x.id === b.id ? { ...x, text: e.target.value } : x)) })}
                placeholder="Текст кнопки"
                className="min-w-0 flex-1 rounded-full border border-white/40 bg-white/10 px-3 py-0.5 text-[13px] outline-none placeholder:text-white/50 focus:border-white"
              />
              {!readOnly && <button onClick={() => set({ buttons: buttons.filter((x) => x.id !== b.id) })} title="Удалить кнопку" className="text-xs text-white/70 hover:text-white">🗑</button>}
              <span className="-mr-[22px]">{handle('btn:' + b.id, b.next)}</span>
            </div>
          ))}
          {!readOnly && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <button onClick={() => set({ buttons: [...buttons, { id: uid(), text: '', next: null }] })} className="rounded-full border border-dashed border-white/50 px-3 py-0.5 text-[12px] hover:bg-white/10">+ Кнопка</button>
              <select
                value=""
                onChange={(e) => e.target.value && set({ text: (s.text ?? '') + e.target.value })}
                className="rounded-full border border-dashed border-white/50 bg-transparent px-2 py-0.5 text-[12px] outline-none"
              >
                <option value="" className="text-black">{'{ } Переменная'}</option>
                {VARS.map(([v, l]) => <option key={v} value={v} className="text-black">{l}</option>)}
              </select>
            </div>
          )}
        </div>
        {buttons.length > 0 && <div className="text-[11px] leading-snug text-amo-muted">В WhatsApp кнопки придут списком «1. …», клиент отвечает цифрой или текстом кнопки.</div>}
        <label className={clsx('flex items-center gap-2 text-[12.5px]', forced && 'opacity-60')}>
          <input
            type="checkbox"
            disabled={readOnly || forced}
            checked={waiting}
            onChange={(e) => set(e.target.checked ? { noReply: s.noReply ?? { sec: 3600, next: null } } : { noReply: null, other: null })}
            className="accent-amo-blue"
          />
          Ждать ответа клиента
        </label>
        <div className="border-t border-amo-border pt-1">
          {!waiting && <Out label="Далее">{handle('next', s.next)}</Out>}
          {waiting && <Out label="Другой ответ">{handle('other', s.other)}</Out>}
          {waiting && (
            <Out tone="amber" label={<span className="inline-flex items-center gap-1">Нет ответа через <Duration disabled={readOnly} sec={s.noReply?.sec ?? 7 * 86400} onChange={(sec) => set({ noReply: { sec, next: s.noReply?.next ?? null } })} /></span>}>
              {handle('noReply', s.noReply?.next)}
            </Out>
          )}
          <Out tone="red" label="Ошибка при отправке">{handle('error', s.error)}</Out>
        </div>
      </div>
    );
  }

  if (s.type === 'internal')
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-[12px] text-amo-muted">
          Кому:
          <select disabled={readOnly} value={s.to ?? 'responsible'} onChange={(e) => set({ to: e.target.value as any })} className="rounded border border-amo-border bg-amo-bg px-1.5 py-0.5 text-[12.5px] text-amo-text outline-none">
            <option value="responsible">Ответственному за сделку</option>
            <option value="admins">Администраторам</option>
          </select>
        </div>
        <div className="rounded-xl bg-gray-500/20 p-2.5">
          <AutoText disabled={readOnly} value={s.text ?? ''} onChange={(v) => set({ text: v })} placeholder="Текст уведомления сотруднику…" className="bg-transparent text-[13.5px]" />
        </div>
        <div className="text-[11px] text-amo-muted">Придёт уведомление (колокольчик) и примечание в сделке. Клиент его не видит.</div>
        <Out label="Далее">{handle('next', s.next)}</Out>
      </div>
    );

  if (s.type === 'pause')
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2 rounded-md bg-pink-500/10 px-2.5 py-2 text-[13px]">
          Таймер: <Duration disabled={readOnly} sec={s.sec ?? 3600} onChange={(sec) => set({ sec })} />
        </div>
        <div className="text-[11px] text-amo-muted">Бот ждёт указанное время и продолжает (точность — до 2 минут).</div>
        <Out label="Далее">{handle('next', s.next)}</Out>
      </div>
    );

  if (s.type === 'condition') {
    const rules = s.rules ?? [];
    const fieldOpts: [string, string][] = [
      ['message', 'Сообщение клиента'],
      ['stage', 'Этап сделки'],
      ['pipeline', 'Воронка'],
      ['responsible', 'Ответственный'],
      ['source', 'Источник сделки'],
      ['channel', 'Номер WhatsApp (канал)'],
      ['messenger', 'Мессенджер'],
      ['tag', 'Тег сделки'],
      ['lead.name', 'Название сделки'],
      ['price', 'Бюджет'],
      ['contact.name', 'Контакт: Имя'],
      ['contact.phone', 'Контакт: Телефон'],
      ...ctx.fields.map(([k, l]) => [k, 'Сделка: ' + l] as [string, string]),
    ];
    const setRule = (id: string, conds: Cond[]) => set({ rules: rules.map((r) => (r.id === id ? { ...r, conds } : r)) });
    return (
      <div className="space-y-2">
        {rules.map((r, ri) => (
          <div key={r.id} className="rounded-md border border-violet-500/30 bg-violet-500/5 p-2">
            <div className="mb-1 flex items-center gap-2 text-[12px] font-semibold text-violet-400">
              <span className="flex-1">Если {rules.length > 1 ? `(${ri + 1})` : ''}</span>
              {!readOnly && rules.length > 1 && <button onClick={() => set({ rules: rules.filter((x) => x.id !== r.id) })} className="text-amo-muted hover:text-red-500" title="Удалить условие">🗑</button>}
              <span className="-mr-[22px]">{handle('rule:' + r.id, r.next)}</span>
            </div>
            {r.conds.map((c, ci) => (
              <div key={ci} className="mb-1 space-y-1">
                {ci > 0 && <div className="text-center text-[11px] text-amo-muted">и</div>}
                <div className="flex gap-1">
                  <select disabled={readOnly} value={c.field} onChange={(e) => setRule(r.id, r.conds.map((x, j) => (j === ci ? { ...x, field: e.target.value, value: '' } : x)))} className={sel}>
                    {fieldOpts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  {!readOnly && r.conds.length > 1 && <button onClick={() => setRule(r.id, r.conds.filter((_, j) => j !== ci))} className="px-1 text-amo-muted hover:text-red-500">×</button>}
                </div>
                <div className="flex gap-1">
                  <select disabled={readOnly} value={c.op} onChange={(e) => setRule(r.id, r.conds.map((x, j) => (j === ci ? { ...x, op: e.target.value } : x)))} className={clsx(sel, 'w-[44%]')}>
                    {OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  {!['empty', 'not_empty'].includes(c.op) && (
                    <ValueInput disabled={readOnly} field={c.field} value={c.value ?? ''} ctx={ctx} onChange={(v) => setRule(r.id, r.conds.map((x, j) => (j === ci ? { ...x, value: v } : x)))} />
                  )}
                </div>
              </div>
            ))}
            {!readOnly && <button onClick={() => setRule(r.id, [...r.conds, { field: 'message', op: 'contains', value: '' }])} className="text-[11.5px] text-amo-link hover:underline">+ и ещё условие</button>}
          </div>
        ))}
        {!readOnly && <button onClick={() => set({ rules: [...rules, { id: uid(), conds: [{ field: 'message', op: 'contains', value: '' }], next: null }] })} className="text-[12px] text-amo-link hover:underline">+ Добавить следующее условие</button>}
        <Out label="Ни одно из условий">{handle('else', s.else)}</Out>
      </div>
    );
  }

  if (s.type === 'action') {
    const p = s.params ?? {};
    const setP = (x: Record<string, any>) => set({ params: { ...p, ...x } });
    const fieldOpts: [string, string][] = [['name', 'Название сделки'], ['price', 'Бюджет'], ...ctx.fields.map(([k, l]) => [k, 'Сделка: ' + l] as [string, string]), ['contact.name', 'Контакт: Имя'], ['contact.phone', 'Контакт: Телефон (добавить)'], ['contact.email', 'Контакт: Email (добавить)']];
    return (
      <div className="space-y-2">
        <select disabled={readOnly} value={s.action} onChange={(e) => set({ action: e.target.value as any, params: {} })} className={sel}>
          {Object.entries(ACTION_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {s.action === 'change_stage' && (
          <select disabled={readOnly} value={p.stage_id ?? ''} onChange={(e) => setP({ stage_id: Number(e.target.value) || null })} className={sel}>
            <option value="">— этап —</option>
            {refs.pipelines.map((pl) => (
              <optgroup key={pl.id} label={pl.name}>
                {refs.stagesOf(pl.id).filter((x) => x.kind !== 'unsorted').map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </optgroup>
            ))}
          </select>
        )}
        {s.action === 'change_responsible' && (
          <select disabled={readOnly} value={p.user_id ?? ''} onChange={(e) => setP({ user_id: e.target.value })} className={sel}>
            <option value="">— сотрудник —</option>
            <option value="round_robin">По очереди (распределение)</option>
            {refs.profiles.filter((u) => u.is_active).map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
          </select>
        )}
        {(s.action === 'add_tag' || s.action === 'remove_tag') && (
          <>
            <input disabled={readOnly} list="sb-tags" value={p.tag ?? ''} onChange={(e) => setP({ tag: e.target.value })} placeholder="Название тега" className={inp} />
            <datalist id="sb-tags">{refs.tags.filter((t) => t.entity === 'lead').map((t) => <option key={t.id} value={t.name} />)}</datalist>
          </>
        )}
        {s.action === 'set_field' && (
          <>
            <select disabled={readOnly} value={p.field ?? ''} onChange={(e) => setP({ field: e.target.value })} className={sel}>
              <option value="">— поле —</option>
              {fieldOpts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <input disabled={readOnly} value={p.value ?? ''} onChange={(e) => setP({ value: e.target.value })} placeholder="Значение или {{reply}} — ответ клиента" className={inp} />
          </>
        )}
        {s.action === 'add_note' && (
          <AutoText disabled={readOnly} value={p.text ?? ''} onChange={(v) => setP({ text: v })} placeholder="Текст примечания (можно {{reply}})" className="rounded-md border border-amo-border bg-amo-bg px-2 py-1 text-[13px]" />
        )}
        {s.action === 'webhook' && <input disabled={readOnly} value={p.url ?? ''} onChange={(e) => setP({ url: e.target.value })} placeholder="https://…" className={inp} />}
        <Out label="Далее">{handle('next', s.next)}</Out>
      </div>
    );
  }

  if (s.type === 'validator') {
    const p = s.params ?? {};
    return (
      <div className="space-y-2">
        <div className="text-[12px] text-amo-muted">Проверяет последний ответ клиента</div>
        <select disabled={readOnly} value={s.kind ?? 'phone'} onChange={(e) => set({ kind: e.target.value as any })} className={sel}>
          <option value="phone">Телефон</option>
          <option value="email">Email</option>
          <option value="number">Число</option>
          <option value="any">Любой непустой ответ</option>
        </select>
        <select disabled={readOnly} value={p.field ?? ''} onChange={(e) => set({ params: { ...p, field: e.target.value || undefined } })} className={sel}>
          <option value="">Не сохранять ответ</option>
          <option value="contact.phone">Сохранить в: Контакт — Телефон</option>
          <option value="contact.email">Сохранить в: Контакт — Email</option>
          <option value="contact.name">Сохранить в: Контакт — Имя</option>
          <option value="price">Сохранить в: Бюджет</option>
          {ctx.fields.map(([k, l]) => <option key={k} value={k}>Сохранить в: Сделка — {l}</option>)}
        </select>
        <Out label="Корректно">{handle('next', s.next)}</Out>
        <Out tone="red" label="Некорректно">{handle('invalid', s.invalid)}</Out>
      </div>
    );
  }

  if (s.type === 'start_bot')
    return (
      <div className="space-y-2">
        <select disabled={readOnly} value={s.bot_id ?? ''} onChange={(e) => set({ bot_id: Number(e.target.value) || undefined })} className={sel}>
          <option value="">— выберите бота —</option>
          {ctx.bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <div className="text-[11px] text-amo-muted">Текущий бот завершится, запустится выбранный.</div>
      </div>
    );

  return <div className="text-[12.5px] text-amo-muted">Бот завершает работу на этом шаге.</div>;
}
