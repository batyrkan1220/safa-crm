import { PipelineSettings } from '@/components/settings/PipelineSettings';
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PipelineSettings key={id} pipelineId={Number(id)} />;
}
