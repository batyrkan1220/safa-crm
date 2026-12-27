'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { kickBots } from '@/lib/bots/kick';
import { ok } from '@/lib/db';
import { amoConfirm } from '@/lib/confirm';
import Link from 'next/link';
import { humanError } from '@/lib/errors';
import { useRouter } from 'next/navigation';
import { FieldEditor } from '../settings/FieldEditor';
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { setTags, downloadCsv } from '@/lib/crud';
import { daysSince, dt, money, phoneFmt, normalizePhone } from '@/lib/format';
import type { Company, Contact, Lead } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { Avatar, Dropdown, Input, MenuItem, Modal, Button, Tabs, useToast, UserOptions } from '../ui';
import { IconBack, IconDots } from '../icons';
import { FieldValue } from './FieldValue';
import { Feed } from './Feed';
import { CallButton } from '../phone/CallButton';
import { callPhone } from '@/lib/phone';
import { FilesTab } from './FilesTab';
import { KaspiInvoiceBar } from './KaspiInvoice';

type Entity = 'lead' | 'contact' | 'company';
type Rec = Lead | Contact | Company;
const TABLE: Record<Entity, string> = { lead: 'leads', contact: 'contacts', company: 'companies' };

export function EntityCard({ entity, initial }: { entity: Entity; initial: Rec }) {
  const refs = useRefs();
  const router = useRouter();
  // amo-дағыдай: өрістерді тікелей карточкадан жасау/өңдеу (әкімші)
  const [fieldsMode, setFieldsMode] = useState(false);
  const [fieldEdit, setFieldEdit] = useState<number | 'new' | null>(null);
  const fieldsChanged = () => { setFieldEdit(null); router.refresh(); };
  // Өрісті сделкадан тікелей өшіру (тек әкімші). Мәндер жазбада сақталады, өріс тек көрінбейді.
  async function deleteField(f: { id: number; name: string }) {
    const { amoConfirm } = await import('@/lib/confirm');
    if (!(await amoConfirm(`Удалить поле «${f.name}» из всех сделок? Восстановить будет нельзя.`, 'Удалить'))) return;
    const { error } = await sb().from('custom_fields').delete().eq('id', f.id);
    if (error) return toast(humanError(error.message), true);
    toast('Поле удалено');
    fieldsChanged();
  }
  /** Өрістің орнын ауыстыру (тек «Настроить поля» режимінде) */
  async function moveField(f: { id: number; group_id: number | null }, dir: -1 | 1) {
    const list = refs.fieldsOf(entity).filter((x) => !x.is_stats && (x.group_id ?? null) === (f.group_id ?? null));
    const i = list.findIndex((x) => x.id === f.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const order = list.map((x) => x.id);
    [order[i], order[j]] = [order[j], order[i]];
    const base = Math.min(...list.map((x) => x.sort));
    const supabase = sb();
    // Тек орны өзгерген өрістерді жаңарту
    const changed = order.map((id, k) => ({ id, sort: base + k })).filter((r) => list.find((x) => x.id === r.id)?.sort !== r.sort);
    try {
      await Promise.all(changed.map((r) => ok(supabase.from('custom_fields').update({ sort: r.sort }).eq('id', r.id))));
    } catch { return; }
    router.refresh();
  }
  const { toast, toastNode } = useToast();
  const [rec, setRec] = useState<any>(initial);
  const [tab, setTab] = useState('main');
  const [tags, setTagList] = useState<string[]>([]);
  const [tagEdit, setTagEdit] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const [nameEdit, setNameEdit] = useState(false);
  const [stageOpen, setStageOpen] = useState(false);
  const [linked, setLinked] = useState<{ contacts: Contact[]; company: Company | null; leads: Lead[] }>({ contacts: [], company: null, leads: [] });
  const [stats, setStats] = useState<Record<string, number>>({});
  const [feedKey, setFeedKey] = useState(0);
  // amoCRM-дегідей: өрістер өзгерген соң төменде «Сохранить / Отмена» шығады
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saved, setSaved] = useState<any>(initial);
  const dirty = Object.keys(draft).length > 0;
  // Өрісті өңдей бастағанда-ақ «Сохранить / Отмена» көрінеді
  const [editingField, setEditingField] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const recRef = useRef<any>(null);
  recRef.current = rec;
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);
  const change = (p: Record<string, unknown>) => {
    setRec((r: any) => ({ ...r, ...p }));
    setDraft((d) => ({ ...d, ...p }));
  };
  async function saveDraft() {
    setEditingField(false);
    const all = draftRef.current;
    if (!Object.keys(all).length) return;
    // Жауаптыны ауыстыру сделкада — бөлек функция арқылы (менеджер өз сделкасын басқаға бере алады)
    const { responsible_id, ...d } = all as Record<string, unknown>;
    if (Object.keys(d).length) {
      const { error } = await sb().from(TABLE[entity]).update(d).eq('id', rec.id);
      if (error) return toast(humanError(error.message), true);
    }
    if (responsible_id !== undefined) {
      if (entity === 'lead' && responsible_id) {
        const { data, error } = await sb().rpc('reassign_leads', { p_ids: [rec.id], p_user: responsible_id });
        if (error || !data) return toast(error ? humanError(error.message) : 'Недостаточно прав, чтобы сменить ответственного', true);
      } else {
        const { error } = await sb().from(TABLE[entity]).update({ responsible_id }).eq('id', rec.id);
        if (error) return toast(humanError(error.message), true);
      }
    }
    setDraft({});
    setSaved({ ...recRef.current });
    setFeedKey((k) => k + 1);
    if (entity === 'lead' && ('stage_id' in all || 'responsible_id' in all)) kickBots();
    toast('Сохранено');
  }
  function cancelDraft() {
    setEditingField(false);
    (document.activeElement as HTMLElement | null)?.blur?.();
    setRec(saved);
    setDraft({});
  }

  const reload = useCallback(async () => {
    const supabase = sb();
    const { data } = await supabase.from(TABLE[entity]).select('*').eq('id', rec.id).single();
    if (data) {
      setRec(data);
      setSaved(data);
    }
  }, [entity, rec.id]);

  const loadLinked = useCallback(async () => {
    const supabase = sb();
    // Тегтер, контактілер, компания — параллель (бұрын бірінен соң бірі)
    supabase.from('entity_tags').select('tags(name)').eq('entity', entity).eq('entity_id', rec.id)
      .then(({ data: et }: any) => setTagList((et ?? []).map((r: any) => r.tags?.name).filter(Boolean)));
    const companyQ = rec.company_id && entity !== 'company' ? supabase.from('companies').select('*').eq('id', rec.company_id).maybeSingle() : Promise.resolve({ data: null });
    if (entity === 'lead') {
      const [{ data: lc }, { data: company }] = await Promise.all([supabase.from('lead_contacts').select('is_main, contacts(*)').eq('lead_id', rec.id), companyQ]);
      setLinked({ contacts: (lc ?? []).sort((a: any, b: any) => Number(b.is_main) - Number(a.is_main)).map((r: any) => r.contacts).filter(Boolean), company, leads: [] });
    } else if (entity === 'contact') {
      const [{ data: lc }, { data: company }] = await Promise.all([supabase.from('lead_contacts').select('leads(*)').eq('contact_id', rec.id), companyQ]);
      setLinked({ contacts: [], company, leads: (lc ?? []).map((r: any) => r.leads).filter((l: Lead | null) => l && !l.deleted_at) });
    } else {
      const [{ data: cs }, { data: ls }] = await Promise.all([
        supabase.from('contacts').select('*').eq('company_id', rec.id).is('deleted_at', null),
        supabase.from('leads').select('*').eq('company_id', rec.id).is('deleted_at', null),
      ]);
      setLinked({ contacts: cs ?? [], company: null, leads: ls ?? [] });
    }
  }, [entity, rec.id, rec.company_id]);

  useEffect(() => {
    loadLinked();
  }, [loadLinked]);

  useEffect(() => {
    if (tab !== 'stats') return;
    const supabase = sb();
    (async () => {
      const col = entity === 'lead' ? 'lead_id' : 'contact_id';
      const [calls, notes, convs] = await Promise.all([
        entity === 'company' ? { count: 0 } : supabase.from('calls').select('id', { count: 'exact', head: true }).eq(col, rec.id),
        supabase.from('notes').select('id', { count: 'exact', head: true }).eq('entity', entity).eq('entity_id', rec.id),
        entity === 'company' ? { count: 0 } : supabase.from('conversations').select('id', { count: 'exact', head: true }).eq(col, rec.id),
      ]);
      setStats({ calls: calls.count ?? 0, notes: notes.count ?? 0, convs: convs.count ?? 0 });
    })();
  }, [tab, entity, rec.id]);

  async function patch(p: Record<string, unknown>) {
    setRec((r: any) => ({ ...r, ...p }));
    const { error } = await sb().from(TABLE[entity]).update(p).eq('id', rec.id);
    if (error) toast(humanError(error.message), true);
    else setFeedKey((k) => k + 1);
  }
  const setCustom = (key: string, v: unknown) => {
    const custom: Record<string, unknown> = { ...(rec.custom ?? {}), [key]: v };
    // «Вычислять значение по формуле»: {code} орнына мән қойып есептейміз
    for (const f of refs.fieldsOf(entity).filter((x) => x.formula)) {
      try {
        const expr = f.formula!.replace(/\{([^}]+)\}/g, (_, c) => String(Number(custom[c] ?? (c === 'price' ? rec.price : 0)) || 0));
        if (/^[\d\s+\-*/().]+$/.test(expr)) custom[f.code ?? String(f.id)] = Number(Function(`"use strict";return (${expr})`)());
      } catch {
        /* формула қате болса — өткізіп жібереміз */
      }
    }
    return change({ custom });
  };

  async function saveTags() {
    const names = tagDraft.split(',').map((s) => s.trim()).filter(Boolean);
    await setTags(entity, rec.id, names);
    setTagList(names);
    setTagEdit(false);
    setFeedKey((k) => k + 1);
  }

  async function remove() {
    if (!(await amoConfirm('Удалить запись? Её можно будет восстановить из «Удаленные».'))) return;
    await sb().from(TABLE[entity]).update({ deleted_at: new Date().toISOString() }).eq('id', rec.id);
    router.back();
  }
  async function restore() {
    await patch({ deleted_at: null });
  }

  function exportOne() {
    const fields = refs.fieldsOf(entity);
    downloadCsv(`${entity}_${rec.id}.csv`, [
      ['ID', 'Название', ...fields.map((f) => f.name)],
      [rec.id, rec.name, ...fields.map((f) => String(rec.custom?.[f.code ?? f.id] ?? ''))],
    ]);
  }

  const stage = entity === 'lead' ? refs.stage(rec.stage_id) : undefined;
  const pipeStages = entity === 'lead' ? refs.stagesOf(rec.pipeline_id).filter((s) => s.kind !== 'unsorted') : [];
  const progress = stage ? (pipeStages.findIndex((s) => s.id === stage.id) + 1) / Math.max(pipeStages.length, 1) : 0;
  const fields = refs.fieldsOf(entity).filter((f) => !f.is_stats);
  const statsFields = refs.fieldsOf(entity).filter((f) => f.is_stats);
  const groups = refs.fieldGroups.filter((g) => g.entity === entity);
  const tabs: [string, string][] = [
    ['main', 'Основное'],
    ...(entity !== 'lead' ? [['leads', 'Сделки'] as [string, string]] : []),
    ['stats', 'Статистика'],
    ...groups.map((g) => ['g' + g.id, g.name] as [string, string]),
    ['files', 'Файлы'],
  ];

  return (
    <div className="flex min-w-0 flex-col md:h-screen md:flex-row">
      <div className="flex w-full shrink-0 flex-col border-amo-border bg-white md:w-[400px] md:overflow-y-auto md:border-r">
        <div className="bg-side px-6 pb-4 pt-4 text-white">
          <div className="flex items-center gap-2">
            <button onClick={() => router.back()} className="text-white/60 hover:text-white">
              <IconBack />
            </button>
            {nameEdit ? (
              <input
                autoFocus
                defaultValue={rec.name}
                onBlur={(e) => { setNameEdit(false); if (e.target.value !== rec.name) change({ name: e.target.value }); }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                className="flex-1 bg-transparent text-xl font-bold outline-none"
              />
            ) : (
              <h1 onClick={() => setNameEdit(true)} className="flex-1 cursor-text truncate text-xl font-bold">
                {rec.name || '—'}
              </h1>
            )}
            <Dropdown trigger={<button className="text-white/70"><IconDots /></button>}>
              {(close) => (
                <>
                  {entity === 'contact' && <MenuItem onClick={() => { navigator.clipboard.writeText(rec.name); close(); }}>Скопировать имя</MenuItem>}
                  <MenuItem onClick={() => { close(); window.print(); }}>Печать</MenuItem>
                  <MenuItem onClick={() => { close(); setTagDraft(tags.join(', ')); setTagEdit(true); }}>Управление тегами</MenuItem>
                  {(entity === 'company' || refs.scope(entity, 'export') !== 'none') && <MenuItem onClick={() => { close(); exportOne(); }}>Экспорт</MenuItem>}
                  {(entity === 'company' || refs.scope(entity, 'delete') !== 'none') && (rec.deleted_at ? (
                    <MenuItem onClick={() => { close(); restore(); }}>Восстановить</MenuItem>
                  ) : (
                    <MenuItem danger onClick={() => { close(); remove(); }}>Удалить</MenuItem>
                  ))}
                </>
              )}
            </Dropdown>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-white/60">
            #{rec.id}
            {tags.map((t) => (
              <span key={t} className="rounded bg-white/10 px-1.5 text-xs text-white">{t}</span>
            ))}
            <button onClick={() => { setTagDraft(tags.join(', ')); setTagEdit(true); }} className="rounded border border-white/20 px-1.5 text-xs">
              #тегировать
            </button>
          </div>
          {rec.deleted_at && <div className="mt-2 rounded bg-red-500/30 px-2 py-1 text-xs">Удалено {dt(rec.deleted_at)}</div>}
          {entity === 'lead' && stage && (
            <div className="relative mt-4">
              <div className="text-xs text-white/50">{refs.pipeline(rec.pipeline_id)?.name}</div>
              <button onClick={() => setStageOpen((o) => !o)} className="flex w-full items-center justify-between text-left font-semibold">
                <span>
                  {stage.name} <span className="font-normal text-white/50">({daysSince(rec.stage_changed_at)} дней)</span>
                </span>
                ▾
              </button>
              <div className="mt-2 h-1 rounded bg-white/20">
                <div className="h-1 rounded" style={{ width: `${progress * 100}%`, background: stage.color }} />
              </div>
              {stage.hint && <div className="mt-2 whitespace-pre-wrap rounded bg-white/10 p-2 text-xs text-white/80">💡 {stage.hint}</div>}
              {stageOpen && (
                <div className="absolute left-0 right-0 top-12 z-30 max-h-[60vh] overflow-y-auto rounded bg-white text-sm text-amo-text shadow-xl">
                  {refs.pipelines.filter((p) => !p.is_archive).map((p) => (
                    <div key={p.id}>
                      <div className="bg-gray-100 px-3 py-1 text-xs text-amo-muted">{p.name}</div>
                      {refs.stagesOf(p.id).filter((s) => s.kind !== 'unsorted').map((s) => (
                        <button
                          key={s.id}
                          onClick={() => { setStageOpen(false); patch({ stage_id: s.id }).then(reload); }}
                          className="stage-chip block w-full px-3 py-1.5 text-left hover:brightness-95"
                          style={{ background: s.color }}
                        >
                          {s.id === rec.stage_id ? '✓ ' : ''}{s.name}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <QuickCall entity={entity} rec={rec} contacts={linked.contacts} />
          {entity === 'lead' && (
            <KaspiInvoiceBar leadId={rec.id} price={Number(rec.price) || 0} title={rec.name ?? ''}
              phones={linked.contacts.flatMap((c) => c.phones ?? []).filter(Boolean)} />
          )}
          <div className="mt-4">
            <Tabs dark tabs={tabs} value={tab} onChange={setTab} />
          </div>
        </div>

        <div className="flex-1 px-6 py-4">
          {tab === 'main' && (
            <div
              className="space-y-2.5 text-sm"
              onFocusCapture={(e) => {
                const t = e.target as HTMLElement;
                if (t.matches('input:not([type=checkbox]):not([type=file]), textarea')) setEditingField(true);
              }}
            >
              <Row label="Отв-ный">
                <select value={rec.responsible_id ?? ''} onChange={(e) => change({ responsible_id: e.target.value || null })} className="w-full bg-transparent outline-none">
                  <option value="">—</option>
                  <UserOptions users={refs.profiles} />
                </select>
              </Row>
              {entity === 'lead' && (
                <Row label="Бюджет">
                  <FieldValue field={{ id: -1, type: 'price', name: 'Бюджет' } as any} value={rec.price} onSave={(v) => change({ price: Number(v) || 0 })} />
                </Row>
              )}
              {entity !== 'lead' && (
                <>
                  <Row label="Телефон">
                    <ArrayEditor values={rec.phones ?? []} onSave={(v) => change({ phones: v.map(normalizePhone) })} render={(p) => <span className="inline-flex items-center gap-1"><a href={`tel:+${p}`} onClick={(e) => e.preventDefault()} className="link">{phoneFmt(p)}</a><CallButton phone={p} contactId={entity === 'contact' ? rec.id : null} name={entity === 'contact' ? rec.name : null} /></span>} />
                  </Row>
                  <Row label="Email">
                    <ArrayEditor values={rec.emails ?? []} onSave={(v) => change({ emails: v })} render={(p) => <a href={`mailto:${p}`} className="link">{p}</a>} />
                  </Row>
                </>
              )}
              {entity === 'contact' && (
                <Row label="Должность">
                  <FieldValue field={{ id: -2, type: 'text', name: 'Должность' } as any} value={rec.position} onSave={(v) => change({ position: v })} />
                </Row>
              )}
              {entity === 'company' && (
                <>
                  <Row label="Web">
                    <FieldValue field={{ id: -3, type: 'url', name: 'Web' } as any} value={rec.web} onSave={(v) => change({ web: v })} />
                  </Row>
                  <Row label="Адрес">
                    <FieldValue field={{ id: -4, type: 'textarea', name: 'Адрес' } as any} value={rec.address} onSave={(v) => change({ address: v })} />
                  </Row>
                </>
              )}
              {(() => {
                const main = fields.filter((f) => !f.group_id);
                return main.map((f, i) =>
                  fieldsMode && fieldEdit === f.id ? (
                    <FieldEditor key={f.id} compact entity={entity} initial={f} groups={refs.fieldGroups.filter((g) => g.entity === entity)} sortBase={f.sort} onSaved={fieldsChanged} onCancel={() => setFieldEdit(null)} onDeleted={fieldsChanged} />
                  ) : (
                    <Row
                      key={f.id}
                      label={f.name}
                      muted={f.is_api_only}
                      tools={fieldsMode ? {
                        up: i > 0 ? () => moveField(f, -1) : undefined,
                        down: i < main.length - 1 ? () => moveField(f, 1) : undefined,
                        edit: () => setFieldEdit(f.id),
                        del: () => deleteField(f),
                      } : undefined}
                    >
                      <FieldValue field={f} value={rec.custom?.[f.code ?? f.id]} onSave={(v) => setCustom(f.code ?? String(f.id), v)} />
                    </Row>
                  ),
                );
              })()}
              {refs.me.role === 'admin' && (
                fieldsMode && fieldEdit === 'new' ? (
                  <FieldEditor compact entity={entity} initial={{ type: 'text', options: [] }} groups={refs.fieldGroups.filter((g) => g.entity === entity)} sortBase={refs.fieldsOf(entity).length} onSaved={fieldsChanged} onCancel={() => setFieldEdit(null)} />
                ) : fieldsMode ? (
                  <div className="flex items-center gap-3 rounded-md border border-dashed border-amo-blue/40 bg-amo-blue/[0.04] px-3 py-2 text-xs">
                    <button onClick={() => setFieldEdit('new')} className="font-semibold text-amo-link hover:underline">+ Добавить поле</button>
                    <span className="flex-1 text-amo-muted">↑↓ — порядок · ✎ — изменить · 🗑 — удалить</span>
                    <button onClick={() => { setFieldsMode(false); setFieldEdit(null); }} className="rounded bg-amo-blue px-3 py-1 font-semibold text-white">Готово</button>
                  </div>
                ) : (
                  <div className="pt-1 text-xs">
                    <button onClick={() => setFieldsMode(true)} className="text-amo-muted hover:text-amo-link">⚙ Настроить поля</button>
                  </div>
                )
              )}
              {entity === 'lead' && (
                <>
                  {stage?.kind === 'lost' && (
                    <Row label="Причина отказа">
                      <select value={rec.loss_reason_id ?? ''} onChange={(e) => change({ loss_reason_id: e.target.value ? Number(e.target.value) : null })} className="w-full bg-transparent outline-none">
                        <option value="">—</option>
                        {refs.lossReasons.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </Row>
                  )}
                </>
              )}
              <LinkedBlock entity={entity} rec={rec} linked={linked} reload={() => { loadLinked(); reload(); setFeedKey((k) => k + 1); }} />
            </div>
          )}
          {tab.startsWith('g') && (
            <div className="space-y-2.5 text-sm">
              {(() => {
                const grp = fields.filter((f) => 'g' + f.group_id === tab);
                return grp.map((f, i) =>
                  fieldsMode && fieldEdit === f.id ? (
                    <FieldEditor key={f.id} compact entity={entity} initial={f} groups={refs.fieldGroups.filter((g) => g.entity === entity)} sortBase={f.sort} onSaved={fieldsChanged} onCancel={() => setFieldEdit(null)} onDeleted={fieldsChanged} />
                  ) : (
                    <Row
                      key={f.id}
                      label={f.name}
                      tools={fieldsMode ? {
                        up: i > 0 ? () => moveField(f, -1) : undefined,
                        down: i < grp.length - 1 ? () => moveField(f, 1) : undefined,
                        edit: () => setFieldEdit(f.id),
                        del: () => deleteField(f),
                      } : undefined}
                    >
                      <FieldValue field={f} value={rec.custom?.[f.code ?? f.id]} onSave={(v) => setCustom(f.code ?? String(f.id), v)} />
                    </Row>
                  ),
                );
              })()}
              {refs.me.role === 'admin' && (
                <div className="pt-1 text-xs">
                  {fieldsMode ? (
                    <button onClick={() => { setFieldsMode(false); setFieldEdit(null); }} className="rounded bg-amo-blue px-3 py-1 font-semibold text-white">Готово</button>
                  ) : (
                    <button onClick={() => setFieldsMode(true)} className="text-amo-muted hover:text-amo-link">⚙ Настроить поля</button>
                  )}
                </div>
              )}
            </div>
          )}
          {tab === 'leads' && (
            <div className="space-y-2">
              {linked.leads.map((l) => {
                const s = refs.stage(l.stage_id);
                return (
                  <Link key={l.id} href={`/leads/${l.id}`} className="block rounded border p-3 hover:bg-gray-50">
                    <div className="flex justify-between">
                      <b className="text-amo-link">{l.name}</b>
                      <span>{money(l.price, refs.account.currency)}</span>
                    </div>
                    <div className="mt-1 text-xs">
                      {refs.pipeline(l.pipeline_id)?.name} · <span className="stage-chip rounded px-1" style={{ background: s?.color }}>{s?.name}</span>
                    </div>
                  </Link>
                );
              })}
              {linked.leads.length === 0 && <div className="text-sm text-amo-muted">Нет сделок</div>}
            </div>
          )}
          {tab === 'stats' && (
            <div className="space-y-3 text-sm">
              {entity === 'lead' && (
                <>
                  <div>
                    <div className="text-xs text-amo-muted">Источник:</div>
                    {refs.sources.find((s) => s.id === rec.source_id)?.name ?? '—'} / {dt(rec.created_at)}
                  </div>
                  <div className="text-5xl font-light text-amo-blue">{daysSince(rec.created_at)}</div>
                  <div className="text-amo-link">Дней в работе</div>
                </>
              )}
              <StatRow label="Звонки" value={stats.calls} />
              <StatRow label="Примечаний" value={stats.notes} />
              <StatRow label="Чатов с клиентами" value={stats.convs} />
              <div className="pt-3 text-xs font-bold uppercase text-amo-muted">Метки систем статистики</div>
              {statsFields.map((f) => (
                <Row key={f.id} label={f.name} muted>
                  {String(rec.utm?.[f.code ?? ''] ?? '...')}
                </Row>
              ))}
            </div>
          )}
          {tab === 'files' && <FilesTab entity={entity} entityId={rec.id} />}
        </div>
        {(dirty || editingField) && (
          <div className="sticky bottom-0 z-10 flex items-center gap-2 border-t-2 border-amo-link bg-amo-panel px-6 py-3 shadow-[0_-6px_14px_rgba(0,0,0,0.12)]">
            <Button variant="primary" onMouseDown={(e) => e.preventDefault()} onClick={() => { (document.activeElement as HTMLElement | null)?.blur?.(); setTimeout(saveDraft, 0); }}>Сохранить</Button>
            <Button variant="ghost" onMouseDown={(e) => e.preventDefault()} onClick={cancelDraft}>Отмена</Button>
            <span className="ml-auto text-xs text-amo-muted">{dirty ? 'Изменения не сохранены' : 'Редактирование'}</span>
          </div>
        )}
      </div>

      <div className="h-[85vh] min-w-0 flex-1 md:h-auto">
        <Feed key={feedKey} entity={entity} entityId={rec.id} onChanged={reload} closed={entity === 'lead' && ['won', 'lost'].includes(refs.stage(rec.stage_id)?.kind ?? '')} />
      </div>

      <Modal open={tagEdit} onClose={() => setTagEdit(false)} title="Теги">
        <Input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} placeholder="Теги через запятую" autoFocus />
        <div className="mt-2 flex flex-wrap gap-1">
          {refs.tags.filter((t) => t.entity === entity).slice(0, 40).map((t) => (
            <button key={t.id} className="rounded border px-1.5 text-xs" onClick={() => setTagDraft((d) => (d ? d + ', ' : '') + t.name)}>
              {t.name}
            </button>
          ))}
        </div>
        <div className="mt-4 flex gap-2">
          <Button variant="primary" onClick={saveTags}>Сохранить</Button>
          <Button variant="ghost" onClick={() => setTagEdit(false)}>Отменить</Button>
        </div>
      </Modal>
      {toastNode}
    </div>
  );
}

/** Өріс жолы. Басқару батырмалары (↑↓ ✎ 🗑) тек «Настроить поля» режимінде көрінеді — hover-де емес */
function Row({
  label,
  children,
  muted,
  tools,
}: {
  label: string;
  children: React.ReactNode;
  muted?: boolean;
  tools?: { up?: () => void; down?: () => void; edit: () => void; del: () => void };
}) {
  const btn = 'flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-amo-bg disabled:opacity-25';
  return (
    <div className={tools ? 'grid min-h-[30px] grid-cols-[auto_1fr] items-center gap-2 rounded-md border border-dashed border-amo-border px-1.5 py-0.5' : 'grid min-h-[26px] grid-cols-[42%_1fr] items-center gap-2'}>
      {tools ? (
        <>
          <div className="flex items-center">
            <button className={btn} disabled={!tools.up} onClick={tools.up} title="Выше">↑</button>
            <button className={btn} disabled={!tools.down} onClick={tools.down} title="Ниже">↓</button>
          </div>
          <div className="flex min-w-0 items-center gap-1">
            <span className={(muted ? 'text-amo-muted/60' : 'text-amo-text') + ' min-w-0 flex-1 truncate'} title={label}>{label}</span>
            <button className={btn + ' text-amo-blue'} onClick={tools.edit} title="Изменить поле">✎</button>
            <button className={btn + ' text-[13px] text-red-500'} onClick={tools.del} title="Удалить поле">🗑</button>
          </div>
        </>
      ) : (
        <>
          <div className={(muted ? 'text-amo-muted/60' : 'text-amo-muted') + ' min-w-0 line-clamp-2 break-words py-0.5 leading-tight'} title={label}>{label}</div>
          <div className="min-w-0">{children}</div>
        </>
      )}
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex justify-between border-b border-dashed py-1">
      <span>{label}</span>
      <span>{value ?? 0}</span>
    </div>
  );
}

function ArrayEditor({ values, onSave, render }: { values: string[]; onSave: (v: string[]) => void; render: (v: string) => React.ReactNode }) {
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(values.join(', '));
  if (edit)
    return (
      <input
        autoFocus
        className="w-full rounded border border-amo-blue px-1.5 py-0.5"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { setEdit(false); onSave(draft.split(',').map((s) => s.trim()).filter(Boolean)); }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    );
  return (
    <div onClick={() => { setDraft(values.join(', ')); setEdit(true); }} className="cursor-text space-y-0.5">
      {values.length ? values.map((v) => <div key={v} onClick={(e) => e.stopPropagation()}>{render(v)}</div>) : <span className="text-amo-muted">...</span>}
      {values.length > 0 && <button className="text-xs text-amo-muted">изменить</button>}
    </div>
  );
}

function LinkedBlock({ entity, rec, linked, reload }: { entity: Entity; rec: any; linked: { contacts: Contact[]; company: Company | null; leads: Lead[] }; reload: () => void }) {
  // Контакт фотосы — мессенджерден келген беседадан
  const [avatars, setAvatars] = useState<Record<number, string>>({});
  const contactIds = linked.contacts.map((c) => c.id).join(',');
  useEffect(() => {
    if (!contactIds) return;
    sb()
      .from('conversations')
      .select('contact_id, avatar_url')
      .in('contact_id', contactIds.split(',').map(Number))
      .not('avatar_url', 'is', null)
      .then(({ data }: any) => setAvatars(Object.fromEntries((data ?? []).map((r: any) => [r.contact_id, r.avatar_url]))));
  }, [contactIds]);
  const refs = useRefs();
  const [adding, setAdding] = useState<'contact' | 'company' | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ id: number; name: string; phones?: string[] }[]>([]);
  const [phone, setPhone] = useState('');

  useEffect(() => {
    if (!adding || q.length < 2) return setFound([]);
    const t = setTimeout(async () => {
      const table = adding === 'contact' ? 'contacts' : 'companies';
      const digits = q.replace(/\D/g, '');
      let qq = sb().from(table).select('id,name,phones').is('deleted_at', null).limit(10);
      qq = digits.length >= 5 ? qq.contains('phones', [normalizePhone(digits)]) : qq.ilike('name', `%${q}%`);
      const { data } = await qq;
      setFound(data ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [q, adding]);

  async function link(id: number) {
    const supabase = sb();
    if (adding === 'contact') {
      if (entity === 'lead') await supabase.from('lead_contacts').upsert({ lead_id: rec.id, contact_id: id, is_main: linked.contacts.length === 0 });
      if (entity === 'company') await supabase.from('contacts').update({ company_id: rec.id }).eq('id', id);
    } else {
      await supabase.from(entity === 'lead' ? 'leads' : 'contacts').update({ company_id: id }).eq('id', rec.id);
    }
    setAdding(null);
    setQ('');
    reload();
  }
  async function createNew() {
    const supabase = sb();
    if (adding === 'contact') {
      const { data } = await supabase
        .from('contacts')
        .insert({ name: q, phones: phone ? [normalizePhone(phone)] : [], responsible_id: rec.responsible_id ?? refs.me.id, company_id: entity === 'company' ? rec.id : rec.company_id })
        .select('id')
        .single();
      if (data) await link(data.id);
    } else {
      const { data } = await supabase.from('companies').insert({ name: q, responsible_id: rec.responsible_id ?? refs.me.id }).select('id').single();
      if (data) await link(data.id);
    }
  }
  /** Компания картасында ғана: контактіні компаниядан ажырату (контакт өшпейді) */
  async function unlinkContact(id: number) {
    const { amoConfirm } = await import('@/lib/confirm');
    if (!(await amoConfirm('Открепить контакт от этой компании? Сам контакт останется в CRM.', 'Открепить'))) return;
    await ok(sb().from('contacts').update({ company_id: null }).eq('id', id));
    reload();
  }

  return (
    <div className="-mx-6 mt-4 border-t border-amo-border px-6 pt-4">
      {(entity === 'lead' || entity === 'company') &&
        linked.contacts.map((c) => (
          <ContactInline
            key={c.id}
            c={c}
            avatar={avatars[c.id]}
            reload={reload}
            leadId={entity === 'lead' ? rec.id : null}
            // Сделкада контакт бекітулі: «Открепить» жоқ, тек өңдеу. Компанияда — қалады.
            onUnlink={entity === 'company' ? () => unlinkContact(c.id) : undefined}
          />
        ))}

      {adding ? (
        <div className="space-y-2 rounded border border-amo-blue p-3">
          <Input autoFocus placeholder={adding === 'contact' ? 'Имя или телефон' : 'Название компании'} value={q} onChange={(e) => setQ(e.target.value)} />
          {adding === 'contact' && <Input placeholder="Телефон (для нового)" value={phone} onChange={(e) => setPhone(e.target.value)} />}
          {found.map((f) => (
            <button key={f.id} onClick={() => link(f.id)} className="block w-full rounded px-2 py-1 text-left text-sm hover:bg-gray-100">
              {f.name} {f.phones?.[0] && <span className="text-amo-muted">{phoneFmt(f.phones[0])}</span>}
            </button>
          ))}
          <div className="flex gap-2">
            <Button variant="primary" disabled={!q} onClick={createNew}>Создать новый</Button>
            <Button variant="ghost" onClick={() => setAdding(null)}>Отменить</Button>
          </div>
        </div>
      ) : (
        <div className="flex gap-4 text-sm">
          {entity !== 'contact' && (
            <button onClick={() => setAdding('contact')} className="text-amo-muted hover:text-amo-text">⊕ Добавить контакт</button>
          )}
        </div>
      )}
    </div>
  );
}

/** Сделка ішіндегі контакт: аты мен телефондарын орнында өңдеу, «+ Добавить номер» */
function ContactInline({ c, avatar, reload, onUnlink, leadId }: { c: Contact; avatar?: string; reload: () => void; onUnlink?: () => void; leadId?: number | null }) {
  const [nameEdit, setNameEdit] = useState(false);
  const [name, setName] = useState(c.name);
  /** өңделіп жатқан телефонның индексі; 'new' — жаңа нөмір */
  const [phEdit, setPhEdit] = useState<number | 'new' | null>(null);
  const [ph, setPh] = useState('');
  const [mailEdit, setMailEdit] = useState<number | 'new' | null>(null);
  const [mail, setMail] = useState('');
  const phones = c.phones ?? [];
  const emails = c.emails ?? [];

  async function save(patch: Partial<Contact>) {
    await ok(sb().from('contacts').update(patch).eq('id', c.id));
    reload();
  }
  async function saveName() {
    setNameEdit(false);
    const v = name.trim();
    if (!v || v === c.name) return setName(c.name);
    await save({ name: v });
  }
  async function savePhone() {
    const i = phEdit;
    setPhEdit(null);
    const digits = ph.replace(/\D/g, '');
    const next = [...phones];
    if (i === 'new') {
      if (!digits) return;
      next.push(normalizePhone(ph));
    } else if (i !== null) {
      if (!digits) {
        const { amoConfirm } = await import('@/lib/confirm');
        if (!(await amoConfirm(`Удалить номер ${phoneFmt(phones[i])} у контакта?`, 'Удалить'))) return;
        next.splice(i, 1);
      } else next[i] = normalizePhone(ph);
    }
    const uniq = [...new Set(next)];
    if (JSON.stringify(uniq) === JSON.stringify(phones)) return;
    await save({ phones: uniq });
  }
  async function saveMail() {
    const i = mailEdit;
    setMailEdit(null);
    const v = mail.trim();
    const next = [...emails];
    if (i === 'new') { if (!v) return; next.push(v); }
    else if (i !== null) { if (!v) next.splice(i, 1); else next[i] = v; }
    const uniq = [...new Set(next)];
    if (JSON.stringify(uniq) === JSON.stringify(emails)) return;
    await save({ emails: uniq });
  }
  const inp = 'w-full rounded border border-amo-blue bg-transparent px-1.5 py-0.5 text-sm outline-none';
  const keys = (commit: () => void, cancel: () => void) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') commit();
    if (e.key === 'Escape') cancel();
  };

  return (
    <div className="mb-4">
      <div className="flex items-center gap-3">
        <Avatar name={c.name} size={40} url={avatar} />
        <div className="min-w-0 flex-1">
          {nameEdit ? (
            <input autoFocus className={inp + ' font-semibold'} value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={keys(saveName, () => { setName(c.name); setNameEdit(false); })} />
          ) : (
            <div className="flex min-w-0 items-center gap-1.5">
              <Link href={`/contacts/${c.id}`} className="truncate font-semibold hover:underline">{c.name}</Link>
              <button onClick={() => setNameEdit(true)} title="Изменить имя" className="shrink-0 text-xs text-amo-muted hover:text-amo-link">✎</button>
            </div>
          )}
          {c.messenger_ids && Object.entries(c.messenger_ids).map(([k, v]) => (
            <span key={k} className="mr-1 rounded border border-green-400 px-1 text-[11px] text-green-700">[{k}] {v}</span>
          ))}
        </div>
        {onUnlink && (
          <Dropdown trigger={<button className="text-amo-muted"><IconDots size={18} /></button>}>
            {(close) => <MenuItem onClick={() => { close(); onUnlink(); }}>Открепить</MenuItem>}
          </Dropdown>
        )}
      </div>
      <div className="ml-[52px] mt-1.5 space-y-1 text-sm">
        {phones.map((p, i) => (
          <div key={p} className="grid grid-cols-[70px_1fr] items-center gap-2">
            <span className="text-amo-muted">{i === 0 ? 'Телефон' : 'Доп. тел.'}</span>
            {phEdit === i ? (
              <input autoFocus className={inp} value={ph} onChange={(e) => setPh(e.target.value)} onBlur={savePhone} onKeyDown={keys(savePhone, () => setPhEdit(null))} placeholder="Пусто — удалить номер" />
            ) : (
              <span className="flex min-w-0 items-center gap-1.5">
                <button type="button" onClick={() => callPhone({ phone: p, contactId: c.id, name: c.name, leadId })} title="Позвонить" className="link truncate text-left">{phoneFmt(p)}</button>
                <CallButton phone={p} contactId={c.id} name={c.name} leadId={leadId} />
                <button onClick={() => { setPh(phoneFmt(p)); setPhEdit(i); }} title="Изменить номер" className="shrink-0 text-xs text-amo-muted hover:text-amo-link">✎</button>
              </span>
            )}
          </div>
        ))}
        {emails.map((m, i) => (
          <div key={m} className="grid grid-cols-[70px_1fr] items-center gap-2">
            <span className="text-amo-muted">Email</span>
            {mailEdit === i ? (
              <input autoFocus className={inp} value={mail} onChange={(e) => setMail(e.target.value)} onBlur={saveMail} onKeyDown={keys(saveMail, () => setMailEdit(null))} placeholder="Пусто — удалить" />
            ) : (
              <span className="flex min-w-0 items-center gap-1.5">
                <a href={`mailto:${m}`} className="link truncate">{m}</a>
                <button onClick={() => { setMail(m); setMailEdit(i); }} title="Изменить email" className="shrink-0 text-xs text-amo-muted hover:text-amo-link">✎</button>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Карточканың жоғарғы жағындағы жылдам қоңырау: негізгі контакт, оның нөмірлері және «Позвонить» (amoCall сияқты) */
function QuickCall({ entity, rec, contacts }: { entity: Entity; rec: any; contacts: Contact[] }) {
  const c = entity === 'contact' ? (rec as Contact) : entity === 'lead' ? contacts.find((x) => (x.phones ?? []).length) ?? contacts[0] : null;
  const phones: string[] = (c?.phones ?? []).filter(Boolean);
  const [sel, setSel] = useState(0);
  if (!c || !phones.length) return null;
  const leadId = entity === 'lead' ? rec.id : null;
  const p = phones[Math.min(sel, phones.length - 1)];
  const call = (ph: string) => callPhone({ phone: ph, contactId: c.id, name: c.name, leadId });
  const ini = (c.name || '#').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '#';
  return (
    <div className="mt-4 flex items-center gap-3 rounded-xl bg-white/10 p-2.5 ring-1 ring-white/10">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-amo-blue text-sm font-bold text-white">{ini}</span>
      <div className="min-w-0 flex-1">
        {entity === 'lead' ? (
          <Link href={`/contacts/${c.id}`} className="block truncate text-sm font-semibold text-white hover:underline">{c.name || 'Контакт'}</Link>
        ) : (
          <div className="truncate text-sm font-semibold text-white">{c.name || 'Контакт'}</div>
        )}
        <div className="flex flex-wrap items-center gap-x-2 text-xs">
          {phones.slice(0, 3).map((ph, i) => (
            <button key={ph} type="button" onClick={() => (i === sel ? call(ph) : setSel(i))} title={i === sel ? 'Позвонить' : 'Выбрать номер'} className={i === sel ? 'font-medium tabular-nums text-white' : 'tabular-nums text-white/55 hover:text-white'}>
              {phoneFmt(ph)}
            </button>
          ))}
          {phones.length > 3 && <span className="text-white/40">+{phones.length - 3}</span>}
        </div>
      </div>
      <button
        type="button"
        onClick={() => call(p)}
        title={`Позвонить ${phoneFmt(p)}`}
        className="flex h-10 shrink-0 items-center gap-2 rounded-full bg-emerald-500 px-4 text-sm font-semibold text-white shadow-lg shadow-emerald-500/25 transition hover:bg-emerald-600 active:scale-95"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
        Позвонить
      </button>
    </div>
  );
}
