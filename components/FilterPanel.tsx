'use client';
import { ok } from '@/lib/db';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useRefs } from './RefsProvider';
import { MultiSelect } from './MultiSelect';
import { Input, Select } from './ui';
import { IconSearch, IconClose } from './icons';
import { sb } from '@/lib/supabase/client';
import { CONTACT_PRESETS, LEAD_PRESETS, UNSORTED_CATS, isFilterEmpty, type EntityFilter } from '@/lib/filters';
import { DateRangePicker, periodLabel } from './DateRangePicker';

const UTM_KEYS = ['utm_content', 'utm_medium', 'utm_campaign', 'utm_source', 'utm_term', 'utm_referrer', 'roistat', 'referrer',
  'openstat_service', 'openstat_campaign', 'openstat_ad', 'openstat_source', 'from', 'gclientid', '_ym_uid', '_ym_counter', 'gclid', 'yclid', 'fbclid'];

interface Saved { id: number; name: string; params: EntityFilter }

export function FilterPanel({
  entity,
  value,
  onChange,
  total,
  totalLabel,
}: {
  entity: 'lead' | 'contact' | 'company';
  value: EntityFilter;
  onChange: (f: EntityFilter) => void;
  total?: React.ReactNode;
  totalLabel?: string;
}) {
  const refs = useRefs();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<EntityFilter>(value);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [tagQ, setTagQ] = useState('');
  const [showStats, setShowStats] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const presets = entity === 'lead' ? LEAD_PRESETS : CONTACT_PRESETS;

  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    sb()
      .from('saved_filters')
      .select('*')
      .eq('entity', entity)
      .order('sort')
      .then(({ data }: { data: Saved[] | null }) => setSaved(data ?? []));
  }, [entity]);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, []);

  const set = (patch: Partial<EntityFilter>) => setDraft((d) => ({ ...d, ...patch }));
  const apply = (f = draft) => {
    onChange(f);
    setOpen(false);
  };
  const userOpts = refs.profiles.map((p) => [p.id, p.full_name] as [string, string]);
  const pipelineStages = refs.stages
    .filter((s) => !value.pipelineId || s.pipeline_id === value.pipelineId)
    .sort((a, b) => a.sort - b.sort);
  const fields = refs.fieldsOf(entity).filter((f) => !f.is_stats);
  const tags = refs.tags.filter((t) => t.entity === entity && t.name.toLowerCase().includes(tagQ.toLowerCase()));
  const presetLabel = presets.find(([k]) => k === value.preset)?.[1];
  const active = !isFilterEmpty(value) || (value.preset && value.preset !== presets[0][0]);

  // Қолданылған сүзгілер — іздеу жолағында чип ретінде, әрқайсысын бір басумен алып тастауға болады
  const nameOf = (list: [string | number, string][], ids?: (string | number)[]) => {
    const n = (ids ?? []).map((id) => list.find(([k]) => k === id)?.[1]).filter(Boolean) as string[];
    return n.length <= 2 ? n.join(', ') : `${n.slice(0, 2).join(', ')} +${n.length - 2}`;
  };
  const chips: { key: string; label: string; clear: Partial<EntityFilter> }[] = [];
  if (value.period) chips.push({ key: 'period', label: `${{ closed: 'Закрыты', updated: 'Изменены' }[value.dateField as 'closed' | 'updated'] ?? 'Созданы'}: ${periodLabel(value.period, value.from, value.to)}`, clear: { period: undefined, from: undefined, to: undefined } });
  if (value.stageIds?.length) chips.push({ key: 'st', label: nameOf(pipelineStages.map((x) => [x.id, x.name]), value.stageIds), clear: { stageIds: [] } });
  if (value.responsible?.length) chips.push({ key: 'resp', label: nameOf(userOpts, value.responsible), clear: { responsible: [] } });
  if (value.createdBy?.length) chips.push({ key: 'cb', label: 'Создал: ' + nameOf(userOpts, value.createdBy), clear: { createdBy: [] } });
  if (value.updatedBy?.length) chips.push({ key: 'ub', label: 'Изменил: ' + nameOf(userOpts, value.updatedBy), clear: { updatedBy: [] } });
  if (value.sourceIds?.length) chips.push({ key: 'src', label: nameOf(refs.sources.map((x) => [x.id, x.name]), value.sourceIds), clear: { sourceIds: [] } });
  if (value.lossReasonIds?.length) chips.push({ key: 'loss', label: nameOf(refs.lossReasons.map((x) => [x.id, x.name]), value.lossReasonIds), clear: { lossReasonIds: [] } });
  if (value.unsorted?.length) chips.push({ key: 'uns', label: nameOf(UNSORTED_CATS, value.unsorted), clear: { unsorted: [] } });
  if (value.priceFrom || value.priceTo) chips.push({ key: 'price', label: `Бюджет ${value.priceFrom ? 'от ' + value.priceFrom : ''} ${value.priceTo ? 'до ' + value.priceTo : ''}`.trim(), clear: { priceFrom: undefined, priceTo: undefined } });
  if (value.tagIds?.length) chips.push({ key: 'tags', label: '#' + nameOf(refs.tags.map((x) => [x.id, x.name]), value.tagIds), clear: { tagIds: [] } });
  const extra = (value.custom && Object.values(value.custom).some(Boolean)) || (value.customRange && Object.values(value.customRange).some((r) => r?.some(Boolean))) ||
    (value.utm && Object.values(value.utm).some(Boolean)) || (value.contact && Object.values(value.contact).some(Boolean)) || !!value.conversationNumber;
  if (extra) chips.push({ key: 'extra', label: 'Доп. условия', clear: { custom: {}, customRange: {}, utm: {}, contact: {}, conversationNumber: undefined } });
  const draftCount = [draft.period, draft.stageIds?.length, draft.responsible?.length, draft.createdBy?.length, draft.updatedBy?.length, draft.sourceIds?.length,
    draft.lossReasonIds?.length, draft.unsorted?.length, draft.priceFrom || draft.priceTo, draft.tagIds?.length].filter(Boolean).length;

  async function saveCurrent() {
    const name = prompt('Название фильтра');
    if (!name) return;
    const { data } = await sb()
      .from('saved_filters')
      .insert({ user_id: refs.me.id, entity, name, params: draft, sort: saved.length })
      .select()
      .single();
    if (data) setSaved((s) => [...s, data]);
  }
  async function removeSaved(id: number) {
    await ok(sb().from('saved_filters').delete().eq('id', id));
    setSaved((s) => s.filter((x) => x.id !== id));
  }

  return (
    <div className="relative flex-1" ref={ref}>
      <div className="flex h-16 items-center gap-2 border-l border-r border-amo-border px-4">
        <IconSearch size={18} className="text-amo-muted" />
        {active && presetLabel && (
          <span className="shrink-0 rounded bg-amo-blue/10 px-2 py-0.5 text-xs text-amo-blue">{presetLabel}</span>
        )}
        <div className="flex min-w-0 shrink items-center gap-1 overflow-hidden">
          {chips.map((c) => (
            <span key={c.key} className="flex max-w-[220px] shrink-0 items-center gap-1 rounded-full bg-amo-blue/10 py-0.5 pl-2.5 pr-1 text-xs text-amo-blue">
              <button className="truncate" onClick={() => setOpen(true)} title={c.label}>{c.label}</button>
              <button onClick={() => onChange({ ...value, ...c.clear })} className="rounded-full px-1 hover:bg-amo-blue/20" title="Убрать">×</button>
            </span>
          ))}
        </div>
        <input
          className="min-w-[120px] flex-1 bg-transparent text-sm outline-none"
          placeholder="Поиск и фильтр"
          value={draft.q ?? ''}
          onFocus={() => setOpen(true)}
          onChange={(e) => set({ q: e.target.value })}
          onKeyDown={(e) => e.key === 'Enter' && apply()}
        />
        {total !== undefined && (
          <span className="whitespace-nowrap text-sm text-amo-muted">
            {total} {totalLabel}
          </span>
        )}
        {active && (
          <button
            onClick={() => apply({ preset: presets[0][0], pipelineId: value.pipelineId })}
            className="text-amo-blue"
            title="Сбросить"
          >
            <IconClose size={18} />
          </button>
        )}
      </div>
      {open && (
        <div className="absolute left-0 top-16 z-40 flex max-h-[75vh] w-[900px] max-w-[calc(100vw-80px)] overflow-hidden rounded-b border border-amo-border bg-white shadow-xl">
          <div className="w-56 shrink-0 overflow-y-auto border-r border-amo-border py-3">
            {presets.map(([k, l]) => (
              <button
                key={k}
                onClick={() => apply({ preset: k, pipelineId: value.pipelineId })}
                className={clsx('block w-full px-5 py-2.5 text-left text-sm hover:bg-gray-50', value.preset === k && 'font-semibold text-amo-blue')}
              >
                {l}
              </button>
            ))}
            {saved.map((s) => (
              <div key={s.id} className="group flex items-center hover:bg-gray-50">
                <button onClick={() => apply({ ...s.params, pipelineId: value.pipelineId })} className="flex-1 px-5 py-2.5 text-left text-sm">
                  {s.name}
                </button>
                <button onClick={() => removeSaved(s.id)} className="hidden px-3 text-amo-muted group-hover:block">
                  ×
                </button>
              </div>
            ))}
            <button onClick={saveCurrent} className="mt-2 px-5 text-xs font-bold uppercase text-amo-blue">
              Сохранить
            </button>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto p-4">
            <div className="mb-1 text-xs font-bold uppercase text-amo-muted">
              Свойства {entity === 'lead' ? 'сделок' : entity === 'contact' ? 'контактов' : 'компаний'}
            </div>
            <Input placeholder="Наименование" value={draft.q ?? ''} onChange={(e) => set({ q: e.target.value })} />
            <div className="flex items-start gap-2">
              <div className="flex h-9 shrink-0 items-center rounded-lg border border-amo-border p-0.5 text-xs">
                {([['created', 'Созданы'], ['closed', 'Закрыты'], ['updated', 'Изменены']] as const).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => set({ dateField: k })}
                    className={clsx('rounded-md px-2.5 py-1.5 transition', (draft.dateField ?? 'created') === k ? 'bg-amo-blue text-white' : 'text-amo-muted hover:text-amo-text')}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <div className="flex-1">
                <DateRangePicker inline period={draft.period} from={draft.from} to={draft.to} onChange={(v) => set(v)} />
              </div>
            </div>
            {entity === 'lead' && (
              <>
                <MultiSelect
                  placeholder="Активные статусы"
                  options={pipelineStages.map((s) => [s.id, s.name])}
                  colors={Object.fromEntries(pipelineStages.map((s) => [String(s.id), s.color]))}
                  value={draft.stageIds ?? []}
                  onChange={(v) => set({ stageIds: v })}
                />
                <MultiSelect placeholder="Категория неразобранного" options={UNSORTED_CATS} value={draft.unsorted ?? []} onChange={(v) => set({ unsorted: v })} />
                <MultiSelect
                  placeholder="Источник сделки"
                  options={refs.sources.map((s) => [s.id, s.name])}
                  value={draft.sourceIds ?? []}
                  onChange={(v) => set({ sourceIds: v })}
                />
                <MultiSelect
                  placeholder="Причины отказа"
                  options={refs.lossReasons.map((s) => [s.id, s.name])}
                  value={draft.lossReasonIds ?? []}
                  onChange={(v) => set({ lossReasonIds: v })}
                />
              </>
            )}
            <MultiSelect placeholder={entity === 'lead' ? 'Менеджеры' : 'Ответственные'} options={userOpts} value={draft.responsible ?? []} onChange={(v) => set({ responsible: v })} />
            <MultiSelect placeholder="Кем создана" options={userOpts} value={draft.createdBy ?? []} onChange={(v) => set({ createdBy: v })} />
            <MultiSelect placeholder="Кем изменена" options={userOpts} value={draft.updatedBy ?? []} onChange={(v) => set({ updatedBy: v })} />
            {entity === 'lead' && (
              <div className="grid grid-cols-2 gap-2">
                <Input placeholder="Бюджет от" value={draft.priceFrom ?? ''} onChange={(e) => set({ priceFrom: e.target.value })} />
                <Input placeholder="до" value={draft.priceTo ?? ''} onChange={(e) => set({ priceTo: e.target.value })} />
              </div>
            )}
            {fields.length > 0 && <div className="pt-1 text-[11px] font-bold uppercase text-amo-muted">Поля</div>}
            {fields.map((f) => {
              const key = String(f.code ?? f.id);
              const cv = draft.custom?.[key] ?? '';
              const setCv = (v: string) => set({ custom: { ...draft.custom, [key]: v } });
              const rng = draft.customRange?.[key] ?? ['', ''];
              const setR = (i: 0 | 1, v: string) => set({ customRange: { ...draft.customRange, [key]: (i === 0 ? [v, rng[1]] : [rng[0], v]) as [string, string] } });
              if (f.type === 'number' || f.type === 'price')
                return (
                  <div key={f.id} className="grid grid-cols-2 gap-2">
                    <Input type="number" placeholder={`${f.name} от`} value={rng[0]} onChange={(e) => setR(0, e.target.value)} />
                    <Input type="number" placeholder="до" value={rng[1]} onChange={(e) => setR(1, e.target.value)} />
                  </div>
                );
              if (f.type === 'date' || f.type === 'birthday' || f.type === 'date_time')
                return (
                  <div key={f.id}>
                    <div className="mb-0.5 text-xs text-amo-muted">{f.name}</div>
                    <div className="grid grid-cols-2 gap-2">
                      <Input type="date" title={`${f.name}: с`} value={rng[0]} onChange={(e) => setR(0, e.target.value)} />
                      <Input type="date" title={`${f.name}: по`} value={rng[1]} onChange={(e) => setR(1, e.target.value)} />
                    </div>
                  </div>
                );
              if (f.type === 'select' || f.type === 'radiobutton')
                return (
                  <Select key={f.id} value={cv} onChange={(e) => setCv(e.target.value)} placeholder={`${f.name}: Все значения`}
                    options={[['∗', 'Заполнено'], ['∅', 'Не заполнено'], ...f.options.map((o) => ['=' + o, o] as [string, string])]} />
                );
              if (f.type === 'multiselect')
                return (
                  <Select key={f.id} value={cv} onChange={(e) => setCv(e.target.value)} placeholder={`${f.name}: Все значения`}
                    options={[['∗', 'Заполнено'], ['∅', 'Не заполнено'], ...f.options.map((o) => ['∋' + o, o] as [string, string])]} />
                );
              if (f.type === 'checkbox')
                return (
                  <Select key={f.id} value={cv} onChange={(e) => setCv(e.target.value)} placeholder={`${f.name}: Все значения`}
                    options={[['=true', 'Да'], ['=false', 'Нет']]} />
                );
              return <Input key={f.id} placeholder={`${f.name}: содержит…`} value={cv} onChange={(e) => setCv(e.target.value)} />;
            })}
            {entity === 'lead' && (
              <>
                <button className="text-sm text-amo-muted" onClick={() => setShowStats((s) => !s)}>
                  Статистика {showStats ? '▾' : '▸'}
                </button>
                {showStats &&
                  UTM_KEYS.map((k) => (
                    <Input key={k} placeholder={k} value={draft.utm?.[k] ?? ''} onChange={(e) => set({ utm: { ...draft.utm, [k]: e.target.value } })} />
                  ))}
                <div className="border-t pt-2 text-xs font-bold uppercase text-amo-muted">Беседы и чаты</div>
                <Input placeholder="Номер беседы" value={draft.conversationNumber ?? ''} onChange={(e) => set({ conversationNumber: e.target.value })} />
                <button className="border-t pt-2 text-left text-xs font-bold uppercase text-amo-muted" onClick={() => setShowContact((s) => !s)}>
                  Свойства связанных контактов {showContact ? '▾' : '▸'}
                </button>
                {showContact && (
                  <>
                    <Input placeholder="Наименование" value={draft.contact?.name ?? ''} onChange={(e) => set({ contact: { ...draft.contact, name: e.target.value } })} />
                    <Input placeholder="Телефон" value={draft.contact?.phone ?? ''} onChange={(e) => set({ contact: { ...draft.contact, phone: e.target.value } })} />
                    <Input placeholder="Email" value={draft.contact?.email ?? ''} onChange={(e) => set({ contact: { ...draft.contact, email: e.target.value } })} />
                    <Input placeholder="Должность" value={draft.contact?.position ?? ''} onChange={(e) => set({ contact: { ...draft.contact, position: e.target.value } })} />
                  </>
                )}
              </>
            )}
            <div className="sticky bottom-0 flex gap-2 bg-white pt-3">
              <button onClick={() => apply()} className="rounded bg-amo-blue px-4 py-1.5 text-sm font-semibold text-white">
                Применить{draftCount ? ` · ${draftCount}` : ''}
              </button>
              <button onClick={() => setDraft({ preset: presets[0][0], pipelineId: value.pipelineId })} className="px-3 text-sm text-amo-muted">
                Сбросить
              </button>
            </div>
          </div>

          <div className="w-60 shrink-0 overflow-y-auto border-l border-amo-border p-4">
            <div className="mb-2 flex items-center justify-between text-xs font-bold uppercase text-amo-muted">
              Теги
              <a href="/settings/tags" className="normal-case text-amo-link underline">
                Управление
              </a>
            </div>
            <Input placeholder="Найти тег" value={tagQ} onChange={(e) => setTagQ(e.target.value)} />
            <div className="mt-2 flex flex-wrap gap-1">
              {tags.map((t) => {
                const on = draft.tagIds?.includes(t.id);
                return (
                  <button
                    key={t.id}
                    onClick={() => set({ tagIds: on ? draft.tagIds!.filter((x) => x !== t.id) : [...(draft.tagIds ?? []), t.id] })}
                    className={clsx('rounded border px-1.5 py-0.5 text-xs', on ? 'border-amo-blue bg-amo-blue text-white' : 'border-amo-border')}
                  >
                    {t.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
