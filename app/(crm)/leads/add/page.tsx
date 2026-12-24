import { redirect } from 'next/navigation';
import { sbServer } from '@/lib/supabase/server';
import { NewLeadCard } from '@/components/leads/NewLeadCard';

export default async function Page({ searchParams }: { searchParams: Promise<{ pipeline?: string; phone?: string; name?: string }> }) {
  const { pipeline, phone, name } = await searchParams;
  let id = Number(pipeline);
  if (!id) {
    const supabase = await sbServer();
    const { data } = await supabase.from('pipelines').select('id,is_main').eq('is_archive', false).order('sort');
    id = (data?.find((p) => p.is_main) ?? data?.[0])?.id;
  }
  if (!id) redirect('/settings/pipelines/new');
  return <NewLeadCard pipelineId={id} initPhone={phone} initName={name} />;
}
