import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/supabase/server';
import { loadRefs } from '@/lib/refs';
import { RefsProvider } from '@/components/RefsProvider';
import { Sidebar } from '@/components/Sidebar';

export const dynamic = 'force-dynamic';

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const { supabase, user } = await requireUser();
  if (!user) redirect('/login');
  const refs = await loadRefs(supabase, user.id);
  if (!refs.me.is_active) redirect('/login?blocked=1');

  const [{ data: menuRow }, imbox, tasks] = await Promise.all([
    supabase.from('left_menu_settings').select('items').eq('role', refs.me.role).maybeSingle(),
    supabase.from('conversations').select('id', { count: 'exact', head: true }).eq('needs_reply', true).eq('is_closed', false),
    supabase
      .from('tasks')
      .select('id', { count: 'exact', head: true })
      .eq('responsible_id', user.id)
      .eq('is_completed', false)
      .is('deleted_at', null)
      .lt('due_at', new Date().toISOString()),
  ]);
  const menu: string[] = menuRow?.items ?? ['dashboard', 'leads', 'imbox', 'tasks', 'lists', 'stats', 'settings'];
  if (refs.me.role === 'admin' && !menu.includes('settings')) menu.push('settings');

  return (
    <RefsProvider value={refs}>
      <Sidebar menu={menu} counters={{ imbox: imbox.count ?? 0, tasks: tasks.count ?? 0 }} />
      <main className="ml-[65px] min-h-screen">{children}</main>
    </RefsProvider>
  );
}
