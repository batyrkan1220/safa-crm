'use client';
import { humanError } from './errors';
import { notifyError } from './progress';

/**
 * Базаға жазуды тексеру: қате болса — пайдаланушыға қызыл хабар және әрекет тоқтайды.
 * Қолданылуы: await ok(sb().from('x').update(...).eq('id', id));
 */
export async function ok<T extends { error: { message: string } | null }>(p: PromiseLike<T>): Promise<T> {
  const r = await p;
  if (r.error) {
    const msg = humanError(r.error.message);
    notifyError(msg);
    throw new Error(msg);
  }
  return r;
}
