import { currentUser, json } from '@/lib/server/auth';
import { sbServer } from '@/lib/supabase/server';
import { tgApi, tgBotName, tgHookSecret, tgToken } from '@/lib/server/tg';

/** Платформа әкімшісі: ботты баптау — вебхук, мәзір батырмасы (Mini App), командалар */
export async function POST() {
  const me = await currentUser();
  if (!me) return json({ error: 'Войдите' }, 401);
  const { data: isPa } = await (await sbServer()).rpc('is_platform_admin');
  if (!isPa) return json({ error: 'Только для администратора платформы' }, 403);
  if (!tgToken()) return json({ error: 'TELEGRAM_BOT_TOKEN не задан на сервере' }, 400);
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://ucrm.kz').replace(/\/$/, '');
  await tgApi('setWebhook', { url: `${base}/api/tg/webhook`, secret_token: tgHookSecret(), allowed_updates: ['message'], drop_pending_updates: true });
  await tgApi('setChatMenuButton', { menu_button: { type: 'web_app', text: 'uCRM', web_app: { url: `${base}/tg` } } });
  await tgApi('setMyCommands', { commands: [{ command: 'start', description: 'Открыть uCRM' }] });
  await tgApi('setMyDescription', { description: 'uCRM в Telegram: сделки, звонки клиентам в один тап, задачи и примечания — с телефона.' }).catch(() => null);
  return json({ ok: true, bot: tgBotName() });
}
