/* eslint-disable @typescript-eslint/no-explicit-any */
import { timingSafeEqual } from 'crypto';
import { sbAdmin } from '@/lib/supabase/admin';
import { tgApi, tgHookSecret, tgLoad } from '@/lib/server/tg';

const APP = () => `${(process.env.NEXT_PUBLIC_APP_URL || 'https://ucrm.kz').replace(/\/$/, '')}/tg`;
const openBtn = { inline_keyboard: [[{ text: '📱 Открыть uCRM', web_app: { url: APP() } }]] };

/** @ucrmkz_bot вебхугы: /start <код> — қызметкерді байланыстыру; қалғаны — Mini App ашу батырмасы */
export async function POST(req: Request) {
  await tgLoad();
  const sec = tgHookSecret();
  const got = req.headers.get('x-telegram-bot-api-secret-token') ?? '';
  if (!sec || got.length !== sec.length || !timingSafeEqual(Buffer.from(got), Buffer.from(sec))) return new Response('forbidden', { status: 403 });
  const u = await req.json().catch(() => null);
  const msg = u?.message;
  const chatId = msg?.chat?.id;
  const from = msg?.from;
  if (!chatId || !from || msg.chat.type !== 'private') return new Response('ok');
  const text = String(msg.text ?? '');
  const admin = sbAdmin();
  try {
    const m = text.match(/^\/start\s+([\w-]{8,})/);
    if (m) {
      const { data: link } = await admin.from('tg_link_codes').select('*').eq('code', m[1]).maybeSingle();
      if (!link || new Date(link.expires_at).getTime() < Date.now()) {
        await tgApi('sendMessage', { chat_id: chatId, text: 'Ссылка устарела. Откройте uCRM → Профиль → «Подключить Telegram» и нажмите ещё раз.' });
        return new Response('ok');
      }
      await admin.from('tg_link_codes').delete().eq('code', m[1]);
      await admin.from('profiles').update({ telegram_id: null }).eq('telegram_id', from.id);
      await admin.from('profiles').update({ telegram_id: from.id }).eq('id', link.user_id);
      const { data: p } = await admin.from('profiles').select('full_name').eq('id', link.user_id).maybeSingle();
      await tgApi('sendMessage', { chat_id: chatId, text: `✅ Готово${p?.full_name ? ', ' + p.full_name : ''}! Telegram подключён к uCRM.\nОткройте приложение кнопкой ниже или через меню «uCRM».`, reply_markup: openBtn });
      return new Response('ok');
    }
    const { data: p } = await admin.from('profiles').select('id').eq('telegram_id', from.id).maybeSingle();
    await tgApi('sendMessage', {
      chat_id: chatId,
      text: p ? 'uCRM всегда под рукой 👇' : 'Чтобы пользоваться uCRM в Telegram, откройте CRM в браузере → Профиль → «Подключить Telegram».',
      ...(p ? { reply_markup: openBtn } : {}),
    });
  } catch { /* Telegram қатесі вебхукты бұзбайды */ }
  return new Response('ok');
}
