import { json, requireAdmin } from '@/lib/server/auth';
import { tdb } from '@/lib/server/tenant';
import { sbAdmin } from '@/lib/supabase/admin';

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
  // Тариф шегі: белсенді қызметкерлер саны (компанияның жеке шегі немесе тарифтікі)
  const admin = sbAdmin();
  const { data: t } = await admin.from('tenants').select('plan, max_users').eq('id', me.tenant_id).single();
  const { data: plan } = t ? await admin.from('plans').select('max_users, name').eq('code', t.plan).maybeSingle() : { data: null };
  const limit = t?.max_users ?? plan?.max_users ?? null;
  if (limit && (b.is_active ?? true)) {
    const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('tenant_id', me.tenant_id).eq('is_active', true);
    if ((count ?? 0) >= limit) return json({ error: `Лимит тарифа${plan?.name ? ` «${plan.name}»` : ''}: ${limit} активных пользователей. Отключите неактивного сотрудника или смените тариф.` }, 400);
  }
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

/** Құпиясөзді / e-mail-ді ауыстыру — тек өз компаниясының қызметкеріне */
export async function PATCH(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const b = await req.json();
  const db = tdb(me.tenant_id);
  const { data: target } = await db.from('profiles').select('id').eq('id', b.id).maybeSingle();
  if (!target) return json({ error: 'Пользователь не найден' }, 404);
  const patch: { password?: string; email?: string; email_confirm?: boolean } = {};
  if (b.password) patch.password = String(b.password);
  const email = b.email ? String(b.email).trim().toLowerCase() : '';
  if (email) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Некорректный e-mail' }, 400);
    patch.email = email;
    patch.email_confirm = true;
  }
  if (!patch.password && !patch.email) return json({ error: 'Нечего менять' }, 400);
  const { error } = await db.auth.admin.updateUserById(b.id, patch);
  if (error) return json({ error: /already|exists|registered/i.test(error.message) ? 'Этот e-mail уже зарегистрирован' : error.message }, 400);
  if (email) await db.from('profiles').update({ email }).eq('id', b.id);
  return json({ ok: true });
}

/** Пайдаланушыны өшіру — amo-дағыдай: алдымен барлық деректері басқа белсенді қызметкерге беріледі */
export async function DELETE(req: Request) {
  const me = await requireAdmin();
  if (!me) return json({ error: 'Только для администратора' }, 403);
  const b = await req.json();
  if (!b.id || !b.to) return json({ error: 'Выберите, кому передать данные пользователя' }, 400);
  if (b.id === me.id) return json({ error: 'Нельзя удалить самого себя' }, 400);
  const db = tdb(me.tenant_id);
  const { data: target } = await db.from('profiles').select('id').eq('id', b.id).maybeSingle();
  const { data: dest } = await db.from('profiles').select('id, is_active').eq('id', b.to).maybeSingle();
  if (!target) return json({ error: 'Пользователь не найден' }, 404);
  if (!dest?.is_active || b.to === b.id) return json({ error: 'Получатель не найден или неактивен' }, 400);
  // Деректерді беру (сделка, контакт, компания, ашық тапсырма)
  for (const t of ['leads', 'contacts', 'companies'] as const) {
    const { error } = await db.from(t).update({ responsible_id: b.to }).eq('responsible_id', b.id);
    if (error) return json({ error: error.message }, 400);
  }
  const tk = await db.from('tasks').update({ responsible_id: b.to }).eq('responsible_id', b.id).eq('is_completed', false);
  if (tk.error) return json({ error: tk.error.message }, 400);
  const { error } = await db.auth.admin.deleteUser(b.id);
  if (error) {
    // Өшіру мүмкін болмаса — деактивациялаймыз (деректер бәрібір берілді)
    await db.from('profiles').update({ is_active: false, deactivated_at: new Date().toISOString() }).eq('id', b.id);
    return json({ ok: true, deactivated: true });
  }
  return json({ ok: true });
}
