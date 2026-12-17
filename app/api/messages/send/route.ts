import { currentUser, json } from '@/lib/server/auth';
import { sendToConversation } from '@/lib/server/channels';
import { sbAdmin } from '@/lib/supabase/admin';

/** Менеджер чатқа жазады. «/Бот атауы» — Salesbot іске қосады. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return json({ error: 'Не авторизован' }, 401);
  const { conversation_id, text, attachments } = await req.json();
  if (!conversation_id || (!text && !attachments?.length)) return json({ error: 'Пустое сообщение' }, 400);

  if (typeof text === 'string' && text.startsWith('/')) {
    const admin = sbAdmin();
    const name = text.slice(1).trim();
    const { data: bot } = await admin.from('salesbots').select('id').ilike('name', name).eq('is_active', true).maybeSingle();
    if (bot) {
      const { data: conv } = await admin.from('conversations').select('lead_id').eq('id', conversation_id).single();
      if (!conv?.lead_id) return json({ error: 'У беседы нет сделки' }, 400);
      await admin.from('automation_jobs').insert({ salesbot_id: bot.id, lead_id: conv.lead_id });
      const { runPendingJobs } = await import('@/lib/server/automation');
      await runPendingJobs(10);
      return json({ ok: true, salesbot: true });
    }
  }

  const res = await sendToConversation(Number(conversation_id), text ?? '', { id: user.id, name: user.full_name }, attachments ?? []);
  if (!res.ok) return json({ error: res.error }, 502);
  return json(res);
}
