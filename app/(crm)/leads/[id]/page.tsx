import { notFound } from 'next/navigation';
import { sbServer } from '@/lib/supabase/server';
import { EntityCard } from '@/components/card/EntityCard';

export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await sbServer();
  const { data: lead } = await supabase.from('leads').select('*').eq('id', Number(id)).maybeSingle();
  if (!lead) notFound();
  return <EntityCard entity="lead" initial={lead} />;
}
