import { json } from '@/lib/server/auth';
import { sbAdmin } from '@/lib/supabase/admin';
import { logServerError } from '@/lib/server/errors';
import { slugOk, TRIAL_DAYS } from '@/lib/tenantSlug';

export const dynamic = 'force-dynamic';

/** Бір IP-ден сағатына 5 тіркеуден артық емес (спамнан қорғау) */
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < 3600e3);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > 5;
}

/** GET ?slug=… — адрес бос па */
export async function GET(req: Request) {
  const slug = String(new URL(req.url).searchParams.get('slug') ?? '').trim().toLowerCase();
  if (!slugOk(slug)) return json({ free: false, reason: 'Только латинские буквы, цифры и дефис, от 3 символов' });
  const { data } = await sbAdmin().from('tenants').select('id').eq('slug', slug).maybeSingle();
  return json({ free: !data, reason: data ? 'Этот адрес уже занят' : null });
}

/** Жаңа компания: компания + бастапқы баптаулар + әкімші аккаунты. 14 күн тегін. */
export async function POST(req: Request) {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'local';
  if (limited(ip)) return json({ error: 'Слишком много попыток. Попробуйте через час.' }, 429);
  const b = await req.json().catch(() => ({}));
  const company = String(b.company ?? '').trim().slice(0, 80);
  const slug = String(b.slug ?? '').trim().toLowerCase();
  const name = String(b.name ?? '').trim().slice(0, 80);
  const email = String(b.email ?? '').trim().toLowerCase();
  const password = String(b.password ?? '');
  if (!company || !name) return json({ error: 'Укажите название компании и ваше имя' }, 400);
  if (!slugOk(slug)) return json({ error: 'Адрес: только латинские буквы, цифры и дефис, от 3 символов' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Неверный e-mail' }, 400);
  if (password.length < 8) return json({ error: 'Пароль — не меньше 8 символов' }, 400);

  const admin = sbAdmin();
  const { data: taken } = await admin.from('tenants').select('id').eq('slug', slug).maybeSingle();
  if (taken) return json({ error: 'Этот адрес уже занят — выберите другой' }, 409);

  const trialEnds = new Date(Date.now() + TRIAL_DAYS * 864e5).toISOString();
  const { data: tenant, error: tErr } = await admin.from('tenants').insert({ slug, name: company, plan: 'trial', trial_ends_at: trialEnds }).select('id').single();
  if (tErr || !tenant) return json({ error: tErr?.code === '23505' ? 'Этот адрес уже занят' : 'Не удалось создать компанию' }, 400);
  // Субдоменнің SSL сертификатын бірден сұратамыз (күтпейміз) — қолданушы кіргенше дайын болады
  const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN;
  if (root) fetch(`https://${slug}.${root}/api/tenant?slug=${slug}`, { signal: AbortSignal.timeout(60000) }).catch(() => null);
  try {
    const { error: sErr } = await admin.rpc('seed_tenant', { p_tenant: tenant.id });
    if (sErr) throw new Error(sErr.message);
    const { data: created, error: uErr } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: name },
      app_metadata: { tenant_id: tenant.id, role: 'admin' },
    });
    if (uErr) {
      const dup = /already|exists|registered/i.test(uErr.message);
      throw Object.assign(new Error(dup ? 'Этот e-mail уже зарегистрирован. Войдите или используйте другой.' : uErr.message), { user: true });
    }
    // Профиль (триггерге сенбей, сервер өзі де жасайды)
    const { data: role } = await admin.from('roles').select('id').eq('tenant_id', tenant.id).eq('name', 'Администратор').maybeSingle();
    const { error: pErr } = await admin.from('profiles').upsert({ id: created.user.id, email, full_name: name, role: 'admin', role_id: role?.id ?? null, tenant_id: tenant.id, is_active: true });
    if (pErr) throw new Error('profile: ' + pErr.message);
    return json({ ok: true, slug });
  } catch (e) {
    // Жартылай жасалған компания қалмасын
    await admin.from('tenants').delete().eq('id', tenant.id);
    if (!(e as { user?: boolean }).user) await logServerError('signup', e, { slug });
    return json({ error: (e as Error).message || 'Ошибка регистрации' }, 400);
  }
}
