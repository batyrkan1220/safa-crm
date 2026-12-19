'use client';
import { applyTheme, getTheme, type Theme } from '@/lib/theme';
import { ok } from '@/lib/db';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import clsx from 'clsx';
import { useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { useRefs } from './RefsProvider';
import {
  IconBell, IconChat, IconDashboard, IconLeads, IconLists, IconSettings, IconStats, IconUser,
} from './icons';
import { ago } from '@/lib/format';

const NAV = [
  { key: 'dashboard', href: '/dashboard', label: 'Рабочий стол', Icon: IconDashboard },
  { key: 'leads', href: '/leads', label: 'Сделки', Icon: IconLeads },
  { key: 'imbox', href: '/imbox', label: 'Чаты', Icon: IconChat },
  { key: 'lists', href: '/contacts', label: 'Списки', Icon: IconLists, match: ['/contacts', '/companies', '/lists', '/files'] },
  { key: 'stats', href: '/stats', label: 'Аналитика', Icon: IconStats },
  { key: 'settings', href: '/settings', label: 'Настройки', Icon: IconSettings },
];

export function Sidebar({ menu, counters }: { menu: string[]; counters: { imbox: number } }) {
  const path = usePathname();
  const router = useRouter();
  const { me, can } = useRefs();
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<{ id: number; title: string; body: string | null; link: string | null; is_read: boolean; created_at: string }[]>([]);
  const [accOpen, setAccOpen] = useState(false);
  const [themeNow, setThemeNow] = useState<Theme>('light');
  useEffect(() => {
    const t = getTheme();
    setThemeNow(t);
    if (t === 'auto') applyTheme('auto'); // жүйе тақырыбы өзгергенде бірден ауыссын
    const h = (e: Event) => setThemeNow((e as CustomEvent).detail);
    window.addEventListener('crm-theme', h);
    return () => window.removeEventListener('crm-theme', h);
  }, []);
  // «Чаты» санауышы live: жаңа хабар келгенде / жауап бергенде бірден өзгереді
  const [imboxCount, setImboxCount] = useState(counters.imbox);
  useEffect(() => {
    const supabase = sb();
    let t: ReturnType<typeof setTimeout>;
    const recount = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const { count } = await supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('needs_reply', true);
        if (count !== null) setImboxCount(count);
      }, 500);
    };
    const ch = supabase
      .channel('imbox-count-' + me.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, recount)
      .subscribe();
    const vis = () => document.visibilityState === 'visible' && recount();
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', vis);
      supabase.removeChannel(ch);
    };
  }, [me.id]);

  useEffect(() => {
    const supabase = sb();
    supabase
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50)
      .then(({ data }: { data: typeof notifs | null }) => setNotifs(data ?? []));
    const ch = supabase
      .channel('notif-' + me.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${me.id}` }, (p: { new: (typeof notifs)[number] }) =>
        setNotifs((n) => [p.new, ...n]),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, [me.id]);

  const unread = notifs.filter((n) => !n.is_read).length;

  async function logout() {
    await sb().auth.signOut();
    router.push('/login');
  }

  async function markAllRead() {
    await ok(sb().from('notifications').update({ is_read: true }).eq('user_id', me.id).eq('is_read', false));
    setNotifs((n) => n.map((x) => ({ ...x, is_read: true })));
  }

  const badge = (n: number) =>
    n > 0 ? (
      <span className="absolute -right-2.5 -top-1.5 min-w-[18px] rounded-full bg-gradient-to-br from-rose-500 to-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white shadow-md ring-2 ring-side">
        {n > 999 ? '999+' : n}
      </span>
    ) : null;

  return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-[65px] flex-col border-r border-white/5 bg-side text-white/65">
      <div className="relative">
        <button onClick={() => setAccOpen((o) => !o)} className="flex w-full flex-col items-center py-2 hover:bg-sideHover" title={me.full_name}>
          {me.avatar_url ? (
            <img src={me.avatar_url} alt="" className="mb-0.5 h-[30px] w-[30px] rounded-full object-cover ring-1 ring-white/30" />
          ) : (
            <IconUser size={30} />
          )}
          <span className="text-[11px]">Аккаунт</span>
        </button>
        {accOpen && (
          <>
            <div className="fixed inset-0 z-40 bg-black/20" onClick={() => setAccOpen(false)} />
            {/* amoCRM-дегідей: жоғарыдан ашылатын аккаунт панелі */}
            <div className="fixed left-[65px] right-0 top-0 z-50 flex h-[88px] items-stretch bg-[#13283d] text-white shadow-2xl">
              <div className="flex min-w-0 flex-1 items-center gap-4 px-6">
                {me.avatar_url ? (
                  <img src={me.avatar_url} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-white/20" />
                ) : (
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-amo-blue text-lg font-bold">
                    {(me.full_name || me.email || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase()}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="truncate text-xl font-semibold">{me.full_name}</div>
                  <div className="truncate text-sm text-white/60">{me.email}</div>
                </div>
              </div>
              <Link href="/profile" onClick={() => setAccOpen(false)} className="flex w-[110px] flex-col items-center justify-center gap-1.5 bg-white/5 text-white/80 hover:bg-white/10 hover:text-white">
                <span className="text-xl">✎</span>
                <span className="text-sm">профиль</span>
              </Link>
              <button onClick={logout} className="flex w-[110px] flex-col items-center justify-center gap-1.5 text-white/80 hover:bg-white/10 hover:text-white">
                <span className="text-xl">⏻</span>
                <span className="text-sm">выйти</span>
              </button>
              <div className="flex-1" />
              <div className="flex">
                {([['auto', '◐', 'auto'], ['light', '☀', 'light'], ['dark', '☾', 'dark']] as const).map(([k, icon, l]) => (
                  <button
                    key={k}
                    onClick={() => { applyTheme(k); setThemeNow(k); }}
                    className={clsx('flex w-[96px] flex-col items-center justify-center gap-1.5 transition', themeNow === k ? 'bg-white/15 text-white' : 'text-white/55 hover:bg-white/10 hover:text-white')}
                  >
                    <span className="text-xl leading-none">{icon}</span>
                    <span className="text-sm">{l}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
      <nav className="flex-1 overflow-y-auto">
        {NAV.filter((n) => menu.includes(n.key) && (n.key !== 'stats' || can('analytics'))).map(({ key, href, label, Icon, match }) => {
          const active = (match ?? [href]).some((m) => path.startsWith(m));
          const count = key === 'imbox' ? imboxCount : 0;
          return (
            <Link
              key={key}
              href={href}
              className={clsx('relative mx-1 my-0.5 flex flex-col items-center rounded-lg px-1 py-2.5 text-center text-[11px] font-medium leading-tight transition hover:bg-sideHover hover:text-white', active && 'bg-amo-blue/20 text-white before:absolute before:-left-1 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r before:bg-amo-link [&_svg]:text-amo-link')}
            >
              <span className="relative">
                <Icon size={28} />
                {badge(count)}
              </span>
              <span className="mt-1">{label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="relative">
        <button onClick={() => setNotifOpen((o) => !o)} className="relative flex w-full justify-center py-4 hover:bg-sideHover">
          <span className="relative">
            <IconBell size={28} />
            {badge(unread)}
          </span>
        </button>
        {notifOpen && (
          <div className="absolute bottom-0 left-[65px] max-h-[80vh] w-96 overflow-y-auto rounded-r bg-white text-amo-text shadow-xl">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <b>Уведомления</b>
              <button className="text-xs text-amo-link" onClick={markAllRead}>
                Прочитать все
              </button>
            </div>
            {notifs.length === 0 && <div className="p-6 text-center text-sm text-amo-muted">Нет уведомлений</div>}
            {notifs.map((n) => (
              <Link
                key={n.id}
                href={n.link ?? '#'}
                onClick={() => setNotifOpen(false)}
                className={clsx('block border-b px-4 py-3 text-sm hover:bg-gray-50', !n.is_read && 'bg-blue-50')}
              >
                <div className="font-semibold">{n.title}</div>
                {n.body && <div className="text-amo-muted">{n.body}</div>}
                <div className="text-xs text-amo-muted">{ago(n.created_at)}</div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
