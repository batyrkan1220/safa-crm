'use client';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { amoConfirm } from '@/lib/confirm';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { dt, phoneFmt } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { Button, TopBar, Empty } from '../ui';

/** Дубльдерді табу және біріктіру (контакт — телефон/email бойынша, сделка — бір контактідегі бірнеше ашық сделка) */
export function Duplicates({ entity }: { entity: 'lead' | 'contact' }) {
  const refs = useRefs();
  const [groups, setGroups] = useState<any[][]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    const supabase = sb();
    // Топтау базада: барлық жазба қаралады, браузерге тек дубльдер келеді
    const r = await supabase.rpc(entity === 'contact' ? 'duplicate_contacts' : 'duplicate_leads');
    if (!r.error) {
      const seen = new Set<number>();
      const g: any[][] = [];
      for (const list of (r.data ?? []) as any[][]) {
        // Контакт бірнеше кілтпен (телефон + email) сәйкессе — бір-ақ топта көрінеді
        const uniq = entity === 'contact' ? list.filter((c) => !seen.has(c.id)) : list;
        if (uniq.length < 2) continue;
        uniq.forEach((c) => seen.add(c.id));
        g.push(uniq);
      }
      setGroups(g.slice(0, 200));
      setLoading(false);
      return;
    }
    if (entity === 'contact') {
      const { data } = await supabase.from('contacts').select('id,name,phones,emails,created_at,responsible_id').is('deleted_at', null).order('created_at').limit(20000);
      const byKey = new Map<string, any[]>();
      for (const c of data ?? []) {
        for (const k of [...(c.phones ?? []), ...(c.emails ?? [])]) {
          if (!byKey.has(k)) byKey.set(k, []);
          byKey.get(k)!.push(c);
        }
      }
      const seen = new Set<number>();
      const g: any[][] = [];
      for (const list of byKey.values()) {
        const uniq = list.filter((c) => !seen.has(c.id));
        if (uniq.length > 1) {
          uniq.forEach((c) => seen.add(c.id));
          g.push(uniq);
        }
      }
      setGroups(g.slice(0, 200));
    } else {
      const open = refs.stages.filter((s) => s.kind === 'open' || s.kind === 'unsorted').map((s) => s.id);
      const { data } = await supabase.from('lead_contacts').select('contact_id, leads(id,name,price,stage_id,created_at,deleted_at,responsible_id)').limit(30000);
      const byC = new Map<number, any[]>();
      for (const r of data ?? []) {
        const l = r.leads;
        if (!l || l.deleted_at || !open.includes(l.stage_id)) continue;
        if (!byC.has(r.contact_id)) byC.set(r.contact_id, []);
        byC.get(r.contact_id)!.push(l);
      }
      setGroups([...byC.values()].filter((g) => g.length > 1).slice(0, 200));
    }
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity]);

  async function merge(group: any[], masterId: number) {
    const supabase = sb();
    const others = group.filter((x) => x.id !== masterId).map((x) => x.id);
    if (entity === 'contact') {
      const master = group.find((x) => x.id === masterId);
      const phones = [...new Set(group.flatMap((x) => x.phones ?? []))];
      const emails = [...new Set(group.flatMap((x) => x.emails ?? []))];
      await ok(supabase.from('contacts').update({ phones, emails }).eq('id', masterId));
      const { data: links } = await supabase.from('lead_contacts').select('lead_id').in('contact_id', others);
      for (const l of links ?? []) await supabase.from('lead_contacts').upsert({ lead_id: l.lead_id, contact_id: masterId }, { ignoreDuplicates: true });
      await ok(supabase.from('lead_contacts').delete().in('contact_id', others));
      await ok(supabase.from('conversations').update({ contact_id: masterId }).in('contact_id', others));
      await ok(supabase.from('calls').update({ contact_id: masterId }).in('contact_id', others));
      await ok(supabase.from('notes').update({ entity_id: masterId }).eq('entity', 'contact').in('entity_id', others));
      await supabase.from('tasks').update({ entity_id: masterId }).eq('entity', 'contact').in('entity_id', others);
      await ok(supabase.from('files').update({ entity_id: masterId }).eq('entity', 'contact').in('entity_id', others));
      await ok(supabase.from('contacts').update({ deleted_at: new Date().toISOString() }).in('id', others));
      await ok(supabase.from('notes').insert({ entity: 'contact', entity_id: masterId, kind: 'system', body: `Выполнено объединение: ${others.map((x) => '#' + x).join(', ')} → ${master?.name}` }));
    } else {
      await ok(supabase.from('notes').update({ entity_id: masterId }).eq('entity', 'lead').in('entity_id', others));
      await supabase.from('tasks').update({ entity_id: masterId }).eq('entity', 'lead').in('entity_id', others);
      await ok(supabase.from('files').update({ entity_id: masterId }).eq('entity', 'lead').in('entity_id', others));
      await ok(supabase.from('conversations').update({ lead_id: masterId }).in('lead_id', others));
      await ok(supabase.from('calls').update({ lead_id: masterId }).in('lead_id', others));
      await ok(supabase.from('leads').update({ deleted_at: new Date().toISOString() }).in('id', others));
      await ok(supabase.from('notes').insert({ entity: 'lead', entity_id: masterId, kind: 'system', body: `Выполнено объединение сделок: ${others.map((x) => '#' + x).join(', ')}` }));
    }
    load();
  }

  return (
    <div>
      <TopBar>
        <h1 className="text-base font-bold uppercase">Поиск дублей — {entity === 'contact' ? 'контакты' : 'сделки'}</h1>
        <span className="text-sm text-amo-muted">{loading ? 'Поиск...' : `Найдено групп: ${groups.length}`}</span>
      </TopBar>
      <div className="space-y-4 p-6">
        {!loading && groups.length === 0 && <Empty>Дубли не найдены</Empty>}
        {groups.map((g, i) => (
          <div key={i} className="rounded border bg-white p-4">
            {g.map((x) => (
              <div key={x.id} className="flex items-center justify-between border-b py-2 text-sm last:border-0">
                <div>
                  <Link href={`/${entity === 'lead' ? 'leads' : 'contacts'}/${x.id}`} className="link">{x.name}</Link>{' '}
                  <span className="text-amo-muted">
                    #{x.id} · {dt(x.created_at)} · {refs.userName(x.responsible_id)}
                    {x.phones?.length ? ' · ' + x.phones.map(phoneFmt).join(', ') : ''}
                    {entity === 'lead' ? ' · ' + refs.stage(x.stage_id)?.name : ''}
                  </span>
                </div>
                <Button onClick={async () => (await amoConfirm('Объединить в эту запись?', 'Объединить', false)) && merge(g, x.id)}>Оставить эту, объединить</Button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
