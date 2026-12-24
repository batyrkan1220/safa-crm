'use client';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { normalizePhone } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { FieldValue } from '../card/FieldValue';
import { Button, Tabs } from '../ui';
import { IconBack } from '../icons';

interface ContactDraft { name: string; phone: string; email: string; position: string }

/** amoCRM-дегідей «Новая сделка» карточкасы: сол жақта өрістер, контакт, компания; төменде Сохранить/Отмена */
export function NewLeadCard({ pipelineId, initPhone, initName }: { pipelineId: number; initPhone?: string; initName?: string }) {
  const refs = useRefs();
  const router = useRouter();
  const stages = refs.stagesOf(pipelineId).filter((s) => s.kind === 'open');
  const [name, setName] = useState(initName ?? (initPhone ? `Звонок ${initPhone}` : ''));
  const [stageId, setStageId] = useState<number>(stages[0]?.id ?? 0);
  const [pipe, setPipe] = useState(pipelineId);
  const [resp, setResp] = useState(refs.me.id);
  const [price, setPrice] = useState<number | null>(null);
  const [custom, setCustom] = useState<Record<string, unknown>>({});
  const [tags, setTags] = useState('');
  const [contacts, setContacts] = useState<ContactDraft[]>([{ name: '', phone: initPhone ?? '', email: '', position: '' }]);
  const [company, setCompany] = useState({ name: '', phone: '', email: '', web: '', address: '' });
  const [tab, setTab] = useState('main');
  const [stageOpen, setStageOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fields = refs.fieldsOf('lead').filter((f) => !f.is_stats);
  const stage = refs.stage(stageId);

  async function save() {
    setBusy(true);
    setErr('');
    const supabase = sb();
    try {
      let company_id: number | null = null;
      if (company.name) {
        const { data, error } = await supabase
          .from('companies')
          .insert({ name: company.name, phones: company.phone ? [normalizePhone(company.phone)] : [], emails: company.email ? [company.email] : [], web: company.web || null, address: company.address || null, responsible_id: resp })
          .select('id')
          .single();
        if (error) throw error;
        company_id = data.id;
      }
      const { data: lead, error } = await supabase
        .from('leads')
        .insert({ name, price: price ?? 0, stage_id: stageId, pipeline_id: pipe, responsible_id: resp, company_id, custom })
        .select('id')
        .single();
      if (error) throw error;
      let first = true;
      for (const c of contacts.filter((x) => x.name || x.phone || x.email)) {
        const phone = c.phone ? normalizePhone(c.phone) : '';
        let cid: number | null = null;
        if (phone) cid = (await supabase.from('contacts').select('id').contains('phones', [phone]).is('deleted_at', null).limit(1).maybeSingle()).data?.id ?? null;
        if (!cid) {
          const { data, error: e2 } = await supabase
            .from('contacts')
            .insert({ name: c.name || `Контакт ${phone}`, phones: phone ? [phone] : [], emails: c.email ? [c.email] : [], position: c.position || null, company_id, responsible_id: resp })
            .select('id')
            .single();
          if (e2) throw e2;
          cid = data.id;
        }
        await ok(supabase.from('lead_contacts').insert({ lead_id: lead.id, contact_id: cid, is_main: first }));
        first = false;
      }
      if (tags.trim()) {
        const { setTags: st } = await import('@/lib/crud');
        await st('lead', lead.id, tags.split(','));
      }
      router.replace(`/leads/${lead.id}`);
      router.refresh();
    } catch (e: any) {
      setErr(e.message);
      setBusy(false);
    }
  }

  const row = (label: string, node: React.ReactNode) => (
    <div className="grid grid-cols-[110px_1fr] items-center gap-2 py-1 text-sm">
      <span className="truncate text-amo-muted">{label}</span>
      <div className="min-w-0">{node}</div>
    </div>
  );
  const inp = (v: string, on: (s: string) => void, ph = '...') => (
    <input value={v} onChange={(e) => on(e.target.value)} placeholder={ph} className="w-full border-b border-transparent bg-transparent outline-none placeholder:text-amo-muted hover:border-amo-border focus:border-amo-blue" />
  );

  return (
    <div className="flex min-w-0 flex-col md:h-screen md:flex-row">
      <div className="flex w-full shrink-0 flex-col border-amo-border bg-white md:w-[400px] md:border-r">
        <div className="bg-side px-6 pb-4 pt-4 text-white">
          <div className="flex items-center gap-2">
            <button onClick={() => router.back()} className="text-white/60 hover:text-white"><IconBack /></button>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Сделка #XXXXXX" className="flex-1 bg-transparent text-xl font-bold outline-none placeholder:text-white/40" />
          </div>
          <input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="#тегировать (через запятую)" className="mt-2 w-full rounded border border-white/20 bg-transparent px-2 py-0.5 text-xs outline-none placeholder:text-white/50" />
          <div className="relative mt-4">
            <div className="text-xs text-white/50">{refs.pipeline(pipe)?.name}</div>
            <button onClick={() => setStageOpen((o) => !o)} className="flex w-full items-center justify-between text-left font-semibold">
              {stage?.name} <span>▾</span>
            </button>
            <div className="mt-2 h-1 rounded bg-white/20">
              <div className="h-1 rounded" style={{ width: `${((stages.findIndex((s) => s.id === stageId) + 1) / Math.max(stages.length, 1)) * 100}%`, background: stage?.color }} />
            </div>
            {stageOpen && (
              <div className="absolute left-0 right-0 top-12 z-30 max-h-[60vh] overflow-y-auto rounded bg-white text-sm text-amo-text shadow-xl">
                {refs.pipelines.filter((p) => !p.is_archive).map((p) => (
                  <div key={p.id}>
                    <div className="bg-gray-100 px-3 py-1 text-xs text-amo-muted">{p.name}</div>
                    {refs.stagesOf(p.id).filter((s) => s.kind === 'open').map((s) => (
                      <button key={s.id} onClick={() => { setPipe(p.id); setStageId(s.id); setStageOpen(false); }} className="stage-chip block w-full px-3 py-1.5 text-left hover:brightness-95" style={{ background: s.color }}>
                        {s.id === stageId ? '✓ ' : ''}{s.name}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="mt-4"><Tabs dark tabs={[['main', 'Основное']]} value={tab} onChange={setTab} /></div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-4">
          {row('Отв-ный', (
            <select value={resp} onChange={(e) => setResp(e.target.value)} className="w-full bg-transparent outline-none">
              {refs.profiles.filter((p) => p.is_active).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
            </select>
          ))}
          {row('Бюджет', <FieldValue field={{ id: -1, type: 'price', name: 'Бюджет' } as any} value={price} onSave={(v) => setPrice(v === null ? null : Number(v))} />)}
          {fields.map((f) => <div key={f.id}>{row(f.name, <FieldValue field={f} value={custom[f.code ?? f.id]} onSave={(v) => setCustom({ ...custom, [f.code ?? String(f.id)]: v })} />)}</div>)}

          {contacts.map((c, i) => (
            <div key={i} className="-mx-6 mt-4 border-t border-amo-border px-6 pt-4">
              <div className="mb-1 flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-200 text-amo-muted">👤</span>
                <input value={c.name} onChange={(e) => setContacts(contacts.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="Имя Фамилия" className="flex-1 font-semibold outline-none" />
                {contacts.length > 1 && <button onClick={() => setContacts(contacts.filter((_, j) => j !== i))} className="text-amo-muted">×</button>}
              </div>
              {row('Раб. тел.', inp(c.phone, (v) => setContacts(contacts.map((x, j) => (j === i ? { ...x, phone: v } : x)))))}
              {row('Email раб.', inp(c.email, (v) => setContacts(contacts.map((x, j) => (j === i ? { ...x, email: v } : x)))))}
              {row('Должность', inp(c.position, (v) => setContacts(contacts.map((x, j) => (j === i ? { ...x, position: v } : x)))))}
            </div>
          ))}
          <button onClick={() => setContacts([...contacts, { name: '', phone: '', email: '', position: '' }])} className="mt-2 text-sm text-amo-muted hover:text-amo-text">⊕ Добавить контакт</button>

          <div className="-mx-6 mt-4 border-t border-amo-border px-6 pt-4">
            <div className="mb-1 flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-gray-200 text-amo-muted">🏢</span>
              <input value={company.name} onChange={(e) => setCompany({ ...company, name: e.target.value })} placeholder="Название компании" className="flex-1 font-semibold outline-none" />
            </div>
            {company.name && (
              <>
                {row('Раб. тел.', inp(company.phone, (v) => setCompany({ ...company, phone: v })))}
                {row('Email', inp(company.email, (v) => setCompany({ ...company, email: v })))}
                {row('Web', inp(company.web, (v) => setCompany({ ...company, web: v })))}
                {row('Адрес', inp(company.address, (v) => setCompany({ ...company, address: v })))}
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 border-t border-amo-border px-6 py-3">
          <Button variant="primary" disabled={busy || !stageId} onClick={save}>Сохранить</Button>
          <Button variant="ghost" onClick={() => router.back()}>Отмена</Button>
          {err && <span className="text-xs text-red-600">{err}</span>}
        </div>
      </div>
      <div className="flex flex-1 items-center justify-center bg-amo-bg text-sm text-amo-muted">
        После сохранения здесь появится лента: примечания, чаты и история изменений.
      </div>
    </div>
  );
}
