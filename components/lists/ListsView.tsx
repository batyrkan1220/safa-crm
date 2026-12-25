'use client';
import { CallButton } from '@/components/phone/CallButton';
/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cacheGet, cacheSet } from '@/lib/viewCache';
import { sb } from '@/lib/supabase/client';
import { applyFilter, type EntityFilter } from '@/lib/filters';
import { enrich, type Enriched } from '@/lib/enrich';
import { downloadCsv } from '@/lib/crud';
import { dt, normalizePhone, phoneFmt } from '@/lib/format';
import { useRefs } from '../RefsProvider';
import { FilterPanel } from '../FilterPanel';
import { EntityTable, type Column } from '../EntityTable';
import { BulkActions, BulkInline } from '../BulkActions';
import { Button, Dropdown, Input, MenuItem, Modal } from '../ui';
import { IconDots } from '../icons';

const PAGE = 50;
type Kind = 'contact' | 'company' | 'all';

export function ListsMenu({ current }: { current: string }) {
  const { can, me } = useRefs();
  const items: [string, string][] = [
    ['/contacts', 'Контакты'],
    ...(can('files') ? [['/files', 'Файлы'] as [string, string]] : []),
    ...(me.role === 'admin' || me.role === 'rop' ? [['/records', 'Записи звонков'] as [string, string]] : []),
  ];
  return (
    <Dropdown align="left" trigger={<button className="page-title flex items-center gap-1 hover:text-amo-link">{items.find(([h]) => h === current)?.[1]} <span className="text-[11px] text-amo-muted">▾</span></button>}>
      {items.map(([h, l]) => (
        <Link key={h} href={h} className="block px-4 py-2 text-sm hover:bg-gray-100">
          {l}
        </Link>
      ))}
    </Dropdown>
  );
}

