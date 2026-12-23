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
  IconBell, IconChat, IconDashboard, IconLeads, IconLists, IconRecords, IconSettings, IconStats,
} from './icons';
import { ago } from '@/lib/format';

const NAV = [
  { key: 'dashboard', href: '/dashboard', label: 'Рабочий стол', Icon: IconDashboard },
  { key: 'leads', href: '/leads', label: 'Сделки', Icon: IconLeads },
  { key: 'imbox', href: '/imbox', label: 'Чаты', Icon: IconChat },
  { key: 'lists', href: '/contacts', label: 'Списки', Icon: IconLists, match: ['/contacts', '/companies', '/lists', '/files'] },
  { key: 'stats', href: '/stats', label: 'Аналитика', Icon: IconStats },
  { key: 'records', href: '/records', label: 'Записи', Icon: IconRecords },
  { key: 'settings', href: '/settings', label: 'Настройки', Icon: IconSettings },
];

export function Sidebar({ menu, counters }: { menu: string[]; counters: { imbox: number } }) {
  const path = usePathname();
  const router = useRouter();
  const { me, can, tenant } = useRefs();
  const tenantName = tenant?.name ?? '';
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
      <span className="absolute -right-2 -top-2 min-w-[18px] rounded-full bg-gradient-to-br from-rose-500 to-red-600 px-1 text-center text-[10px] font-bold leading-[18px] text-white shadow-md ring-2 ring-amo-panel">
        {n > 999 ? '999+' : n}
      </span>
    ) : null;

  // Мәзірді жию: тек иконкалар (күй браузерде сақталады)
  const [mini, setMini] = useState(false);
  useEffect(() => {
    try { setMini(localStorage.getItem('crm-side-mini') === '1'); } catch {}
  }, []);
  useEffect(() => {
    document.documentElement.classList.toggle('side-mini', mini);
    try { localStorage.setItem('crm-side-mini', mini ? '1' : '0'); } catch {}
  }, [mini]);
  const initials = (me.full_name || me.email || '?').split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();

  return (
    // Ақ кең мәзір: логотип, иконка + жазу, белсендісі — көк блок
    <aside className="fixed inset-y-0 left-0 z-40 flex w-[var(--side-w)] flex-col border-r border-amo-border bg-amo-panel text-amo-muted transition-[width]">
      <div className={clsx('flex h-16 shrink-0 items-center gap-2.5', mini ? 'justify-center' : 'px-5')}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amo-blue text-[15px] font-extrabold text-white shadow-md shadow-amo-blue/30">
          {(refsName(tenantName) || 'S')[0]}
        </span>
        {!mini && <span className="truncate text-[19px] font-bold tracking-tight text-amo-text">{tenantName || 'CRM'}</span>}
      </div>
      <nav className={clsx('no-scrollbar flex flex-1 flex-col gap-1 overflow-y-auto pb-3 pt-2', mini ? 'items-center px-2' : 'px-3')}>
        {NAV.filter((n) => (n.key === 'records' ? me.role === 'admin' || me.role === 'rop' : menu.includes(n.key)) && (n.key !== 'stats' || can('analytics'))).map(({ key, href, label, Icon, match }) => {
          const active = (match ?? [href]).some((m) => path.startsWith(m));
          const count = key === 'imbox' ? imboxCount : 0;
          return (
            <Link
              key={key}
              href={href}
              title={mini ? label : undefined}
              className={clsx(
                'relative flex items-center gap-3 rounded-lg text-[14.5px] font-medium transition',
                mini ? 'h-11 w-11 justify-center' : 'h-11 px-3.5',
                active ? 'bg-amo-blue text-white shadow-md shadow-amo-blue/25' : 'hover:bg-amo-blue/[0.07] hover:text-amo-text',
              )}
            >
              <span className="relative shrink-0">
                <Icon size={21} />
                {mini && badge(count)}
              </span>
              {!mini && <span className="flex-1 truncate">{label}</span>}
              {!mini && count > 0 && (
                <span className={clsx('min-w-[22px] rounded-full px-1.5 text-center text-[11px] font-bold leading-[20px]', active ? 'bg-white/25 text-white' : 'bg-rose-500 text-white')}>
                  {count > 999 ? '999+' : count}
                </span>
              )}
            </Link>
          );
        })}
      </nav>
      <div className={clsx('shrink-0 border-t border-amo-border py-3', mini ? 'flex flex-col items-center gap-1.5 px-2' : 'px-3')}>
        <div className={clsx('flex items-center', mini ? 'flex-col gap-1.5' : 'gap-1')}>
          <div className="relative">
            <button onClick={() => setNotifOpen((o) => !o)} title="Уведомления" className={clsx('relative flex h-10 w-10 items-center justify-center rounded-lg transition hover:bg-amo-blue/[0.07] hover:text-amo-text', notifOpen && 'bg-amo-blue/10 text-amo-blue')}>
              <span className="relative">
                <IconBell size={21} />
                {badge(unread)}
              </span>
            </button>
            {notifOpen && (
              <div className="modal-pop fixed bottom-3 left-[calc(var(--side-w)+8px)] z-50 max-h-[80vh] w-96 overflow-y-auto border border-amo-border bg-white text-amo-text shadow-2xl">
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
          <button onClick={() => setMini((m) => !m)} title={mini ? 'Развернуть меню' : 'Свернуть меню'} className="flex h-10 w-10 items-center justify-center rounded-lg text-[18px] transition hover:bg-amo-blue/[0.07] hover:text-amo-text">
            {mini ? '»' : '«'}
          </button>
        </div>
        <div className="relative mt-1.5">
          <button ref={accBtn} onClick={() => setAccOpen((o) => !o)} title={me.full_name} className={clsx('flex w-full items-center gap-2.5 rounded-lg text-left transition hover:bg-amo-blue/[0.07]', mini ? 'justify-center p-1' : 'px-2 py-2', accOpen && 'bg-amo-blue/[0.07]')}>
            {me.avatar_url ? (
              <img src={me.avatar_url} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-amo-blue text-xs font-bold text-white">{initials}</span>
            )}
            {!mini && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold text-amo-text">{me.full_name}</span>
                <span className="block truncate text-[11.5px]">{me.email}</span>
              </span>
            )}
          </button>
          {accOpen && (
            <div ref={accRef} className="modal-pop fixed bottom-3 left-[calc(var(--side-w)+8px)] z-50 w-[272px] overflow-hidden border border-amo-border bg-white text-amo-text shadow-2xl">
              <Link href="/profile" onClick={() => setAccOpen(false)} className="flex items-center gap-3 px-4 py-3.5 transition hover:bg-gray-50">
                {me.avatar_url ? (
                  <img src={me.avatar_url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                ) : (
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-amo-blue text-sm font-bold text-white">{initials}</span>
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
      </div>
    </aside>
  );
}

const refsName = (s: string) => s.trim();
