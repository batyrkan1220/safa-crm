import { redirect } from 'next/navigation';
import { sbServer } from '@/lib/supabase/server';

export default async function LeadsIndex() {
  const supabase = await sbServer();
  const { data } = await supabase.from('pipelines').select('id, is_main').eq('is_archive', false).order('sort');
  const main = data?.find((p) => p.is_main) ?? data?.[0];
  if (!main) redirect('/settings/pipelines/new');
  redirect(`/leads/pipeline/${main.id}`);
}
