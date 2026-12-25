'use client';
import { applyTheme, getTheme, type Theme } from '@/lib/theme';
import { ok } from '@/lib/db';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { liveThrottle } from '@/lib/live';
import { useRefs } from './RefsProvider';
import {
  IconBell, IconChat, IconDashboard, IconTrophy, IconLeads, IconLists, IconPlatform, IconRecords, IconSettings, IconStats, IconUser,
} from './icons';
import { ago } from '@/lib/format';
import { BrandMark } from './Brand';

const NAV = [
  { key: 'dashboard', href: '/dashboard', label: 'Рабочий стол', Icon: IconDashboard },
  { key: 'leads', href: '/leads', label: 'Сделки', Icon: IconLeads },
  { key: 'imbox', href: '/imbox', label: 'Чаты', Icon: IconChat },
  { key: 'lists', href: '/contacts', label: 'Списки', Icon: IconLists, match: ['/contacts', '/companies', '/lists', '/files'] },
  { key: 'stats', href: '/stats', label: 'Аналитика', Icon: IconStats },
  { key: 'leaderboard', href: '/leaderboard', label: 'Лидерборд', Icon: IconTrophy },
  { key: 'records', href: '/records', label: 'Записи', Icon: IconRecords },
  { key: 'settings', href: '/settings', label: 'Настройки', Icon: IconSettings },
  { key: 'platform', href: '/admin', label: 'Админ', Icon: IconPlatform },
];

