import { randomBytes } from 'crypto';
import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';

/**
 * Импорттан: файлдағы табылмаған жауаптыларды қызметкер етіп жасау.
 * Кіру рұқсатысыз (is_active=false, тариф шегіне кірмейді), уақытша e-mail-мен.
 * Кейін Настройки → Пользователи ішінде e-mail + пароль беріп, қосуға болады.
 */
export async function POST(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const b = await req.json();
  const names: string[] = [...new Set<string>((Array.isArray(b.names) ? b.names : []).map((x: unknown) => String(x ?? '').trim()).filter(Boolean))].slice(0, 200);
  if (!names.length) return json({ error: 'Нет имён' }, 400);
  const db = tdb(me.tenant_id);
  const roleId = (await db.from('roles').select('id').eq('name', 'Менеджер').maybeSingle()).data?.id ?? null;
  const created: { name: string; id: string }[] = [];
  const errors: { name: string; error: string }[] = [];
  for (const name of names) {
    const email = `imp-${randomBytes(6).toString('hex')}@import.ucrm.kz`;
    const { data, error } = await db.auth.admin.createUser({
      email,
      password: randomBytes(24).toString('base64url'),
      email_confirm: true,
      user_metadata: { full_name: name },
      app_metadata: { tenant_id: me.tenant_id, role: 'manager' },
    });
    if (error || !data.user) { errors.push({ name, error: error?.message ?? 'error' }); continue; }
    const { error: pe } = await db.from('profiles').upsert({
      id: data.user.id, email, full_name: name, role: 'manager', role_id: roleId,
      is_active: false, deactivated_at: new Date().toISOString(),
    });
    if (pe) { errors.push({ name, error: pe.message }); continue; }
    created.push({ name, id: data.user.id });
  }
  return json({ ok: true, created, errors });
}
