'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { amoConfirm } from '@/lib/confirm';
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import type { Channel, SalesbotStep } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { Button, Card, Checkbox, Field, Input, Modal, Select, Tabs, Textarea, useToast } from '../ui';

const KINDS: [Channel['kind'], string][] = [
  ['whatsapp_cloud', 'WhatsApp (Cloud API / WABA)'],
  ['telegram_bot', 'Telegram бот'],
  ['web_chat', 'Онлайн-чат / форма на сайте'],
  ['custom', 'Свой канал (API)'],
];

const STEP_TYPES: [SalesbotStep['type'], string][] = [
  ['send_message', 'Отправить сообщение'],
  ['wait', 'Пауза'],
  ['change_stage', 'Сменить этап'],
  ['create_task', 'Создать задачу'],
  ['add_tag', 'Добавить тег'],
  ['change_responsible', 'Сменить ответственного'],
  ['close_conversation', 'Закрыть беседу'],
  ['webhook', 'Отправить webhook'],
];

export function CommunicationsSettings() {
  const refs = useRefs();
  const { toast, toastNode } = useToast();
  const [tab, setTab] = useState('channels');
  const [channels, setChannels] = useState<Channel[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [bots, setBots] = useState<any[]>([]);
  const [ch, setCh] = useState<Partial<Channel> | null>(null);
  const [tpl, setTpl] = useState<any>(null);
  const [bot, setBot] = useState<any>(null);
  const base = typeof window !== 'undefined' ? window.location.origin : '';

  const load = useCallback(async () => {
    const supabase = sb();
    const [a, b, c] = await Promise.all([
      supabase.from('channels').select('*').order('id'),
      supabase.from('reply_templates').select('*').order('id'),
      supabase.from('salesbots').select('*').order('id'),
    ]);
    setChannels(a.data ?? []);
    setTemplates(b.data ?? []);
    setBots(c.data ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function saveChannel() {
    const row: any = { ...ch };
    if (row.kind === 'whatsapp_cloud' && !row.config?.verify_token) row.config = { ...row.config, verify_token: crypto.randomUUID() };
    if (row.kind === 'web_chat' && !row.config?.public_key) row.config = { ...row.config, public_key: crypto.randomUUID() };
    const { data, error } = row.id ? await sb().from('channels').update(row).eq('id', row.id).select().single() : await sb().from('channels').insert(row).select().single();
    if (error) return toast(error.message, true);
    if (row.kind === 'telegram_bot' && row.config?.bot_token) {
      const r = await fetch('/api/admin/telegram-webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel_id: data.id }) });
      const j = await r.json();
      toast(j.ok ? 'Telegram webhook установлен' : 'Telegram: ' + (j.description ?? j.error), !j.ok);
    }
    setCh(null);
    load();
  }
  async function delChannel(id: number) {
    if (!(await amoConfirm('Отключить канал?'))) return;
    await sb().from('channels').delete().eq('id', id);
    setCh(null);
    load();
  }
  async function saveTpl() {
    const { error } = tpl.id ? await sb().from('reply_templates').update(tpl).eq('id', tpl.id) : await sb().from('reply_templates').insert(tpl);
    if (error) return toast(error.message, true);
    setTpl(null);
    load();
  }
  async function saveBot() {
    const { error } = bot.id ? await sb().from('salesbots').update(bot).eq('id', bot.id) : await sb().from('salesbots').insert(bot);
    if (error) return toast(error.message, true);
    setBot(null);
    load();
  }

  const webhookUrl = (c: Partial<Channel>) =>
    c.kind === 'whatsapp_cloud' ? `${base}/api/webhooks/whatsapp/${c.id}` : c.kind === 'telegram_bot' ? `${base}/api/webhooks/telegram/${c.id}` : `${base}/api/webhooks/chat/${c.id}`;

  const setStep = (i: number, s: any) => setBot({ ...bot, steps: bot.steps.map((x: any, j: number) => (j === i ? s : x)) });

  return (
    <SettingsShell title="Чаты и мессенджеры">
      <AdminOnly>
        <Tabs tabs={[['channels', 'Каналы'], ['templates', 'Шаблоны ответов'], ['bots', 'Список ботов']]} value={tab} onChange={setTab} />
        {tab === 'channels' && (
          <Card title="Подключенные каналы" actions={<Button variant="primary" onClick={() => setCh({ kind: 'whatsapp_cloud', name: '', config: {}, is_active: true })}>+ Подключить</Button>}>
            <p className="mb-3 text-sm text-amo-muted">Все входящие сообщения сохраняются в Supabase (беседы, сообщения, файлы) и создают сделку в выбранной воронке («Неразобранное» или первый этап).</p>
            {channels.map((c) => (
              <div key={c.id} className="flex items-center justify-between border-b py-3">
                <div>
                  <div className="font-semibold">{c.name}</div>
                  <div className="text-xs text-amo-muted">{KINDS.find(([k]) => k === c.kind)?.[1]} · Webhook: <code>{webhookUrl(c)}</code></div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={c.is_active ? 'text-lime-600' : 'text-amo-muted'}>{c.is_active ? 'Активен' : 'Выключен'}</span>
                  <Button onClick={() => setCh({ ...c })}>Настроить</Button>
                </div>
              </div>
            ))}
            {channels.length === 0 && <div className="py-6 text-center text-amo-muted">Нет подключенных каналов</div>}
          </Card>
        )}
        {tab === 'templates' && (
          <Card title="Шаблоны ответов" actions={<Button variant="primary" onClick={() => setTpl({ name: '', body: '', is_active: true })}>+ Добавить шаблон</Button>}>
            <table className="amo-table">
              <thead><tr><th>Название</th><th>Статус</th><th>Тип шаблона</th><th>Текст ответа</th></tr></thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id} className="cursor-pointer" onClick={() => setTpl({ ...t })}>
                    <td className="text-amo-link">{t.name}</td><td>{t.is_active ? 'Активен' : 'Выключен'}</td><td>{t.kind}</td><td className="max-w-md truncate">{t.body}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
        {tab === 'bots' && (
          <Card title="Список ботов (Salesbot)" actions={<Button variant="primary" onClick={() => setBot({ name: '', steps: [{ type: 'send_message', text: '' }], is_active: true })}>+ Создать бота</Button>}>
            <p className="mb-3 text-sm text-amo-muted">Ботов можно запускать из триггеров воронки и командой «/имя бота» в чате.</p>
            {bots.map((b) => (
              <div key={b.id} className="flex items-center justify-between border-b py-2">
                <button className="text-amo-link" onClick={() => setBot({ ...b })}>{b.name}</button>
                <span className="text-xs text-amo-muted">{b.steps.length} шагов · {b.is_active ? 'активен' : 'выключен'}</span>
              </div>
            ))}
          </Card>
        )}
      </AdminOnly>

      <Modal open={!!ch} onClose={() => setCh(null)} title="Канал" width={640}>
        {ch && (
          <div className="space-y-3">
            <Field label="Тип"><Select value={ch.kind} onChange={(e) => setCh({ ...ch, kind: e.target.value as Channel['kind'] })} options={KINDS} /></Field>
            <Field label="Название"><Input value={ch.name ?? ''} onChange={(e) => setCh({ ...ch, name: e.target.value })} /></Field>
            <Field label="Воронка для новых сделок">
              <Select value={ch.pipeline_id ?? ''} onChange={(e) => setCh({ ...ch, pipeline_id: e.target.value ? Number(e.target.value) : null })} placeholder="Основная" options={refs.pipelines.map((p) => [p.id, p.name])} />
            </Field>
            {ch.kind === 'whatsapp_cloud' && (
              <>
                <Field label="Phone number ID (Meta)"><Input value={ch.config?.phone_number_id ?? ''} onChange={(e) => setCh({ ...ch, config: { ...ch.config, phone_number_id: e.target.value } })} /></Field>
                <Field label="Access token (постоянный)"><Input type="password" value={ch.config?.access_token ?? ''} onChange={(e) => setCh({ ...ch, config: { ...ch.config, access_token: e.target.value } })} /></Field>
                <Field label="App secret (для проверки подписи, необязательно)"><Input type="password" value={ch.config?.app_secret ?? ''} onChange={(e) => setCh({ ...ch, config: { ...ch.config, app_secret: e.target.value } })} /></Field>
                {ch.id && (
                  <div className="rounded bg-gray-50 p-3 text-xs">
                    В Meta Developers → WhatsApp → Configuration укажите<br />
                    Callback URL: <code>{webhookUrl(ch)}</code><br />
                    Verify token: <code>{ch.config?.verify_token}</code>
                  </div>
                )}
              </>
            )}
            {ch.kind === 'telegram_bot' && (
              <Field label="Bot token (@BotFather)"><Input type="password" value={ch.config?.bot_token ?? ''} onChange={(e) => setCh({ ...ch, config: { ...ch.config, bot_token: e.target.value } })} /></Field>
            )}
            {(ch.kind === 'web_chat' || ch.kind === 'custom') && ch.id && (
              <div className="rounded bg-gray-50 p-3 text-xs">
                POST <code>{webhookUrl(ch)}</code><br />
                JSON: {'{ "key": "' + (ch.config?.public_key ?? '…') + '", "chat_id": "visitor-1", "name": "Имя", "phone": "7700…", "text": "Сообщение" }'}
                <br />Ответы менеджера: GET <code>{webhookUrl(ch)}?key=…&chat_id=visitor-1</code>
              </div>
            )}
            <Checkbox label="Активен" checked={ch.is_active ?? true} onChange={(e) => setCh({ ...ch, is_active: e.target.checked })} />
            <div className="flex gap-2">
              <Button variant="primary" onClick={saveChannel}>Сохранить</Button>
              {ch.id && <Button variant="ghost" className="ml-auto text-red-500" onClick={() => delChannel(ch.id!)}>Отключить</Button>}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!tpl} onClose={() => setTpl(null)} title="Шаблон ответа">
        {tpl && (
          <div className="space-y-3">
            <Input placeholder="Название" value={tpl.name} onChange={(e) => setTpl({ ...tpl, name: e.target.value })} />
            <Textarea rows={5} placeholder="Текст. Можно использовать {{contact.name}}, {{lead.name}}, {{user.name}}" value={tpl.body} onChange={(e) => setTpl({ ...tpl, body: e.target.value })} />
            <Checkbox label="Активен" checked={tpl.is_active} onChange={(e) => setTpl({ ...tpl, is_active: e.target.checked })} />
            <div className="flex gap-2">
              <Button variant="primary" onClick={saveTpl}>Сохранить</Button>
              {tpl.id && <Button variant="ghost" className="ml-auto text-red-500" onClick={async () => { await sb().from('reply_templates').delete().eq('id', tpl.id); setTpl(null); load(); }}>Удалить</Button>}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!bot} onClose={() => setBot(null)} title="Salesbot" width={720}>
        {bot && (
          <div className="space-y-3">
            <Input placeholder="Название бота" value={bot.name} onChange={(e) => setBot({ ...bot, name: e.target.value })} />
            {bot.steps.map((s: any, i: number) => (
              <div key={i} className="rounded border p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="text-xs text-amo-muted">Шаг {i + 1}</span>
                  <Select className="w-60" value={s.type} onChange={(e) => setStep(i, { type: e.target.value })} options={STEP_TYPES} />
                  <button className="ml-auto text-red-500" onClick={() => setBot({ ...bot, steps: bot.steps.filter((_: any, j: number) => j !== i) })}>×</button>
                </div>
                {s.type === 'send_message' && <Textarea rows={2} value={s.text ?? ''} onChange={(e) => setStep(i, { ...s, text: e.target.value })} placeholder="Текст сообщения" />}
                {s.type === 'wait' && <Input type="number" placeholder="Минут" value={s.minutes ?? ''} onChange={(e) => setStep(i, { ...s, minutes: Number(e.target.value) })} />}
                {s.type === 'change_stage' && <Select value={s.stage_id ?? ''} onChange={(e) => setStep(i, { ...s, stage_id: Number(e.target.value) })} placeholder="Этап" options={refs.stages.map((x) => [x.id, `${refs.pipeline(x.pipeline_id)?.name} → ${x.name}`])} />}
                {s.type === 'create_task' && (
                  <div className="grid grid-cols-3 gap-2">
                    <Input placeholder="Текст" value={s.text ?? ''} onChange={(e) => setStep(i, { ...s, text: e.target.value })} />
                    <Select value={s.type_id ?? ''} onChange={(e) => setStep(i, { ...s, type_id: Number(e.target.value) })} options={refs.taskTypes.map((t) => [t.id, t.name])} />
                    <Input type="number" placeholder="Срок, мин" value={s.due_minutes ?? 60} onChange={(e) => setStep(i, { ...s, due_minutes: Number(e.target.value) })} />
                  </div>
                )}
                {s.type === 'add_tag' && <Input placeholder="Тег" value={s.tag ?? ''} onChange={(e) => setStep(i, { ...s, tag: e.target.value })} />}
                {s.type === 'change_responsible' && <Select value={s.user_id ?? ''} onChange={(e) => setStep(i, { ...s, user_id: e.target.value })} options={refs.profiles.map((u) => [u.id, u.full_name])} />}
                {s.type === 'webhook' && <Input placeholder="https://..." value={s.url ?? ''} onChange={(e) => setStep(i, { ...s, url: e.target.value })} />}
              </div>
            ))}
            <Button onClick={() => setBot({ ...bot, steps: [...bot.steps, { type: 'send_message', text: '' }] })}>+ Шаг</Button>
            <Checkbox label="Активен" checked={bot.is_active} onChange={(e) => setBot({ ...bot, is_active: e.target.checked })} />
            <div className="flex gap-2">
              <Button variant="primary" disabled={!bot.name} onClick={saveBot}>Сохранить</Button>
              {bot.id && <Button variant="ghost" className="ml-auto text-red-500" onClick={async () => { await sb().from('salesbots').delete().eq('id', bot.id); setBot(null); load(); }}>Удалить</Button>}
            </div>
          </div>
        )}
      </Modal>
      {toastNode}
    </SettingsShell>
  );
}
