import { requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';

const TABLES = ['account_settings', 'user_groups', 'profiles', 'role_permissions', 'pipelines', 'stages', 'loss_reasons', 'lead_sources', 'field_groups', 'custom_fields', 'tags', 'entity_tags', 'companies', 'contacts', 'leads', 'lead_contacts', 'products', 'lead_products', 'task_types', 'tasks', 'notes', 'files', 'channels', 'conversations', 'messages', 'reply_templates', 'calls', 'salesbots', 'automations', 'goals', 'events'];

/** Толық резервтік көшірме (JSON) */
export async function GET() {
  const me = await requireAdmin();
  if (!me) return new Response('forbidden', { status: 403 });
  // Тек өз компаниясының деректері
  const admin = tdb(me.tenant_id);
  const out: Record<string, unknown[]> = {};
  for (const t of TABLES) {
    const rows: unknown[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await admin.from(t).select('*').range(from, from + 999);
      if (!data?.length) break;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    out[t] = rows;
  }
  return new Response(JSON.stringify({ created_at: new Date().toISOString(), tables: out }), {
    headers: { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="backup.json"' },
  });
}
