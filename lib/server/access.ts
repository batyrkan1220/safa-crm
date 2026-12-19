import { sbServer } from '../supabase/server';

/**
 * Пайдаланушы қай сделка/контактілерді көре алатынын тексеру (RLS арқылы, өз сессиясымен).
 * Хабар жіберу сияқты әкімші кілтімен істейтін әрекеттерден бұрын шақырылады.
 */
export async function visibleIds(entity: 'lead' | 'contact', ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const supabase = await sbServer();
  const { data } = await supabase.from(entity === 'lead' ? 'leads' : 'contacts').select('id').in('id', ids);
  return new Set((data ?? []).map((r: { id: number }) => r.id));
}
