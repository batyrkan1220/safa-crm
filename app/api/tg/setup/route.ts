import { currentUser, json } from '@/lib/server/auth';
import { sbServer } from '@/lib/supabase/server';
import { sbAdmin } from '@/lib/supabase/admin';
import { tgApi, tgBotName, tgHookSecret, tgLoad, tgToken } from '@/lib/server/tg';

/**
 * Платформа әкімшісі: ботты баптау. body.token берілсе — getMe арқылы тексеріп серверде сақтаймыз
 * (system_state, тек service-role оқиды), сосын вебхук, мәзір батырмасы (Mini App), командалар.
 */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return json({ error: 'Войдите' }, 401);
  const { data: isPa } = await (await sbServer()).rpc('is_platform_admin');
  if (!isPa) return json({ error: 'Только для администратора платформы' }, 403);
  const body = await req.json().catch(() => ({}));
  const newToken = String(body?.token ?? '').trim();
  if (newToken) {
    if (!/^\d{6,}:[\w-]{30,}$/.test(newToken)) return json({ error: 'Неверный формат токена (пример: 123456789:AA…)' }, 400);
    const r = await fetch(`https://api.telegram.org/bot${newToken}/getMe`).then((x) => x.json()).catch(() => null);
    if (!r?.ok) return json({ error: 'Telegram не принял токен — проверьте его в @BotFather' }, 400);
    await sbAdmin().from('system_state').upsert({ key: 'tg_bot', value: { token: newToken, username: r.result?.username ?? '' } });
  }
  await tgLoad(true);
  if (!tgToken()) return json({ error: 'Вставьте токен бота' }, 400);
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://ucrm.kz').replace(/\/$/, '');
  try {
    await tgApi('setWebhook', { url: `${base}/api/tg/webhook`, secret_token: tgHookSecret(), allowed_updates: ['message'], drop_pending_updates: true });
    await tgApi('setChatMenuButton', { menu_button: { type: 'web_app', text: 'uCRM', web_app: { url: `${base}/tg` } } });
    await tgApi('setMyCommands', { commands: [{ command: 'start', description: 'Открыть uCRM' }] });
    await tgApi('setMyDescription', { description: 'uCRM в Telegram: сделки, звонки клиентам в один тап, задачи и примечания — с телефона.' }).catch(() => null);
  } catch (e: unknown) {
    return json({ error: e instanceof Error ? e.message : 'Ошибка Telegram' }, 502);
  }
  return json({ ok: true, bot: tgBotName() });
}

/** Күйі: бот бапталған ба (токенді көрсетпейміз) */
export async function GET() {
  const me = await currentUser();
  if (!me) return json({ error: 'Войдите' }, 401);
  await tgLoad(true);
  return json({ configured: !!tgToken(), bot: tgBotName() });
}
