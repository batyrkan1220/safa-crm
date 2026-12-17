import { LeadsView } from '@/components/leads/LeadsView';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LeadsView key={'l' + id} pipelineId={Number(id)} mode="list" />;
}
