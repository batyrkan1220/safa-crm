'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useRef, useState } from 'react';
import { tenantFile } from '@/lib/crud';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { ok } from '@/lib/db';
import { useRefs } from '../RefsProvider';
import { useToast } from '../ui';
import { applyTheme, getTheme, type Theme } from '@/lib/theme';

const ROLE: Record<string, [string, string]> = {
  admin: ['Администратор', 'bg-violet-500/15 text-violet-500'],
  rop: ['Руководитель отдела', 'bg-amber-500/15 text-amber-600'],
  manager: ['Менеджер', 'bg-amo-blue/15 text-amo-link'],
};

function Section({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-amo-border bg-white p-5 shadow-sm">
      <h2 className="text-[15px] font-semibold">{title}</h2>
      {desc && <p className="mt-0.5 text-[13px] text-amo-muted">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
function Row({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="mb-3.5 block last:mb-0">
      <span className="mb-1 block text-[13px] font-medium text-amo-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-amo-muted">{hint}</span>}
    </label>
  );
}
const field = 'w-full rounded-lg border border-amo-border bg-white px-3 py-2 text-[14.5px] outline-none focus:border-amo-blue disabled:opacity-60';

/** Менің профилім: фото, жеке деректер, құпиясөз, тақырып, хабарландырулар */
export function ProfilePage() {
  const refs = useRefs();
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const me = refs.me as any;
  const init = { full_name: me.full_name ?? '', phone: me.phone ?? '', note: me.note ?? '', language: me.language ?? 'ru', notify_unsorted: !!me.notify_unsorted };
  const [p, setP] = useState(init);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(me.avatar_url ?? null);
  const [saving, setSaving] = useState(false);
  const [theme, setTheme] = useState<Theme>('light');
  const [pass, setPass] = useState({ a: '', b: '', show: false, busy: false });
  const [stats, setStats] = useState<{ open: number; waiting: number; month: number } | null>(null);
  const [upl, setUpl] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(p) !== JSON.stringify(init);

  useEffect(() => {
    setTheme(getTheme());
    (async () => {
      const supabase = sb();
      const openIds = refs.stages.filter((s) => s.kind === 'open' || s.kind === 'unsorted').map((s) => s.id);
      const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString();
      const [a, b, c] = await Promise.all([
        supabase.from('leads').select('id', { count: 'exact', head: true }).eq('responsible_id', me.id).is('deleted_at', null).in('stage_id', openIds.length ? openIds : [0]),
        supabase.from('conversations').select('id, leads!inner(responsible_id)', { count: 'exact', head: true }).eq('needs_reply', true).eq('leads.responsible_id', me.id),
        supabase.from('leads').select('id', { count: 'exact', head: true }).eq('responsible_id', me.id).is('deleted_at', null).gte('created_at', monthStart),
      ]);
      setStats({ open: a.count ?? 0, waiting: b.count ?? 0, month: c.count ?? 0 });
    })();
  }, [me.id, refs.stages]);

  async function save() {
    if (!p.full_name.trim()) return toast('Укажите имя', true);
    setSaving(true);
    try {
      await ok(sb().from('profiles').update({ full_name: p.full_name.trim(), phone: p.phone.trim() || null, note: p.note.trim() || null, language: p.language, notify_unsorted: p.notify_unsorted }).eq('id', me.id));
      toast('Профиль сохранён');
      router.refresh();
    } catch {} finally { setSaving(false); }
  }
  async function changePassword() {
    if (pass.a.length < 6) return toast('Пароль должен быть не короче 6 символов', true);
    if (pass.a !== pass.b) return toast('Пароли не совпадают', true);
    setPass((x) => ({ ...x, busy: true }));
    const r = await sb().auth.updateUser({ password: pass.a });
    setPass({ a: '', b: '', show: false, busy: false });
    toast(r.error ? r.error.message : 'Пароль изменён', !!r.error);
  }
  async function uploadAvatar(f: File) {
    if (!f.type.startsWith('image/')) return toast('Выберите изображение', true);
    if (f.size > 5 * 1024 * 1024) return toast('Фото больше 5 МБ', true);
    setUpl(true);
    const path = await tenantFile(`avatars/${me.id}_${Date.now()}`);
    const { error } = await sb().storage.from('crm-files').upload(path, f, { contentType: f.type });
    if (error) { setUpl(false); return toast(error.message, true); }
    const { data } = await sb().storage.from('crm-files').createSignedUrl(path, 60 * 60 * 24 * 365 * 5);
    try {
      await ok(sb().from('profiles').update({ avatar_url: data?.signedUrl }).eq('id', me.id));
      setAvatarUrl(data?.signedUrl ?? null);
      toast('Фото обновлено');
      router.refresh();
    } catch {} finally { setUpl(false); }
  }
  async function removeAvatar() {
    await ok(sb().from('profiles').update({ avatar_url: null }).eq('id', me.id));
    setAvatarUrl(null);
    router.refresh();
  }
  function setThemeTo(t: Theme) {
    setTheme(t);
    applyTheme(t);
  }
  async function signOut(all: boolean) {
    if (all) {
      const { amoConfirm } = await import('@/lib/confirm');
      if (!(await amoConfirm('Выйти на всех устройствах? Потребуется заново войти везде, включая телефон.', 'Выйти везде'))) return;
    }
    await sb().auth.signOut(all ? { scope: 'global' } : undefined);
    router.push('/login');
  }

  const [roleLabel, roleCls] = ROLE[me.role] ?? [me.role, 'bg-gray-500/15 text-amo-muted'];
  const initials = (p.full_name || me.email || '?').split(/\s+/).map((x: string) => x[0]).slice(0, 2).join('').toUpperCase();

  return (
    <div className="min-h-screen bg-amo-bg">
      <div className="mx-auto max-w-5xl px-4 py-6 md:px-8">
        {/* Басты карточка */}
        <div className="relative overflow-hidden rounded-2xl border border-amo-border bg-white shadow-sm">
          <div className="h-28 bg-gradient-to-r from-[#13314f] via-[#1b4f7d] to-amo-blue" />
          <div className="flex flex-col gap-4 px-6 pb-6 sm:flex-row sm:items-end">
            <div className="group relative -mt-14 h-28 w-28 shrink-0">
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="h-28 w-28 rounded-full object-cover ring-4 ring-white" />
              ) : (
                <div className="flex h-28 w-28 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-amo-blue text-3xl font-bold text-white ring-4 ring-white">{initials}</div>
              )}
              <button
                onClick={() => fileRef.current?.click()}
                className="absolute inset-0 flex items-center justify-center rounded-full bg-black/50 text-xs font-semibold text-white opacity-0 transition group-hover:opacity-100"
              >
                {upl ? 'Загрузка…' : '📷 Изменить'}
              </button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) uploadAvatar(f); }} />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="truncate text-2xl font-bold">{p.full_name || 'Без имени'}</h1>
                <span className={clsx('rounded-full px-2.5 py-0.5 text-xs font-semibold', roleCls)}>{roleLabel}</span>
              </div>
              <div className="mt-0.5 text-sm text-amo-muted">{me.email}</div>
              {avatarUrl && <button onClick={removeAvatar} className="mt-1 text-xs text-amo-muted hover:text-red-500">Удалить фото</button>}
            </div>
            <div className="grid grid-cols-3 gap-2 sm:w-[360px]">
              {[
                ['Сделок в работе', stats?.open, '/leads'],
                ['Ждут ответа', stats?.waiting, '/imbox'],
                ['Новых за месяц', stats?.month, '/leads'],
              ].map(([l, v, href]) => (
                <Link key={l as string} href={href as string} className="rounded-xl border border-amo-border bg-amo-bg px-3 py-2.5 text-center hover:border-amo-blue">
                  <div className={clsx('text-xl font-bold', l === 'Ждут ответа' && Number(v) > 0 && 'text-red-500')}>{v ?? '—'}</div>
                  <div className="text-[11px] leading-tight text-amo-muted">{l as string}</div>
                </Link>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <Section title="Личные данные" desc="Имя видят коллеги в сделках, чатах и задачах">
            <Row label="Имя и фамилия">
              <input className={field} value={p.full_name} onChange={(e) => setP({ ...p, full_name: e.target.value })} />
            </Row>
            <Row label="Телефон">
              <input className={field} value={p.phone} inputMode="tel" placeholder="+7 7XX XXX XX XX" onChange={(e) => setP({ ...p, phone: e.target.value })} />
            </Row>
            <Row label="Email" hint="Email для входа меняет администратор">
              <input className={field} value={me.email ?? ''} disabled />
            </Row>
            <Row label="Должность / заметка">
              <input className={field} value={p.note} placeholder="Например, менеджер по продажам" onChange={(e) => setP({ ...p, note: e.target.value })} />
            </Row>
          </Section>

          <div className="space-y-5">
            <Section title="Оформление">
              <div className="grid grid-cols-3 gap-2">
                {([['light', '☀️ Светлая', 'по умолчанию'], ['dark', '🌙 Тёмная', 'как в amoCRM'], ['auto', '◐ Авто', 'как в системе']] as const).map(([k, l, d]) => (
                  <button key={k} onClick={() => setThemeTo(k)} className={clsx('rounded-xl border-2 px-3 py-3 text-left transition', theme === k ? 'border-amo-blue bg-amo-blue/5' : 'border-amo-border hover:border-amo-blue/50')}>
                    <div className="font-semibold">{l}</div>
                    <div className="text-xs text-amo-muted">{d}</div>
                  </button>
                ))}
              </div>
            </Section>

            <Section title="Уведомления">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" className="mt-1 h-4 w-4 accent-amo-blue" checked={p.notify_unsorted} onChange={(e) => setP({ ...p, notify_unsorted: e.target.checked })} />
                <span>
                  <span className="block text-[14px]">Новые заявки в «Неразобранном»</span>
                  <span className="text-xs text-amo-muted">Колокольчик сообщит, когда придёт новая заявка</span>
                </span>
              </label>
            </Section>
          </div>

          <Section title="Пароль" desc="Не короче 6 символов">
            <Row label="Новый пароль">
              <input className={field} type={pass.show ? 'text' : 'password'} value={pass.a} autoComplete="new-password" onChange={(e) => setPass({ ...pass, a: e.target.value })} />
            </Row>
            <Row label="Повторите пароль">
              <input className={field} type={pass.show ? 'text' : 'password'} value={pass.b} autoComplete="new-password" onChange={(e) => setPass({ ...pass, b: e.target.value })} />
            </Row>
            {pass.b && pass.a !== pass.b && <div className="mb-2 text-xs text-red-500">Пароли не совпадают</div>}
            <div className="flex items-center gap-3">
              <button onClick={changePassword} disabled={!pass.a || pass.busy} className="rounded-lg bg-amo-blue px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {pass.busy ? 'Сохранение…' : 'Сменить пароль'}
              </button>
              <label className="flex items-center gap-1.5 text-xs text-amo-muted">
                <input type="checkbox" checked={pass.show} onChange={(e) => setPass({ ...pass, show: e.target.checked })} className="accent-amo-blue" /> Показать
              </label>
            </div>
          </Section>

          <TelegramSection />

          <Section title="Сеансы" desc="Если вошли на чужом компьютере — выйдите везде">
            <div className="flex flex-wrap gap-2">
              <button onClick={() => signOut(false)} className="rounded-lg border border-amo-border px-4 py-2 text-sm hover:border-amo-blue">Выйти</button>
              <button onClick={() => signOut(true)} className="rounded-lg border border-red-300 px-4 py-2 text-sm text-red-500 hover:bg-red-500/10">Выйти на всех устройствах</button>
            </div>
            <div className="mt-3 text-xs text-amo-muted">ID пользователя: <code className="select-all">{me.id}</code></div>
          </Section>
        </div>
      </div>

      {/* Сақтау жолағы — тек өзгеріс болғанда */}
      {dirty && (
        <div className="sticky bottom-0 z-20 border-t border-amo-border bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3 md:px-8">
            <span className="flex-1 text-sm text-amo-muted">Есть несохранённые изменения</span>
            <button onClick={() => setP(init)} className="rounded-lg px-4 py-2 text-sm text-amo-muted hover:text-amo-text">Отменить</button>
            <button onClick={save} disabled={saving} className="rounded-lg bg-amo-blue px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">{saving ? 'Сохранение…' : 'Сохранить'}</button>
          </div>
        </div>
      )}
      {toastNode}
    </div>
  );
}

/** Telegram Mini App (@ucrmkz_bot): uCRM телефонда — сделкалар, бір тапта қоңырау, тапсырмалар */
function TelegramSection() {
  const [linked, setLinked] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ url: string; qr: string } | null>(null);
  const { toast, toastNode } = useToast();
  // QR көрініп тұрғанда — байланғанын әр 3 с тексереміз
  useEffect(() => {
    if (!link || linked) return;
    const t = setInterval(async () => {
      const { data } = await sb().auth.getUser();
      if (!data.user) return;
      const { data: p }: { data: any } = await sb().from('profiles').select('telegram_id').eq('id', data.user.id).maybeSingle();
      if (p?.telegram_id) { setLinked(true); setLink(null); toast('Telegram подключён ✓'); }
    }, 3000);
    return () => clearInterval(t);
  }, [link, linked, toast]);
  useEffect(() => {
    sb().auth.getUser().then(({ data }: { data: any }) => {
      if (!data.user) return;
      sb().from('profiles').select('telegram_id').eq('id', data.user.id).maybeSingle().then(({ data: p }: { data: any }) => setLinked(!!p?.telegram_id));
    });
  }, []);
  async function connect() {
    setBusy(true);
    const r = await fetch('/api/tg/link', { method: 'POST' });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!j.ok) return toast(j.error || 'Ошибка', true);
    setLink({ url: j.url, qr: j.qr });
  }
  async function disconnect() {
    await fetch('/api/tg/link', { method: 'DELETE' });
    setLinked(false);
  }
  return (
    <Section title="Telegram" desc="uCRM в телефоне: сделки, звонок клиенту в один тап, задачи и примечания — прямо в Telegram">
      {toastNode}
      {linked ? (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-emerald-600">✓ Telegram подключён</span>
          <a href="https://t.me/ucrmkz_bot" target="_blank" rel="noreferrer" className="rounded-lg bg-amo-blue px-4 py-2 font-semibold text-white">Открыть @ucrmkz_bot</a>
          <button onClick={disconnect} className="text-amo-muted hover:text-red-500">Отключить</button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <button onClick={connect} disabled={busy} className="rounded-lg bg-[#229ED9] px-4 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-60">{busy ? 'Готовим ссылку…' : '✈️ Подключить Telegram'}</button>
          <span className="text-xs text-amo-muted">Появится QR-код — отсканируйте камерой телефона, в боте нажмите «Старт»</span>
          {link && (
            <div className="mt-2 flex w-full flex-wrap items-center gap-5 rounded-xl border border-amo-border bg-white p-4">
              <div className="h-[200px] w-[200px] shrink-0 [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: link.qr }} />
              <div className="min-w-[220px] flex-1 space-y-2 text-sm text-slate-700">
                <div className="text-base font-semibold text-slate-900">Отсканируйте QR телефоном</div>
                <ol className="list-decimal space-y-1 pl-4">
                  <li>Откройте камеру телефона и наведите на QR-код</li>
                  <li>Откроется Telegram с ботом @ucrmkz_bot — нажмите <b>«Старт»</b></li>
                  <li>Готово: здесь появится «Telegram подключён ✓»</li>
                </ol>
                <div className="text-xs text-slate-500">Код действует 15 минут. С компьютера: <a href={link.url} target="_blank" rel="noreferrer" className="text-amo-link underline">открыть ссылку</a></div>
              </div>
            </div>
          )}
        </div>
      )}
    </Section>
  );
}
