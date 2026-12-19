/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Компания (tenant) бойынша қатаң бөлінген сервер клиенті.
 * Сервер service-role кілтімен жұмыс істейді (RLS-ті айналып өтеді), сондықтан әр сұранысқа
 * компания шартын ӨЗІМІЗ қосамыз: tdb(tenantId).from('leads').select() → ... AND tenant_id = X,
 * insert/upsert — tenant_id өздігінен қойылады. Компаниясыз (платформа) кестелер өзгеріссіз.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { sbAdmin } from '../supabase/admin';

/** Компанияға тиесілі емес кестелер */
const GLOBAL = new Set(['system_state', 'import_secrets', 'tenants']);

export type Db = Pick<SupabaseClient, 'from' | 'rpc' | 'storage' | 'auth'> & { tenantId: number; slug?: string };

export function tdb(tenantId: number, slug?: string): Db {
  if (!tenantId) throw new Error('tdb: tenantId обязателен');
  const admin = sbAdmin();
  const withTenant = (rows: any) => (Array.isArray(rows) ? rows.map((r) => ({ ...r, tenant_id: tenantId })) : { ...rows, tenant_id: tenantId });
  const from = (table: string) => {
    const q: any = admin.from(table);
    if (GLOBAL.has(table)) return q;
    return {
      select: (...a: any[]) => q.select(...a).eq('tenant_id', tenantId),
      insert: (rows: any, o?: any) => q.insert(withTenant(rows), o),
      upsert: (rows: any, o?: any) => q.upsert(withTenant(rows), o),
      update: (v: any, o?: any) => q.update(v, o).eq('tenant_id', tenantId),
      delete: (o?: any) => q.delete(o).eq('tenant_id', tenantId),
    };
  };
  return { from: from as unknown as SupabaseClient['from'], rpc: admin.rpc.bind(admin) as SupabaseClient['rpc'], storage: admin.storage, auth: admin.auth, tenantId, slug };
}

/** Компанияның slug-ы (файл папкасы) — процесс ішінде кэштеледі */
const slugCache = new Map<number, string>();
export async function tenantSlug(tenantId: number): Promise<string> {
  const hit = slugCache.get(tenantId);
  if (hit) return hit;
  const { data } = await sbAdmin().from('tenants').select('slug').eq('id', tenantId).maybeSingle();
  const slug = (data as any)?.slug;
  if (!slug) throw new Error(`tenant ${tenantId} not found`);
  slugCache.set(tenantId, slug);
  return slug;
}

/** Файл жолы әрқашан компания папкасында: safa/chat/..., safa/avatars/... */
export async function tenantPath(tenantId: number, path: string) {
  const slug = await tenantSlug(tenantId);
  return path.startsWith(slug + '/') ? path : `${slug}/${path.replace(/^\/+/, '')}`;
}

/** Жазбаның компаниясы (сервер ішінде id бойынша анықтау) */
export async function tenantOf(table: string, id: number | string): Promise<number | null> {
  const { data } = await sbAdmin().from(table).select('tenant_id').eq('id', id).maybeSingle();
  return ((data as any)?.tenant_id as number) ?? null;
}

/** Әр компания үшін бөлек system_state кілті */
export const tkey = (tenantId: number, key: string) => `${key}:${tenantId}`;
