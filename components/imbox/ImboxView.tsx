'use client';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { MessengerIcon } from '../MessengerIcon';
import { createLead } from '@/lib/crud';
import { amoDate, periodRange, PERIOD_OPTIONS } from '@/lib/format';
import type { Channel, Conversation, Message } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { Avatar, Button, Dropdown, Input, MenuItem, Select } from '../ui';
import { IconFilter, IconDots } from '../icons';
import { Feed } from '../card/Feed';

interface F {
  preset: 'open' | 'needs_reply' | 'mine' | 'subscribed' | 'favorites';
  number?: string;
  period?: string;
  stageIds?: number[];
  status?: 'open' | 'closed' | 'all';
  reply?: string[];
  /** 'l:<channel_label>' — нақты нөмір (Wazzup номері), 'c:<channel_id>' — нөмірсіз арна */
  channels?: string[];
  responsible?: string[];
  participants?: string[];
  lastAuthor?: string;
  sort?: 'new' | 'unanswered' | 'favorites';
}
const MSG_NAME: Record<string, string> = { whatsapp: 'WhatsApp', telegram: 'Telegram', instagram: 'Instagram', viber: 'Viber', vk: 'VK', avito: 'Avito' };
const PRESETS: [F['preset'], string][] = [
  ['open', 'Все чаты'],
  ['needs_reply', 'Требует ответа'],
  ['mine', 'Где я ответственный'],
  ['subscribed', 'Где я подписан'],
  ['favorites', 'Избранные'],
];

const EMPTY_F: F = { preset: 'open', status: 'all', sort: 'new' };
/** Пресеттен басқа қанша сүзгі қосулы */
const countActive = (f: F) =>
  [f.number, f.period, f.stageIds?.length, f.reply?.length, f.channels?.length, f.responsible?.length, f.participants?.length, f.lastAuthor].filter(Boolean).length;

type Conv = Conversation & { lead?: any; contact?: any };

const daysAgo = (v: string) => { const d = Math.floor((Date.now() - new Date(v).getTime()) / 864e5); return d === 0 ? 'Сегодня' : `${d} дн.`; };