export function Sidebar({ menu, counters }: { menu: string[]; counters: { imbox: number } }) {
  const path = usePathname();
  const router = useRouter();
  const { me, can } = useRefs();
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifs, setNotifs] = useState<{ id: number; title: string; body: string | null; link: string | null; is_read: boolean; created_at: string }[]>([]);
  const [accOpen, setAccOpen] = useState(false);
  const accRef = useRef<HTMLDivElement>(null);
  const accBtn = useRef<HTMLButtonElement>(null);
  // Сыртқа басу / Esc / бет ауысу — мәзір өзі жабылады
  useEffect(() => {
    if (!accOpen) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (accRef.current?.contains(t) || accBtn.current?.contains(t)) return;
      setAccOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAccOpen(false);
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', esc); };
  }, [accOpen]);
  // Басқа бетке өткенде жабу
  useEffect(() => setAccOpen(false), [path]);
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
    // Санау 10 секундта бір реттен жиі емес (бұрын әр хабарда әр қызметкерде саналатын)
    const live = liveThrottle(async () => {
      const { count } = await supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('needs_reply', true);
      if (count !== null) setImboxCount(count);
    }, 10_000, 500);
    const ch = supabase
      .channel('imbox-count-' + me.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, () => live.hit())
      .subscribe();
    const vis = () => document.visibilityState === 'visible' && live.hit();
    document.addEventListener('visibilitychange', vis);
    return () => {
      live.stop();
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
  // «Платформа» бөлімі — тек uCRM әкімшісіне
  const [isPlatform, setIsPlatform] = useState(false);
  useEffect(() => {
    sb().rpc('is_platform_admin').then(({ data }: { data: boolean | null }) => setIsPlatform(!!data));
  }, []);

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
      <span className="absolute -right-2.5 -top-1.5 min-w-[18px] ucrm-badge rounded-full px-1 text-center text-[10px] font-semibold leading-[18px] ring-2 ring-side">
        {n > 999 ? '999+' : n}
      </span>
    ) : null;

  return (
    <aside className="fixed inset-y-0 left-0 z-40 flex w-[65px] flex-col border-r border-white/[0.06] bg-side text-slate-400">
      <Link href="/dashboard" title="uCRM" className="flex justify-center pb-1.5 pt-3 transition hover:opacity-90">
        <BrandMark size={34} className="drop-shadow-[0_2px_6px_rgba(37,99,235,0.35)]" />
      </Link>
      <div className="relative">
        <button ref={accBtn} onClick={() => setAccOpen((o) => !o)} className={clsx("flex w-full flex-col items-center py-2 hover:bg-white/[0.06]", accOpen && "bg-sideHover text-white")} title={me.full_name}>
          {me.avatar_url ? (
            <img src={me.avatar_url} alt="" className="mb-0.5 h-[30px] w-[30px] rounded-full object-cover ring-1 ring-white/30" />
          ) : (
            <IconUser size={30} />
          )}
          <span className="text-[11px]">Аккаунт</span>
        </button>
        {accOpen && (
          // Шағын қалқымалы мәзір: бетті жаппайды, астындағы CRM жұмыс істей береді.
          // Сыртқа басқанда, Esc немесе басқа бетке өткенде өзі жабылады.
          <div
            ref={accRef}
            className="modal-pop fixed left-[71px] top-2 z-50 w-[272px] overflow-hidden rounded-xl border border-amo-border bg-white text-amo-text shadow-2xl"
          >
            <Link href="/profile" onClick={() => setAccOpen(false)} className="flex items-center gap-3 px-4 py-3.5 transition hover:bg-gray-50">
              {me.avatar_url ? (
                <img src={me.avatar_url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-amo-blue text-sm font-bold text-white">
                  {(me.full_name || me.email || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <div className="truncate text-[14.5px] font-semibold">{me.full_name}</div>
                <div className="truncate text-[12.5px] text-amo-muted">{me.email}</div>
              </div>
            </Link>
            <div className="border-t border-amo-border px-2 py-1.5">
              <Link href="/profile" onClick={() => setAccOpen(false)} className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition hover:bg-gray-100">
                <span className="w-4 text-center text-amo-muted">✎</span> Профиль
              </Link>
            </div>
            <div className="border-t border-amo-border px-4 py-3">
              <div className="mb-2 text-[11.5px] font-semibold uppercase tracking-wider text-amo-muted">Тема</div>
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1">
                {([['light', '☀', 'Светлая'], ['dark', '☾', 'Тёмная']] as const).map(([k, icon, l]) => (
                  <button
                    key={k}
                    onClick={() => { applyTheme(k); setThemeNow(k); }}
                    className={clsx('flex items-center justify-center gap-1.5 rounded-md py-1.5 text-sm font-medium transition', themeNow === k ? 'bg-white text-amo-text shadow-sm' : 'text-amo-muted hover:text-amo-text')}
                  >
                    <span>{icon}</span> {l}
                  </button>
                ))}
              </div>
            </div>
            <div className="border-t border-amo-border px-2 py-1.5">
              <button onClick={logout} className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-red-600 transition hover:bg-red-50">
                <span className="w-4 text-center">⏻</span> Выйти
              </button>
            </div>
          </div>
        )}
      </div>
      <nav className="flex-1 overflow-y-auto">
        {NAV.filter((n) => (n.key === 'platform' ? isPlatform : n.key === 'leaderboard' ? true : n.key === 'records' ? me.role === 'admin' || me.role === 'rop' : menu.includes(n.key)) && (n.key !== 'stats' || can('analytics'))).map(({ key, href, label, Icon, match }) => {
          const active = (match ?? [href]).some((m) => path.startsWith(m));
          const count = key === 'imbox' ? imboxCount : 0;
          return (
            <Link
              key={key}
              href={href}
              className={clsx('relative mx-1.5 my-1 flex flex-col items-center rounded-xl px-1 py-2.5 text-center text-[11px] font-medium leading-tight text-slate-400 transition hover:bg-white/[0.06] hover:text-white', active && '!text-white bg-white/[0.08] before:absolute before:-left-1.5 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full before:bg-[#3B82F6] [&_svg]:text-[#93C5FD]')}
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
        <button onClick={() => setNotifOpen((o) => !o)} className="relative flex w-full justify-center py-4 hover:bg-white/[0.06]">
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
