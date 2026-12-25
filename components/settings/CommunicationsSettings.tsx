'use client';
import { ok } from '@/lib/db';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { amoConfirm } from '@/lib/confirm';
import { useCallback, useEffect, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { editable } from '@/lib/crud';
import type { Channel } from '@/lib/types';
import Link from 'next/link';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { MessengerIcon } from '../MessengerIcon';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { Button, Card, Checkbox, Field, Input, Modal, Select, Tabs, Textarea, useToast } from '../ui';

const KINDS: [Channel['kind'], string][] = [
  ['wazzup', 'Wazzup (WhatsApp, Telegram, Instagram, VK, Avito, MAX)'],
  ['green_api', 'WhatsApp (Green API)'],
  ['whatsapp_cloud', 'WhatsApp (Cloud API / WABA)'],
  ['telegram_bot', 'Telegram бот'],
  ['web_chat', 'Онлайн-чат / форма на сайте'],
  ['custom', 'Свой канал (API)'],
];

const WZ_STATE: Record<string, [string, string]> = {
  active: ['Активен', 'text-lime-500'], qr: ['Нужно отсканировать QR', 'text-amber-400'], phoneUnavailable: ['Нет связи с телефоном', 'text-amber-400'],
  openElsewhere: ['Открыт в другом месте', 'text-amber-400'], notEnoughMoney: ['Не оплачен', 'text-red-400'], unauthorized: ['Не авторизован', 'text-red-400'],
  disabled: ['Выключен', 'text-amo-muted'],
};
const GA_STATE: Record<string, [string, string]> = {
  authorized: ['Подключён', 'text-lime-500'], notAuthorized: ['Нужно отсканировать QR', 'text-amber-400'], starting: ['Запускается…', 'text-amber-400'],
  blocked: ['Номер заблокирован WhatsApp', 'text-red-400'], yellowCard: ['Ограничен WhatsApp (жёлтая карточка)', 'text-red-400'], sleepMode: ['Телефон не в сети', 'text-amber-400'],
};
const WZ_TRANSPORT: Record<string, string> = { whatsapp: 'WhatsApp', wapi: 'WhatsApp (WABA)', telegram: 'Telegram', tgapi: 'Telegram', instagram: 'Instagram', vk: 'ВКонтакте', avito: 'Авито', viber: 'Viber', max: 'MAX' };

export function CommunicationsSettings() {
  const refs = useRefs();
  /** Воронка этаптары (бос болса — негізгі воронка); жабық этаптарсыз */
  const stagesOf = (pid?: number | null) => {
    const p = pid ?? refs.pipelines.find((x: any) => x.is_main)?.id ?? refs.pipelines[0]?.id;
    return refs.stages.filter((st: any) => st.pipeline_id === p && st.kind === 'open');
  };
  const { toast, toastNode } = useToast();
  const [tab, setTab] = useState('channels');
  const [channels, setChannels] = useState<Channel[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [ch, setCh] = useState<Partial<Channel> | null>(null);
  const [tpl, setTpl] = useState<any>(null);
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  const [qrFor, setQrFor] = useState<number | null>(null);
  // Серіктес режимі: WhatsApp нөмірін бір батырмамен (кілтсіз) қосу
  const [gaPartner, setGaPartner] = useState(false);
  const [gaCreating, setGaCreating] = useState(false);
  useEffect(() => { fetch('/api/admin/greenapi').then((r) => r.json()).then((j) => setGaPartner(!!j.partner)).catch(() => {}); }, []);
  async function gaAutoConnect() {
    setGaCreating(true);
    try {
      const r = await fetch('/api/admin/greenapi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'create', name: 'WhatsApp' }) });
      const j = await r.json().catch(() => ({ error: 'Нет ответа сервера' }));
      if (!j.ok) return toast(j.error || 'Ошибка', true);
      await load();
      setQrFor(j.channel_id);
    } finally {
      setGaCreating(false);
    }
  }

  const load = useCallback(async () => {
    const supabase = sb();
    const [a, b] = await Promise.all([
      supabase.rpc('admin_channels'),
      supabase.from('reply_templates').select('*').order('id'),
    ]);
    setChannels(a.data ?? []);
    setTemplates(b.data ?? []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function saveChannel() {
    const row: any = { ...ch };
    if (row.kind === 'whatsapp_cloud' && !row.config?.verify_token) row.config = { ...row.config, verify_token: crypto.randomUUID() };
    if (row.kind === 'web_chat' && !row.config?.public_key) row.config = { ...row.config, public_key: crypto.randomUUID() };
    // id / created_at — жүйелік бағандар, оларды жібермейміз («column id can only be updated to DEFAULT»)
    const { id: rowId, created_at: _c, ...fields } = row;
    void _c;
    const { data, error } = rowId ? await sb().from('channels').update(fields).eq('id', rowId).select('id').single() : await sb().from('channels').insert(fields).select('id').single();
    if (error) return toast(error.message, true);
    if (row.kind === 'wazzup' && row.config?.api_key) {
      const r = await fetch('/api/admin/wazzup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel_id: data.id }) });
      const j = await r.json();
      toast(j.ok ? `Wazzup подключен: каналов — ${j.channels.length}` : 'Wazzup: ' + j.error, !j.ok);
    }
    if (row.kind === 'green_api' && row.config?.id_instance && row.config?.api_token) {
      const r = await fetch('/api/admin/greenapi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel_id: data.id, action: 'connect' }) });
      const j = await r.json().catch(() => ({ error: 'Нет ответа сервера' }));
      if (!j.ok) toast('Green API: ' + j.error, true);
      else if (j.state === 'authorized') toast(`Green API подключён${j.phone ? ': +' + j.phone : ''}`);
      else {
        toast('Green API: ключ принят. Отсканируйте QR-код');
        setQrFor(data.id);
      }
    }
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
    const c = channels.find((x) => x.id === id);
    if (c?.kind === 'green_api' && (c.config as any)?.managed) {
      const r = await fetch('/api/admin/greenapi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel_id: id, action: 'delete' }) });
      const j = await r.json().catch(() => ({}));
      if (!j.ok) return toast(j.error || 'Не удалось отключить', true);
      setCh(null);
      return load();
    }
    await ok(sb().from('channels').delete().eq('id', id));
    setCh(null);
    load();
  }
  async function saveTpl() {
    const { error } = tpl.id ? await sb().from('reply_templates').update(editable(tpl)).eq('id', tpl.id) : await sb().from('reply_templates').insert(editable(tpl));
    if (error) return toast(error.message, true);
    setTpl(null);
    load();
  }

  const webhookUrl = (c: Partial<Channel>) =>
    c.kind === 'wazzup' ? `${base}/api/webhooks/wazzup/${c.id}` : c.kind === 'whatsapp_cloud' ? `${base}/api/webhooks/whatsapp/${c.id}` : c.kind === 'telegram_bot' ? `${base}/api/webhooks/telegram/${c.id}` : `${base}/api/webhooks/chat/${c.id}`;


  return (
    <SettingsShell title="Чаты и мессенджеры">
      <AdminOnly>
        <Tabs tabs={[['channels', 'Каналы'], ['templates', 'Шаблоны ответов'], ['bots', 'Список ботов']]} value={tab} onChange={setTab} />
        {tab === 'channels' && (
          <Card title="Подключенные каналы" actions={<div className="flex gap-2">
            {gaPartner && <Button variant="primary" disabled={gaCreating} onClick={gaAutoConnect}>{gaCreating ? 'Создаём…' : '+ WhatsApp по QR-коду'}</Button>}
            <Button variant={gaPartner ? 'ghost' : 'primary'} onClick={() => setCh({ kind: 'wazzup', name: 'Wazzup', config: {}, is_active: true })}>+ Подключить</Button>
          </div>}>
            <p className="mb-3 text-sm text-amo-muted">Все входящие сообщения сохраняются в Supabase (беседы, сообщения, файлы) и создают сделку в выбранной воронке («Неразобранное» или первый этап).</p>
            {channels.map((c) => (
              <div key={c.id} className="flex items-center justify-between border-b py-3">
                <div>
                  <div className="font-semibold">{c.name}</div>
                  <div className="text-xs text-amo-muted">{KINDS.find(([k]) => k === c.kind)?.[1]}{c.kind !== 'wazzup' && c.kind !== 'green_api' && <> · Webhook: <code>{webhookUrl(c)}</code></>}</div>
                  {c.kind === 'green_api' && (
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                      <span>{(c.config as any)?.phone ? '+' + (c.config as any).phone : `Инстанс ${(c.config as any)?.id_instance ?? ''}`}</span>
                      <span className={(GA_STATE[(c.config as any)?.state] ?? ['', 'text-amo-muted'])[1]}>{(GA_STATE[(c.config as any)?.state] ?? [(c.config as any)?.state ?? 'Не проверен'])[0]}</span>
                      {(c.config as any)?.state !== 'authorized' && (
                        <button className="text-amo-link hover:underline" onClick={() => setQrFor(c.id)}>Показать QR-код</button>
                      )}
                      {(c.config as any)?.state === 'authorized' && (
                        <button
                          className="text-amo-link hover:underline"
                          title="Загрузить переписку, которая была до подключения QR (за вчера и сегодня)"
                          onClick={async () => {
                            const r = await fetch('/api/admin/greenapi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel_id: c.id, action: 'history', days: 2 }) });
                            const j = await r.json().catch(() => ({}));
                            toast(j.ok ? 'Загружаем историю переписки — сообщения появятся в «Чатах» в течение пары минут' : j.error || 'Ошибка', !j.ok);
                          }}
                        >
                          Загрузить историю
                        </button>
                      )}
                      {(c.config as any)?.history_done && <span className="text-amo-muted">· история: {(c.config as any).history_done.messages} сообщ. из {(c.config as any).history_done.chats} чатов</span>}
                      <span className="text-amo-muted">→ {((c.config as any)?.responsible_ids ?? []).length ? ((c.config as any).responsible_ids as string[]).map((id) => refs.userName(id)).join(', ') : 'все менеджеры по очереди'}</span>
                    </div>
                  )}
                  {c.kind === 'wazzup' && (
                    <div className="mt-1 space-y-0.5 text-xs">
                      {(((c.config as any)?.wz_channels ?? []) as any[]).map((w: any) => (
                        <div key={w.channelId}>
                          {WZ_TRANSPORT[w.transport] ?? w.transport} · {w.plainId || w.name || w.channelId.slice(0, 8)} ·{' '}
                          <span className={(WZ_STATE[w.state] ?? ['', ''])[1]}>{(WZ_STATE[w.state] ?? [w.state])[0]}</span>
                          <span className="text-amo-muted">
                            {' '}→ {(w.responsible_ids ?? []).length ? (w.responsible_ids as string[]).map((id) => refs.userName(id)).join(', ') : 'все менеджеры по очереди'}
                            {w.pipeline_id ? ` · ${refs.pipeline(w.pipeline_id)?.name ?? ''}` : ''}
                          </span>
                        </div>
                      ))}
                      {!((c.config as any)?.wz_channels ?? []).length && <div className="text-amber-400">Каналы не загружены — откройте «Настроить» и сохраните</div>}
                    </div>
                  )}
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
          <Card title="Список ботов (Salesbot)">
            <p className="mb-3 text-sm text-amo-muted">Боты теперь собираются в визуальном конструкторе: сообщения с кнопками, ожидание ответа, условия, действия.</p>
            <Link href="/settings/salesbot" className="inline-flex rounded-md bg-amo-blue px-4 py-2 text-sm font-semibold text-white">Открыть Salesbot →</Link>
          </Card>
        )}
      </AdminOnly>

      <Modal open={!!ch} onClose={() => setCh(null)} title="Канал" width={640}>
        {ch && (
          <div className="space-y-3">
            <Field label="Тип"><Select
                value={ch.kind}
                onChange={(e) => {
                  const kind = e.target.value as Channel['kind'];
                  // Атауды өзгертпеген болса — жаңа түрдің атауын қоямыз
                  const auto = !ch.id && (!ch.name || KINDS.some(([, l]) => l.split(' (')[0] === ch.name || l === ch.name));
                  const nm = KINDS.find(([k]) => k === kind)?.[1] ?? '';
                  setCh({ ...ch, kind, ...(auto ? { name: kind === 'green_api' ? 'WhatsApp (Green API)' : nm.split(' (')[0] } : {}) });
                }}
                options={KINDS}
              /></Field>
            <Field label="Название"><Input value={ch.name ?? ''} onChange={(e) => setCh({ ...ch, name: e.target.value })} /></Field>
            <Field label="Воронка для новых сделок">
              <Select value={ch.pipeline_id ?? ''} onChange={(e) => setCh({ ...ch, pipeline_id: e.target.value ? Number(e.target.value) : null, config: { ...ch.config, stage_id: null } as any })} placeholder="Основная" options={refs.pipelines.map((p) => [p.id, p.name])} />
            </Field>
            <Field label="Этап для новых сделок">
              <Select
                value={(ch.config as any)?.stage_id ?? ''}
                onChange={(e) => setCh({ ...ch, config: { ...ch.config, stage_id: e.target.value ? Number(e.target.value) : null } as any })}
                placeholder="Первый этап воронки"
                options={stagesOf(ch.pipeline_id).map((s) => [s.id, s.name])}
              />
            </Field>
            {ch.kind === 'wazzup' && (
              <>
                <Field label="Ключ API Wazzup">
                  <Input type="password" autoComplete="off" value={ch.config?.api_key ?? ''} onChange={(e) => setCh({ ...ch, config: { ...ch.config, api_key: e.target.value.trim() } })} placeholder="Вставьте ключ из личного кабинета Wazzup" />
                </Field>
                <div className="rounded bg-gray-50 p-3 text-xs leading-relaxed">
                  Где взять ключ: личный кабинет Wazzup → «Интеграция с CRM» → API → «Подключить» → скопируйте ключ
                  (потом он доступен во вкладке «Дополнительно»).<br />
                  После сохранения CRM сама загрузит список ваших каналов (WhatsApp, Telegram, Instagram и др.) и подключит вебхук —
                  входящие сообщения будут создавать сделки и попадать в «Чаты», а ответы из CRM уйдут клиенту через Wazzup.<br />
                  Ключ виден только администраторам.
                </div>
                {((ch.config as any)?.wz_channels ?? []).length > 0 && (
                  <div className="space-y-2">
                    <div className="text-sm font-semibold">Номера и распределение новых сделок</div>
                    {((ch.config as any).wz_channels as any[]).map((w: any, i: number) => {
                      const setW = (patch: any) =>
                        setCh({ ...ch, config: { ...ch.config, wz_channels: ((ch.config as any).wz_channels as any[]).map((x: any, j: number) => (j === i ? { ...x, ...patch } : x)) } as any });
                      return (
                        <div key={w.channelId} className="rounded border border-amo-border p-3">
                          <div className="mb-2 flex items-center gap-2 text-sm">
                            <MessengerIcon messenger={w.transport === 'wapi' ? 'whatsapp' : w.transport === 'tgapi' ? 'telegram' : w.transport} size={18} />
                            <b>{w.plainId || w.name || w.channelId}</b>
                            <span className="text-amo-muted">{WZ_TRANSPORT[w.transport] ?? w.transport}</span>
                            <span className={'ml-auto text-xs ' + (WZ_STATE[w.state] ?? ['', ''])[1]}>{(WZ_STATE[w.state] ?? [w.state])[0]}</span>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            <div>
                              <div className="mb-1 text-xs text-amo-muted">Ответственные за новых клиентов (по очереди)</div>
                              <MultiSelect
                                placeholder="Все менеджеры по очереди"
                                closeOnSelect
                                options={refs.profiles.filter((p) => p.is_active).map((p) => [p.id, p.full_name] as [string, string])}
                                value={(w.responsible_ids ?? []) as string[]}
                                onChange={(v) => setW({ responsible_ids: v })}
                              />
                            </div>
                            <div>
                              <div className="mb-1 text-xs text-amo-muted">Воронка для новых сделок</div>
                              <Select
                                value={w.pipeline_id ?? ''}
                                onChange={(e) => setW({ pipeline_id: e.target.value ? Number(e.target.value) : null, stage_id: null })}
                                placeholder="Как у канала"
                                options={refs.pipelines.filter((p) => !p.is_archive).map((p) => [p.id, p.name])}
                              />
                            </div>
                            <div className="sm:col-start-2">
                              <div className="mb-1 text-xs text-amo-muted">Этап для новых сделок</div>
                              <Select
                                value={w.stage_id ?? ''}
                                onChange={(e) => setW({ stage_id: e.target.value ? Number(e.target.value) : null })}
                                placeholder="Первый этап воронки"
                                options={stagesOf(w.pipeline_id ?? ch.pipeline_id).map((s) => [s.id, s.name])}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    <div className="text-xs text-amo-muted">
                      Новый клиент, написавший на номер, становится сделкой в выбранном этапе (по умолчанию — в первом этапе воронки). Ответственный назначается по очереди
                      из выбранных менеджеров (сначала те, у кого «Работаю»). Если клиент уже есть в открытой сделке — сообщение попадает в неё,
                      ответственный не меняется.
                    </div>
                  </div>
                )}
              </>
            )}
            {ch.kind === 'green_api' && (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="idInstance">
                    <Input value={ch.config?.id_instance ?? ''} onChange={(e) => setCh({ ...ch, config: { ...ch.config, id_instance: e.target.value.replace(/\D/g, '') } })} placeholder="7105123456" />
                  </Field>
                  <Field label="apiUrl">
                    <Input value={ch.config?.api_url ?? ''} onChange={(e) => setCh({ ...ch, config: { ...ch.config, api_url: e.target.value.trim() } })} placeholder="https://7105.api.greenapi.com" />
                  </Field>
                </div>
                <Field label="apiTokenInstance">
                  <Input type="password" autoComplete="off" value={ch.config?.api_token ?? ''} onChange={(e) => setCh({ ...ch, config: { ...ch.config, api_token: e.target.value.trim() } })} placeholder="Вставьте токен инстанса" />
                </Field>
                <div>
                  <div className="mb-1 text-xs text-amo-muted">Ответственные за новых клиентов (по очереди)</div>
                  <MultiSelect
                    placeholder="Все менеджеры по очереди"
                    options={refs.profiles.filter((p) => p.is_active).map((p) => [p.id, p.full_name] as [string, string])}
                    value={((ch.config as any)?.responsible_ids ?? []) as string[]}
                    onChange={(v) => setCh({ ...ch, config: { ...ch.config, responsible_ids: v } as any })}
                  />
                </div>
                <div className="rounded bg-gray-50 p-3 text-xs leading-relaxed">
                  Где взять: <a className="text-amo-link" href="https://console.green-api.com" target="_blank" rel="noreferrer">console.green-api.com</a> → ваш инстанс →
                  скопируйте <b>apiUrl</b>, <b>idInstance</b> и <b>apiTokenInstance</b>.<br />
                  После сохранения CRM проверит ключ и сама настроит вебхук. Затем отсканируйте QR-код: WhatsApp на телефоне → «Связанные устройства» → «Привязка устройства».
                  Входящие сообщения будут создавать сделки и попадать в «Чаты», ответы из CRM уйдут клиенту.<br />
                  Токен виден только администраторам.
                </div>
                {ch.id && (ch.config as any)?.state !== 'authorized' && (
                  <Button onClick={() => setQrFor(ch.id!)}>Показать QR-код</Button>
                )}
              </>
            )}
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

      {qrFor && <GreenQrModal channelId={qrFor} onClose={() => { setQrFor(null); load(); }} />}
      {toastNode}
    </SettingsShell>
  );
}

/** Green API QR-коды: 4 секунд сайын жаңартады, нөмір қосылғанда өзі жабылады */
function GreenQrModal({ channelId, onClose }: { channelId: number; onClose: () => void }) {
  const [qr, setQr] = useState<string | null>(null);
  const [msg, setMsg] = useState('Загружаем QR-код…');
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await fetch('/api/admin/greenapi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel_id: channelId, action: 'qr' }) });
        const j = await r.json();
        if (!alive) return;
        if (j.authorized) {
          setDone(j.phone ? '+' + j.phone : 'номер'); setQr(null);
          // Қосылған соң — кешегі және бүгінгі хаттарды CRM-ге жүктейміз
          fetch('/api/admin/greenapi', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ channel_id: channelId, action: 'history', days: 2 }) }).catch(() => {});
          return;
        }
        if (j.qr) { setQr(j.qr); setMsg(''); } else {
          const e = String(j.error || '');
          setMsg(/starting|socket not open|not ready|sleep/i.test(e)
            ? '⏳ Green API запускает инстанс (обычно 2–5 минут после покупки). QR-код появится здесь автоматически — не закрывайте окно.'
            : e || 'QR пока недоступен');
        }
      } catch {
        if (alive) setMsg('Нет связи с сервером, повторяем…');
      }
      if (alive) t = setTimeout(tick, 4000);
    };
    tick();
    return () => { alive = false; clearTimeout(t); };
  }, [channelId]);
  return (
    <Modal open onClose={onClose} title="Подключение WhatsApp (Green API)" width={420}>
      {done ? (
        <div className="space-y-3 py-4 text-center">
          <div className="text-3xl">✅</div>
          <div className="font-semibold">WhatsApp подключён: {done}</div>
          <Button variant="primary" onClick={onClose}>Готово</Button>
        </div>
      ) : (
        <div className="space-y-3 text-center">
          <div className="mx-auto flex h-64 w-64 items-center justify-center rounded-lg bg-white p-2">
            {qr ? <img src={`data:image/png;base64,${qr}`} alt="QR" className="h-full w-full" /> : <span className="text-sm text-amo-muted">{msg}</span>}
          </div>
          <ol className="mx-auto max-w-xs list-decimal space-y-1 pl-5 text-left text-xs text-amo-muted">
            <li>Откройте WhatsApp на телефоне</li>
            <li>Настройки → «Связанные устройства» → «Привязка устройства»</li>
            <li>Наведите камеру на QR-код (он обновляется автоматически)</li>
          </ol>
        </div>
      )}
    </Modal>
  );
}