export function ImboxView() {
  const refs = useRefs();
  const [filter, setFilter] = useState<F>({ preset: 'open', status: 'all', sort: 'new' });
  const [list, setList] = useState<Conv[]>([]);
  const [total, setTotal] = useState(0);
  const [sel, setSel] = useState<Conv | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [labels, setLabels] = useState<{ label: string; messenger: string | null; channel_id: number }[]>([]);
  const [fOpen, setFOpen] = useState(false);
  /** Сүзгі жобасы: «Применить» басқанша тізім қайта жүктелмейді */
  const [draft, setDraft] = useState<F>(filter);
  const [mute, setMute] = useState(false);
  const [favs, setFavs] = useState<number[]>([]);
  const fRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const supabase = sb();
    let q = supabase.from('conversations').select('*, lead:leads(id,name,stage_id,responsible_id,pipeline_id,stage_changed_at), contact:contacts(id,name)', { count: 'exact' });
    // «Открытые / Закрытые» жоқ — барлық чат бір тізімде
    if (filter.preset === 'needs_reply' || filter.reply?.includes('needs')) q = q.eq('needs_reply', true);
    if (filter.reply?.length === 1 && filter.reply[0] === 'no') q = q.eq('needs_reply', false);
    if (filter.number) q = q.eq('id', Number(filter.number.replace(/\D/g, '')) || 0);
    if (filter.channels?.length) {
      const keys = filter.channels.map(String);
      const labels = keys.filter((k) => k.startsWith('l:')).map((k) => k.slice(2));
      const ids = keys.filter((k) => k.startsWith('c:') || /^\d+$/.test(k)).map((k) => Number(k.replace('c:', '')));
      const ors: string[] = [];
      if (labels.length) ors.push(`channel_label.in.(${labels.map((l) => `"${l.replace(/"/g, '')}"`).join(',')})`);
      if (ids.length) ors.push(`channel_id.in.(${ids.join(',')})`);
      if (ors.length) q = q.or(ors.join(','));
    }
    if (filter.lastAuthor) q = q.ilike('last_message_author', `%${filter.lastAuthor}%`);
    if (filter.period) {
      const [a, b] = periodRange(filter.period);
      q = q.gte('last_message_at', a.toISOString()).lte('last_message_at', b.toISOString());
    }
    const resp = filter.preset === 'mine' ? [refs.me.id] : filter.responsible;
    if (resp?.length || filter.stageIds?.length) {
      let lq = supabase.from('leads').select('id').is('deleted_at', null);
      if (resp?.length) lq = lq.in('responsible_id', resp);
      if (filter.stageIds?.length) lq = lq.in('stage_id', filter.stageIds);
      const { data } = await lq.limit(10000);
      q = q.in('lead_id', (data ?? []).map((r: any) => r.id).concat(0));
    }
    const part = filter.preset === 'subscribed' ? [refs.me.id] : filter.participants;
    if (part?.length) {
      const { data } = await supabase.from('conversation_participants').select('conversation_id').in('user_id', part);
      q = q.in('id', (data ?? []).map((r: any) => r.conversation_id).concat(0));
    }
    const { data: fv } = await supabase.from('conversation_favorites').select('conversation_id').eq('user_id', refs.me.id);
    const favIds = (fv ?? []).map((r: any) => r.conversation_id);
    setFavs(favIds);
    if (filter.preset === 'favorites') q = q.in('id', favIds.concat(0));
    q = filter.sort === 'unanswered' ? q.order('needs_reply', { ascending: false }).order('last_message_at', { ascending: false }) : q.order('last_message_at', { ascending: false, nullsFirst: false });
    const { data, count } = await q.limit(200);
    let rows: Conv[] = data ?? [];
    if (filter.sort === 'favorites') rows = [...rows].sort((a, b) => Number(favIds.includes(b.id)) - Number(favIds.includes(a.id)));
    setList(rows);
    setTotal(count ?? 0);
    setSel((s) => (s ? rows.find((r) => r.id === s.id) ?? s : typeof window !== 'undefined' && window.innerWidth < 768 ? null : rows[0] ?? null));
  }, [filter, refs.me.id]);

  useEffect(() => {
    load();
    sb().from('channels').select('id, kind, name, is_active, pipeline_id').then(({ data }: any) => setChannels(data ?? []));
    // Каналдар сүзгісі: әр Wazzup нөмірі жеке (беседалардағы channel_label бойынша)
    sb()
      .from('conversations')
      .select('channel_id, channel_label, messenger')
      .not('channel_label', 'is', null)
      .order('last_message_at', { ascending: false })
      .limit(5000)
      .then(({ data }: any) => {
        const m = new Map<string, { label: string; messenger: string | null; channel_id: number }>();
        (data ?? []).forEach((r: any) => !m.has(r.channel_label) && m.set(r.channel_label, { label: r.channel_label, messenger: r.messenger, channel_id: r.channel_id }));
        setLabels([...m.values()]);
      });
  }, [load]);

  // Жаңа хабар келгенде тізімді жаңарту + дыбыс
  useEffect(() => {
    const supabase = sb();
    const ch = supabase
      .channel('imbox')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, (p: { new: Message }) => {
        if (p.new.direction === 'in' && !mute) {
          try {
            new Audio('data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=').play();
          } catch {}
        }
        load();
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [load, mute]);

  useEffect(() => {
    const h = (e: MouseEvent) => fRef.current && !fRef.current.contains(e.target as Node) && setFOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  async function toggleFav(id: number) {
    const supabase = sb();
    if (favs.includes(id)) await supabase.from('conversation_favorites').delete().eq('conversation_id', id).eq('user_id', refs.me.id);
    else await supabase.from('conversation_favorites').insert({ conversation_id: id, user_id: refs.me.id });
    load();
  }
  async function createLeadFor(c: Conv) {
    const pipe = channels.find((x) => x.id === c.channel_id)?.pipeline_id ?? refs.pipelines.find((p) => p.is_main)?.id;
    const stage = refs.stagesOf(pipe ?? 0).find((s) => s.kind === 'open');
    if (!stage) return;
    const lead = await createLead({ name: `Заявка от (${c.external_user_name ?? c.number})`, stage_id: stage.id, responsible_id: refs.me.id });
    await ok(sb().from('conversations').update({ lead_id: lead.id }).eq('id', c.id));
    if (c.contact_id) await sb().from('lead_contacts').upsert({ lead_id: lead.id, contact_id: c.contact_id, is_main: true });
    load();
  }

  const stage = sel?.lead ? refs.stage(sel.lead.stage_id) : undefined;
  const activeCount = countActive(filter);
  function applyFilter(f: F) {
    setFilter({ ...f, number: f.number?.trim() || undefined, lastAuthor: f.lastAuthor?.trim() || undefined });
    setFOpen(false);
  }
  function resetFilter() {
    const f = { ...EMPTY_F, sort: filter.sort };
    setFilter(f);
    setDraft(f);
    setFOpen(false);
  }

  return (
    <div className="flex h-screen min-w-0">
      <div className={clsx('w-full shrink-0 flex-col border-r border-amo-border bg-white md:flex md:w-[280px] lg:w-[320px]', sel ? 'hidden' : 'flex')}>
        <div className="relative flex h-12 items-center gap-2 border-b px-3 text-[13px]" ref={fRef}>
          <button
            onClick={() => { setDraft(filter); setFOpen((o) => !o); }}
            className={clsx('flex min-w-0 flex-1 items-center gap-2', activeCount ? 'text-amo-blue' : 'text-amo-muted')}
          >
            <IconFilter size={18} />
            <span className="truncate">{PRESETS.find(([k]) => k === filter.preset)?.[1] ?? 'Фильтр'}</span>
            {activeCount > 0 && <span className="rounded-full bg-amo-blue px-1.5 text-[11px] font-bold text-white">{activeCount}</span>}
          </button>
          {(activeCount > 0 || filter.preset !== 'open') && (
            <button onClick={resetFilter} title="Сбросить фильтр" className="px-1 text-lg leading-none text-amo-muted hover:text-amo-blue">×</button>
          )}
          <span className="text-sm text-amo-muted">Всего: {total}</span>
          <Dropdown trigger={<button className="p-1 text-amo-muted"><IconDots size={20} /></button>}>
            {(close) => (
              <>
                <MenuItem onClick={() => { setMute(!mute); close(); }}>{mute ? 'Включить звук' : 'Отключить звук'}</MenuItem>
                <div className="px-4 py-1 text-xs text-amo-muted">Сортировка</div>
                {([['new', 'Сначала новые'], ['unanswered', 'Неотвеченные'], ['favorites', 'Избранные']] as [F['sort'], string][]).map(([k, l]) => (
                  <MenuItem key={k} onClick={() => { setFilter({ ...filter, sort: k }); close(); }}>{filter.sort === k ? '✓ ' : ''}{l}</MenuItem>
                ))}
              </>
            )}
          </Dropdown>
          {fOpen && (
            <div className="absolute left-0 top-12 z-40 flex w-[min(560px,calc(100vw-75px))] rounded-b border bg-white shadow-xl">
              <div className="w-36 shrink-0 border-r py-2 sm:w-48">
                {PRESETS.map(([k, l]) => (
                  <button key={k} onClick={() => applyFilter({ ...draft, preset: k })} className={clsx('block w-full px-4 py-2 text-left text-sm hover:bg-gray-50', filter.preset === k && 'font-semibold text-amo-blue')}>
                    {l}
                  </button>
                ))}
              </div>
              <div
                className="flex flex-1 flex-col gap-2 p-3"
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') applyFilter(draft); }}
              >
                <Input placeholder="Номер беседы" value={draft.number ?? ''} onChange={(e) => setDraft({ ...draft, number: e.target.value })} />
                <Select value={draft.period ?? ''} onChange={(e) => setDraft({ ...draft, period: e.target.value || undefined })} placeholder="За все время" options={PERIOD_OPTIONS} />
                <MultiSelect placeholder="Воронки, этапы" options={refs.stages.map((s) => [s.id, `${refs.pipeline(s.pipeline_id)?.name}: ${s.name}`])} value={draft.stageIds ?? []} onChange={(v) => setDraft({ ...draft, stageIds: v })} />
                <MultiSelect placeholder="Статус отвеченности" options={[['no', 'Не требует ответа'], ['needs', 'Требует ответа']]} value={draft.reply ?? []} onChange={(v) => setDraft({ ...draft, reply: v })} />
                <MultiSelect
                  placeholder="Каналы"
                  options={[
                    ...labels.map((l) => [`l:${l.label}`, [channels.find((c) => c.id === l.channel_id)?.name, MSG_NAME[l.messenger ?? ''] ?? l.messenger, l.label].filter(Boolean).join(' · ')] as [string, string]),
                    ...channels.filter((c) => !labels.some((l) => l.channel_id === c.id)).map((c) => [`c:${c.id}`, c.name] as [string, string]),
                  ]}
                  value={(draft.channels ?? []).map(String)}
                  onChange={(v) => setDraft({ ...draft, channels: v })}
                />
                <MultiSelect placeholder="Ответственный за сделку" options={refs.profiles.map((p) => [p.id, p.full_name])} value={draft.responsible ?? []} onChange={(v) => setDraft({ ...draft, responsible: v })} />
                <MultiSelect placeholder="Участники" options={refs.profiles.map((p) => [p.id, p.full_name])} value={draft.participants ?? []} onChange={(v) => setDraft({ ...draft, participants: v })} />
                <Input placeholder="Автор последнего сообщения" value={draft.lastAuthor ?? ''} onChange={(e) => setDraft({ ...draft, lastAuthor: e.target.value })} />
                <div className="text-xs text-amo-muted">Поиск по сообщениям — через фильтр «Номер беседы» или карточку сделки.</div>
                <div className="mt-1 flex gap-2 border-t pt-3">
                  <Button variant="primary" onClick={() => applyFilter(draft)}>Применить</Button>
                  <Button onClick={() => setDraft({ ...EMPTY_F, sort: filter.sort })}>Сбросить</Button>
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="flex-1 overflow-y-auto">
          {list.map((c) => (
            <div key={c.id} onClick={() => setSel(c)} className={clsx('flex cursor-pointer gap-2.5 border-b px-3 py-2 text-[13px]', sel?.id === c.id ? 'bg-amo-blue text-white' : 'hover:bg-gray-50')}>
              <div className="relative h-9 w-9 shrink-0">
                <Avatar name={c.external_user_name ?? c.contact?.name ?? '?'} size={36} url={c.avatar_url} />
                <span className="absolute -bottom-0.5 -right-0.5 rounded-full ring-2 ring-amo-panel">
                  <MessengerIcon messenger={c.messenger} size={15} />
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className={clsx('rounded px-1.5 text-[11px] font-bold', sel?.id === c.id ? 'bg-white/25 text-white' : c.needs_reply ? 'bg-green-500 text-white' : 'bg-green-500/25 text-green-400')}>{c.number}</span>
                  <span className={clsx('text-[11px]', sel?.id === c.id ? 'text-white/80' : 'text-amo-muted')}>{amoDate(c.last_message_at)}</span>
                </div>
                <div className={clsx('truncate', c.needs_reply ? 'font-bold' : 'font-semibold')}>{c.lead?.name ?? c.contact?.name ?? c.external_user_name}</div>
                <div className={clsx('truncate text-xs', sel?.id === c.id ? 'text-white/80' : 'text-amo-muted')}>
                  {c.last_message_author ? c.last_message_author + ': ' : ''}
                  {c.last_message_text}
                </div>
              </div>
              <button onClick={(e) => { e.stopPropagation(); toggleFav(c.id); }} className={favs.includes(c.id) ? 'text-amber-400' : 'opacity-30'}>★</button>
            </div>
          ))}
        </div>
      </div>
      <div className={clsx('min-w-0 flex-1 flex-col', sel ? 'flex' : 'hidden md:flex')}>
        {sel ? (
          <>
            <div className="flex h-12 items-center gap-2 bg-[#2b3e50] px-3 text-white md:gap-3 md:px-4">
              <button onClick={() => setSel(null)} className="shrink-0 px-1 text-2xl leading-none md:hidden" title="К списку">‹</button>
              <Avatar name={sel.external_user_name ?? sel.contact?.name ?? '?'} size={30} url={sel.avatar_url} />
              {sel.lead ? (
                <Link href={`/leads/${sel.lead.id}`} className="min-w-0 truncate text-[15px] font-semibold hover:underline">{sel.lead.name}</Link>
              ) : (
                <span className="min-w-0 truncate text-[15px] font-semibold">{sel.contact?.name ?? sel.external_user_name}</span>
              )}
              {sel.channel_label && (
                <span className="hidden shrink-0 items-center gap-1.5 rounded border border-white/30 px-2 py-0.5 text-sm lg:flex">
                  <MessengerIcon messenger={sel.messenger} size={14} /> {sel.channel_label}
                </span>
              )}
              <div className="flex-1" />
              {stage && (
                <div className="w-32 shrink-0 sm:w-40 xl:w-64">
                  <div className="truncate text-xs text-white/50">{refs.pipeline(stage.pipeline_id)?.name}{sel.lead?.stage_changed_at && <span className="ml-1">· {daysAgo(sel.lead.stage_changed_at)}</span>}</div>
                  <select
                    className="w-full bg-transparent font-semibold outline-none"
                    value={stage.id}
                    onChange={async (e) => { await sb().from('leads').update({ stage_id: Number(e.target.value) }).eq('id', sel.lead.id); load(); }}
                  >
                    {refs.stagesOf(stage.pipeline_id).map((s) => <option key={s.id} value={s.id} className="text-black">{s.name}</option>)}
                  </select>
                  <div className="mt-1 h-1 rounded" style={{ background: stage.color }} />
                </div>
              )}
              {!sel.lead && <Button variant="primary" onClick={() => createLeadFor(sel)}>Создать сделку</Button>}
            </div>
            <div className="flex-1 overflow-hidden">
              {sel.lead ? (
                <Feed key={'l' + sel.lead.id} entity="lead" entityId={sel.lead.id} />
              ) : sel.contact_id ? (
                <Feed key={'c' + sel.contact_id} entity="contact" entityId={sel.contact_id} />
              ) : (
                <div className="p-8 text-amo-muted">Беседа без контакта</div>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-amo-muted">Выберите беседу</div>
        )}
      </div>
    </div>
  );
}
