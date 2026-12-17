import { json, requireAdmin } from '@/lib/server/auth';
import { sbAdmin } from '@/lib/supabase/admin';

/** Әкімші жаңа қызметкер қосады */
export async function POST(req: Request) {
  if (!(await requireAdmin())) return json({ error: 'Только для администратора' }, 403);
  const b = await req.json();
  if (!b.email || !b.password) return json({ error: 'Email и пароль обязательны' }, 400);
  const admin = sbAdmin();
  const { data, error } = await admin.auth.admin.createUser({ email: b.email, password: b.password, email_confirm: true, user_metadata: { full_name: b.full_name } });
  if (error) return json({ error: error.message }, 400);
  await admin
    .from('profiles')
    .upsert({ id: data.user.id, email: b.email, full_name: b.full_name ?? b.email, phone: b.phone ?? null, role: b.role ?? 'manager', role_id: b.role_id ?? null, rights: b.rights ?? null, stage_rights: b.stage_rights ?? null, group_id: b.group_id ?? null, is_active: b.is_active ?? true, is_free: !!b.is_free });
  return json({ ok: true, id: data.user.id });
}

/** Құпиясөзді ауыстыру */
export async function PATCH(req: Request) {
  if (!(await requireAdmin())) return json({ error: 'Только для администратора' }, 403);
  const b = await req.json();
  const { error } = await sbAdmin().auth.admin.updateUserById(b.id, { password: b.password });
  if (error) return json({ error: error.message }, 400);
  return json({ ok: true });
}
