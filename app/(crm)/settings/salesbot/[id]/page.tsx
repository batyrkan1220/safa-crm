import { SalesbotEditor } from '@/components/salesbot/SalesbotEditor';

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tpl?: string; stage?: string; ev?: string }> }) {
  const { id } = await params;
  const { tpl, stage, ev } = await searchParams;
  return <SalesbotEditor key={id} id={id} tpl={tpl} stage={stage} ev={ev} />;
}
