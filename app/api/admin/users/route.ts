import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';

/** Әкімші өз компаниясына жаңа қызметкер қосады (аккаунт тек осы компанияға байланады) */
export async function POST(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const b = await req.json();
  if (!b.email || !b.password) return json({ error: 'Email и пароль обязательны' }, 400);
  const db = tdb(me.tenant_id);
  // Рөл мен топ тек өз компаниясынан
  const roleId = b.role_id ? ((await db.from('roles').select('id').eq('id', b.role_id).maybeSingle()).data?.id ?? null) : null;
  const groupId = b.group_id ? ((await db.from('user_groups').select('id').eq('id', b.group_id).maybeSingle()).data?.id ?? null) : null;
  const role = ['admin', 'rop', 'manager'].includes(b.role) ? b.role : 'manager';
  const { data, error } = await db.auth.admin.createUser({
    email: String(b.email).trim().toLowerCase(),
    password: b.password,
    email_confirm: true,
    user_metadata: { full_name: b.full_name },
    app_metadata: { tenant_id: me.tenant_id, role },
  });
  if (error) return json({ error: /already|exists|registered/i.test(error.message) ? 'Этот e-mail уже зарегистрирован' : error.message }, 400);
  await db
    .from('profiles')
    .upsert({ id: data.user.id, email: b.email, full_name: b.full_name ?? b.email, phone: b.phone ?? null, role, role_id: roleId, rights: b.rights ?? null, stage_rights: b.stage_rights ?? null, group_id: groupId, is_active: b.is_active ?? true, is_free: !!b.is_free });
  return json({ ok: true, id: data.user.id });
}

/** Құпиясөзді ауыстыру — тек өз компаниясының қызметкеріне */
export async function PATCH(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const b = await req.json();
  const db = tdb(me.tenant_id);
  const { data: target } = await db.from('profiles').select('id').eq('id', b.id).maybeSingle();
  if (!target) return json({ error: 'Пользователь не найден' }, 404);
  const { error } = await db.auth.admin.updateUserById(b.id, { password: b.password });
  if (error) return json({ error: error.message }, 400);
  return json({ ok: true });
}
