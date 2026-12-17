import Link from 'next/link';
import { sbServer } from '@/lib/supabase/server';
import { TopBar } from '@/components/ui';

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = '' } = await searchParams;
  const supabase = await sbServer();
  const s = q.trim();
  const digits = s.replace(/\D/g, '');
  const [leads, contacts, companies] = s
    ? await Promise.all([
        supabase.from('leads').select('id,name').is('deleted_at', null).or(/^\d+$/.test(s) ? `id.eq.${s},name.ilike.%${s}%` : `name.ilike.%${s}%`).limit(30),
        digits.length >= 5
          ? supabase.from('contacts').select('id,name').is('deleted_at', null).contains('phones', [digits.length === 10 ? '7' + digits : digits]).limit(30)
          : supabase.from('contacts').select('id,name').is('deleted_at', null).ilike('name', `%${s}%`).limit(30),
        supabase.from('companies').select('id,name').is('deleted_at', null).ilike('name', `%${s}%`).limit(30),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const block = (title: string, base: string, rows: { id: number; name: string }[] | null) => (
    <div className="rounded border bg-white p-4">
      <h3 className="mb-2 font-semibold">{title} ({rows?.length ?? 0})</h3>
      {(rows ?? []).map((r) => (
        <Link key={r.id} href={`${base}/${r.id}`} className="block py-1 text-amo-link hover:underline">
          {r.name || '#' + r.id}
        </Link>
      ))}
    </div>
  );
  return (
    <div>
      <TopBar>
        <form className="flex-1">
          <input name="q" defaultValue={q} placeholder="Поиск по сделкам, контактам, компаниям" className="w-full outline-none" autoFocus />
        </form>
      </TopBar>
      <div className="grid gap-4 p-6 md:grid-cols-3">
        {block('Сделки', '/leads', leads.data)}
        {block('Контакты', '/contacts', contacts.data)}
        {block('Компании', '/companies', companies.data)}
      </div>
    </div>
  );
}