export function ListsView({ kind }: { kind: Kind }) {
  const refs = useRefs();
  const router = useRouter();
  const entity = kind === 'company' ? 'company' : 'contact';
  const [filter, setFilter] = useState<EntityFilter>({ preset: 'all' });
  const cKey = `lists:${refs.tenant.id}:${refs.me.id}:${kind}:${JSON.stringify(filter)}`;
  // Сервер мен браузер бірдей бос күйден бастайды (React #418 болмауы үшін); кэш load() ішінде қолданылады
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const seq = useRef(0);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [settings, setSettings] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const ctx = { meId: refs.me.id, stages: refs.stages };

  const load = useCallback(
    async (p = 0) => {
      const supabase = sb();
      const my = p === 0 ? ++seq.current : seq.current;
      if (p === 0) {
        const c = cacheGet<{ rows: any[]; total: number }>(cKey);
        if (c) { setRows(c.rows); setTotal(c.total); setLoaded(true); } else if (!loaded) setLoaded(false);
      }
      const tables: ('contact' | 'company')[] = kind === 'all' ? ['contact', 'company'] : [kind];
      // Контактілер мен компаниялар — параллель; жалпы санды тек бірінші бетте санаймыз (үлкен базада қымбат)
      const parts = await Promise.all(
        tables.map(async (t) => {
          let q = supabase.from(t === 'contact' ? 'contacts' : 'companies').select('*', p === 0 ? { count: 'exact' } : {});
          q = (await applyFilter(supabase, q, t, filter, ctx)).q;
          const { data, count } = await q.order('created_at', { ascending: false }).range(p * PAGE, p * PAGE + PAGE - 1);
          const x = await enrich(supabase, t, (data ?? []).map((r: any) => r.id));
          return { rows: (data ?? []).map((r: any) => ({ ...r, _type: t, _x: x[r.id], _key: t === 'company' ? -r.id : r.id })), count: count ?? 0 };
        }),
      );
      if (my !== seq.current) return;
      let all: any[] = parts.flatMap((x) => x.rows);
      const cnt = parts.reduce((a, x) => a + x.count, 0);
      if (kind === 'all') all.sort((a, b) => b.created_at.localeCompare(a.created_at));
      // company/contact id-лері қақтығыспауы үшін 'all' режимде _key қолданамыз
      const mapped = all.map((r) => ({ ...r, id: kind === 'all' ? r._key : r.id }));
      setRows((prev) => (p === 0 ? mapped : [...prev, ...mapped]));
      if (p === 0) { setTotal(cnt); setLoaded(true); cacheSet(cKey, { rows: mapped, total: cnt }); }
      setPage(p);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filter, kind],
  );

  useEffect(() => {
    load(0);
  }, [load]);

  // Жылдам таңдау 30/50/100/барлығы (сүзгі бойынша)
  async function selectFirst(n: number) {
    if (kind === 'all') return;
    const supabase = sb();
    let q = supabase.from(kind === 'contact' ? 'contacts' : 'companies').select('id');
    q = (await applyFilter(supabase, q, kind, filter, ctx)).q;
    const { data } = await q.order('created_at', { ascending: false }).limit(n);
    setSelected((data ?? []).map((r: any) => r.id));
  }

  const columns: Column<any>[] = [
    {
      key: 'name', label: 'Наименование', width: 220,
      render: (r) => (
        <Link href={`/${r._type === 'company' ? 'companies' : 'contacts'}/${Math.abs(r.id)}`} className="link">
          {r._type === 'company' && kind === 'all' ? '🏢 ' : ''}{r.name || '—'}
        </Link>
      ),
    },
    { key: 'phone', label: 'Телефон', render: (r) => r.phones?.[0] ? <span className="inline-flex items-center gap-1"><a href={`tel:+${r.phones[0]}`} onClick={(e) => e.preventDefault()} className="tabular-nums text-amo-text/85 hover:text-amo-link">{phoneFmt(r.phones[0])}</a><CallButton phone={r.phones[0]} contactId={r._type === 'company' ? null : r.id} name={r.name} /></span> : '' },
    { key: 'email', label: 'Email', render: (r) => r.emails?.[0] ?? '' },
    { key: 'position', label: 'Должность (контакт)', render: (r) => r.position ?? '' },
    { key: 'address', label: 'Адрес (компания)', render: (r) => r.address ?? '' },
    { key: 'responsible', label: 'Ответственный', render: (r) => refs.userName(r.responsible_id) },
    { key: 'created_at', label: 'Дата создания', render: (r) => dt(r.created_at) },
    { key: 'updated_at', label: 'Дата изменения', render: (r) => dt(r.updated_at) },
    { key: 'created_by', label: 'Кем создан', render: (r) => refs.userName(r.created_by) },
    { key: 'updated_by', label: 'Автор изменения', render: (r) => refs.userName(r.updated_by) },
    { key: 'tags', label: 'Теги', render: (r) => (r._x as Enriched)?.tags.join(', ') },
    ...refs.fieldsOf(entity).map((f) => ({ key: 'cf_' + f.id, label: f.name, render: (r: any) => String(r.custom?.[f.code ?? f.id] ?? '') })),
  ];

  async function exportCsv() {
    downloadCsv(`${kind}_${new Date().toISOString().slice(0, 10)}.csv`, [
      ['ID', 'Наименование', 'Телефон', 'Email', 'Ответственный', 'Создан'],
      ...rows.map((r) => [Math.abs(r.id), r.name, (r.phones ?? []).join(', '), (r.emails ?? []).join(', '), refs.userName(r.responsible_id), dt(r.created_at)]),
    ]);
  }

  const title = kind === 'contact' ? '/contacts' : kind === 'company' ? '/companies' : '/lists/all';
  return (
    <div className="flex h-screen flex-col">
      <div className="page-head flex h-16 shrink-0 items-center border-b border-amo-border bg-white">
        <div className="px-6">
          <ListsMenu current={title} />
        </div>
        <FilterPanel entity={entity} value={filter} onChange={setFilter} total={total} totalLabel={kind === 'company' ? 'компаний' : kind === 'all' ? 'элементов' : 'контактов'} />
        <div className="flex items-center gap-2 px-4">
          <Dropdown trigger={<button className="p-2 text-amo-muted"><IconDots /></button>}>
            {(close) => (
              <>
                <MenuItem onClick={() => { close(); window.print(); }}>Печать</MenuItem>
                {refs.scope('contact', 'export') !== 'none' && <MenuItem onClick={() => { close(); exportCsv(); }}>Экспорт</MenuItem>}
                <MenuItem onClick={() => { close(); setSettings(true); }}>Настройки таблицы</MenuItem>
                {refs.can('import') && <MenuItem onClick={() => { close(); router.push('/import'); }}>Импорт</MenuItem>}
                <MenuItem onClick={() => { close(); router.push('/contacts/duplicates'); }}>Поиск дублей</MenuItem>
              </>
            )}
          </Dropdown>
          <Button variant="primary" className="uppercase" onClick={() => setNewOpen(true)}>
            + {kind === 'company' ? 'Компания' : 'Контакт'}
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        <EntityTable
          entity={kind}
          columns={columns}
          defaultColumns={['name', 'company', 'phone', 'email']}
          rows={rows}
          selected={selected}
          onSelect={setSelected}
          showSettings={settings}
          onCloseSettings={() => setSettings(false)}
          onSelectAll={kind !== 'all' ? () => selectFirst(10000) : undefined}
          bulkBar={
            kind !== 'all' ? (
              <BulkInline count={selected.length} total={total} onSelectAll={() => selectFirst(10000)} onSelectCount={selectFirst}>
                <BulkActions entity={entity} ids={selected} onExport={exportCsv} onDone={() => { setSelected([]); load(0); }} />
              </BulkInline>
            ) : undefined
          }
          hasMore={rows.length < total}
          loading={!loaded}
          onLoadMore={() => load(page + 1)}
        />
      </div>
      <NewContactModal open={newOpen} kind={kind === 'company' ? 'company' : 'contact'} onClose={() => setNewOpen(false)} onCreated={(id) => router.push(`/${kind === 'company' ? 'companies' : 'contacts'}/${id}`)} />
    </div>
  );
}

