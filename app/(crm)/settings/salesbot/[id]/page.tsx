import { SalesbotEditor } from '@/components/salesbot/SalesbotEditor';

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tpl?: string }> }) {
  const { id } = await params;
  const { tpl } = await searchParams;
  return <SalesbotEditor key={id} id={id} tpl={tpl} />;
}
