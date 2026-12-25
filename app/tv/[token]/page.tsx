import { Leaderboard } from '@/components/leaderboard/Leaderboard';

export const metadata = { title: 'Лидерборд' };

/** ТВ / офис экраны үшін ашық сілтеме (кірусіз): /tv/<токен> */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <Leaderboard token={token} />;
}