function NewContactModal({ open, kind, onClose, onCreated }: { open: boolean; kind: 'contact' | 'company'; onClose: () => void; onCreated: (id: number) => void }) {
  const { me } = useRefs();
  const [v, setV] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  async function save() {
    const phones = v.phone ? [normalizePhone(v.phone)] : [];
    const emails = v.email ? [v.email] : [];
    const { data, error } =
      kind === 'contact'
        ? await sb().from('contacts').insert({ name: v.name || `Контакт ${phones[0] ?? ''}`, phones, emails, position: v.position, responsible_id: me.id }).select('id').single()
        : await sb().from('companies').insert({ name: v.name || 'Название не указано', phones, emails, web: v.web, address: v.address, responsible_id: me.id }).select('id').single();
    if (error) return setErr(error.message);
    onCreated(data.id);
  }
  return (
    <Modal open={open} onClose={onClose} title={kind === 'contact' ? 'Новый контакт' : 'Новая компания'}>
      <div className="space-y-3">
        <Input placeholder={kind === 'contact' ? 'Имя Фамилия' : 'Название компании'} value={v.name ?? ''} onChange={(e) => setV({ ...v, name: e.target.value })} />
        <Input placeholder="Телефон" value={v.phone ?? ''} onChange={(e) => setV({ ...v, phone: e.target.value })} />
        <Input placeholder="Email" value={v.email ?? ''} onChange={(e) => setV({ ...v, email: e.target.value })} />
        {kind === 'contact' ? (
          <Input placeholder="Должность" value={v.position ?? ''} onChange={(e) => setV({ ...v, position: e.target.value })} />
        ) : (
          <>
            <Input placeholder="Web" value={v.web ?? ''} onChange={(e) => setV({ ...v, web: e.target.value })} />
            <Input placeholder="Адрес" value={v.address ?? ''} onChange={(e) => setV({ ...v, address: e.target.value })} />
          </>
        )}
        {err && <div className="text-sm text-red-600">{err}</div>}
        <div className="flex gap-2">
          <Button variant="primary" onClick={save}>Создать</Button>
          <Button variant="ghost" onClick={onClose}>Отменить</Button>
        </div>
      </div>
    </Modal>
  );
}
