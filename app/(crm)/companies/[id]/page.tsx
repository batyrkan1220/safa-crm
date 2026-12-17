import { notFound } from 'next/navigation';
import { sbServer } from '@/lib/supabase/server';
import { EntityCard } from '@/components/card/EntityCard';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await sbServer();
  const { data } = await supabase.from('companies').select('*').eq('id', Number(id)).maybeSingle();
  if (!data) notFound();
  return <EntityCard entity="company" initial={data} />;
}
