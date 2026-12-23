'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { useRefs } from '../RefsProvider';
import { Button, Card, Field, Input, Select, Toggle, useToast } from '../ui';

type Emp = { employee_id: string; name: string; email: string | null; department: string | null; internal_number: string | null; line_status: string | null; user_id: string | null; sip_server?: string | null; sip_login?: string | null };

const LINE: Record<string, [string, string]> = {
  online: ['в сети', 'bg-lime-500'],
  busy: ['разговаривает', 'bg-amber-400'],
  ringing: ['звонит', 'bg-amber-400'],
  offline: ['не в сети', 'bg-gray-400'],
};

async function api(body: any) {
  const r = await fetch('/api/admin/binotel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { ok: r.ok, ...(await r.json().catch(() => ({}))) };
}

/** Binotel: API кілттері, барлық қызметкерлер тізімі, CRM пайдаланушыларымен байланыстыру, вебхук */
export function BinotelSettings({ onSaved, provider = 'binotel' }: { onSaved?: () => void; provider?: 'binotel' | 'sipuni' }) {
  const SIP = provider === 'sipuni';
  const NAME = SIP ? 'Сипуни' : 'Binotel';
  const refs = useRefs();
  const { toast, toastNode } = useToast();
  const [key, setKey] = useState('');
  const [secret, setSecret] = useState('');
  const [hasKeys, setHasKeys] = useState(false);
  const [createLeads, setCreateLeads] = useState(true);
  const [status, setStatus] = useState<any>({});
  const [emps, setEmps] = useState<Emp[]>([]);
  const [hook, setHook] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [onlyFree, setOnlyFree] = useState(false);
  const [sipReady, setSipReady] = useState<Set<string>>(new Set());
  const [pbx, setPbx] = useState<any>({});
  const [sipEdit, setSipEdit] = useState<{ id: string; server: string; login: string; password: string } | null>(null);

  const load = useCallback(async () => {
    const supabase = sb();
    const [a, b, c, d] = await Promise.all([
      supabase.from('binotel_settings').select('create_leads, status').maybeSingle(),
      supabase.rpc('binotel_has_keys'),
      supabase.from('binotel_employees').select('employee_id, name, email, department, internal_number, line_status, user_id, sip_server, sip_login').eq('provider', provider).order('internal_number'),
      api({ action: 'provider_info', provider }),
    ]);
    if (provider === 'sipuni') {
      const ps = await supabase.from('pbx_settings').select('status').maybeSingle();
      setPbx(ps.data?.status ?? {});
      const r = await supabase.rpc('sipuni_sip_ready');
      setSipReady(new Set(((r.data as any[]) ?? []).map((x: any) => (typeof x === 'string' ? x : x.sipuni_sip_ready ?? Object.values(x)[0]))));
    }
    if (a.data) { setCreateLeads(a.data.create_leads); setStatus(a.data.status ?? {}); }
    setHasKeys(!!b.data);
    setEmps((c.data as Emp[]) ?? []);
    setHook(d.webhook ?? null);
  }, [provider]);
  useEffect(() => { load(); }, [load]);

  async function save() {
    if (!hasKeys && (!key.trim() || !secret.trim())) return toast(SIP ? 'Укажите номер аккаунта и ключ интеграции Сипуни' : 'Укажите ключ и секрет API Binotel', true);
    setBusy(true);
    const r = await api({ action: 'save', provider, api_key: key, api_secret: secret, create_leads: createLeads });
    setBusy(false);
    if (!r.ok) toast(r.error ?? 'Ошибка', true);
    else { toast(`Подключено. Сотрудников ${NAME}: ${r.employees}`); setKey(''); setSecret(''); }
    load();
    onSaved?.();
  }

  async function sync() {
    setBusy(true);
    const r = await api({ action: 'sync' });
    setBusy(false);
    if (!r.ok) toast(r.error ?? 'Ошибка', true); else toast(`Список обновлён: ${r.employees}`);
    load();
  }

  async function saveSip() {
    if (!sipEdit) return;
    if (!sipEdit.login.trim()) return toast('Укажите SIP-логин', true);
    if (!sipReady.has(sipEdit.id) && !sipEdit.password) return toast('Укажите SIP-пароль', true);
    const r = await api({ action: 'sip', employee_id: sipEdit.id, sip_server: sipEdit.server, sip_login: sipEdit.login, sip_password: sipEdit.password });
    if (!r.ok) return toast(r.error ?? 'Ошибка', true);
    toast('Сохранено. Линия подключится к CRM в течение 30 секунд — менеджеру нужно обновить страницу CRM');
    setSipEdit(null);
    load();
  }

  async function link(e: Emp, userId: string) {
    const { error } = await sb().from('binotel_employees').update({ user_id: userId || null }).eq('employee_id', e.employee_id);
    if (error) return toast(error.message, true);
    setEmps((xs) => xs.map((x) => (x.employee_id === e.employee_id ? { ...x, user_id: userId || null } : x)));
  }

  const users = refs.profiles.filter((p) => p.is_active);
  const userOpts = useMemo(() => [['', '— не связан —'] as [string, string], ...users.map((p) => [p.id, p.full_name] as [string, string])], [users]);
  const taken = new Map(emps.filter((e) => e.user_id).map((e) => [e.user_id, e.internal_number]));
  const list = emps.filter((e) => {
    if (onlyFree && e.user_id) return false;
    if (!q.trim()) return true;
    const s = q.trim().toLowerCase();
    return [e.name, e.email, e.internal_number, e.department].some((v) => (v ?? '').toLowerCase().includes(s));
  });
  const linked = emps.filter((e) => e.user_id).length;
  const online = emps.filter((e) => e.line_status === 'online').length;
  const mail = hook
    ? SIP ? '' : `Здравствуйте!\n\nПрошу подключить API CALL SETTINGS и API CALL COMPLETED для нашей компании на адрес:\n${hook}\n\nСпасибо!`
    : '';

  return (
    <div className="space-y-4">
      <Card title={`${NAME} API`}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className={clsx('h-2.5 w-2.5 rounded-full', !hasKeys ? 'bg-gray-400' : status.ok ? 'bg-lime-500' : 'bg-red-500')} />
            <b>{!hasKeys ? 'Не подключено' : status.ok ? 'Подключено' : 'Ошибка подключения'}</b>
            {status.ok && <span className="text-amo-muted">сотрудников: {status.employees ?? emps.length}</span>}
            {status.at && <span className="text-xs text-amo-muted">проверено {new Date(status.at).toLocaleString('ru-RU')}</span>}
          </div>
          {!status.ok && status.error && <p className="text-xs text-red-500">{status.error}</p>}
          {SIP && sipReady.size > 0 && (
            <div className="flex items-center gap-2 text-sm">
              <span className={clsx('h-2.5 w-2.5 rounded-full', pbx.registration === 'Registered' ? 'bg-lime-500' : pbx.registration === 'Partial' ? 'bg-amber-400' : 'bg-red-500')} />
              <span>SIP-линии для браузера: <b>{pbx.registration === 'Registered' ? 'подключены' : pbx.registration === 'Partial' ? 'подключены частично' : 'не подключены'}</b></span>
              {pbx.at && <span className="text-xs text-amo-muted">{new Date(pbx.at).toLocaleTimeString('ru-RU')}</span>}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={SIP ? 'Номер аккаунта (user)' : 'API ключ (key)'}>
              <Input type={SIP ? 'text' : 'password'} autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={hasKeys ? '•••••••• (сохранён — оставьте пустым)' : SIP ? 'Например 030074 — номер в системе Сипуни' : 'Выдаёт техподдержка Binotel'} />
            </Field>
            <Field label={SIP ? 'Ключ интеграции' : 'API секрет (secret)'}>
              <Input type="password" autoComplete="new-password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={hasKeys ? '•••••••• (сохранён — оставьте пустым)' : SIP ? 'Сипуни → Интеграции → API → Ключ интеграции' : 'Выдаёт техподдержка Binotel'} />
            </Field>
          </div>
          <Toggle checked={createLeads} onChange={setCreateLeads} label="Создавать сделку на входящий звонок с нового номера" />
          <p className="text-xs text-amo-muted">Ключи хранятся только на сервере и никому не показываются. {SIP ? 'Где взять: личный кабинет Сипуни → Интеграции → Интеграция по API (номер аккаунта и «Ключ интеграции»).' : 'Получить их: письмо на support@binotel.ua с почты, привязанной к аккаунту Binotel.'}</p>
          <div className="flex gap-2">
            <Button variant="primary" onClick={save} disabled={busy}>{busy ? 'Проверяем…' : 'Сохранить и загрузить сотрудников'}</Button>
          </div>
        </div>
      </Card>

      {hook && (
        <Card title="Вебхуки (звонки в CRM)">
          <p className="mb-2 text-sm">{SIP ? 'Чтобы звонки попадали в CRM (журнал, запись разговора, новая сделка), вставьте этот адрес в Сипуни → Интеграции → Интеграция по API → «События на АТС» → «URL принимающего скрипта» и нажмите «Сохранить»:' : 'Чтобы входящие и завершённые звонки попадали в CRM (карточка клиента, запись разговора), отправьте этот адрес в техподдержку Binotel:'}</p>
          <div className="flex gap-2">
            <Input readOnly value={hook} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
            <Button onClick={() => { navigator.clipboard.writeText(hook); toast('Адрес скопирован'); }}>Копировать</Button>
          </div>
          {!SIP && <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-amo-link">Готовый текст письма для support@binotel.ua</summary>
            <pre className="mt-2 whitespace-pre-wrap rounded bg-black/5 p-2">{mail}</pre>
            <Button className="mt-1" onClick={() => { navigator.clipboard.writeText(mail); toast('Текст скопирован'); }}>Копировать письмо</Button>
          </details>}
        </Card>
      )}

      <Card title={`Сотрудники ${NAME} · ${emps.length}`}>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: имя, email, внутренний номер" className="max-w-xs" />
          <label className="flex items-center gap-1.5 text-xs"><input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} /> только не связанные</label>
          <span className="text-xs text-amo-muted">связано с CRM: {linked} из {emps.length} · в сети: {online}</span>
          <Button className="ml-auto" onClick={sync} disabled={busy || !hasKeys}>Обновить список</Button>
        </div>
        {!emps.length ? (
          <p className="text-sm text-amo-muted">{hasKeys ? 'Список пуст — нажмите «Обновить список».' : 'Укажите ключи API — список сотрудников загрузится автоматически.'}</p>
        ) : (
          <table className="amo-table w-full">
            <thead>
              <tr><th>Сотрудник {NAME}</th><th>Вн. номер</th><th>Отдел</th><th>Линия</th><th>Пользователь CRM</th>{SIP && <th>Звонки в браузере</th>}</tr>
            </thead>
            <tbody>
              {list.map((e) => {
                const ls = LINE[(e.line_status ?? '').toLowerCase()] ?? [e.line_status ?? '—', 'bg-gray-300'];
                return (
                  <tr key={e.employee_id}>
                    <td><div className="font-medium">{e.name || '—'}</div>{e.email && <div className="text-xs text-amo-muted">{e.email}</div>}</td>
                    <td className="tabular-nums">{e.internal_number ?? '—'}</td>
                    <td>{e.department ?? ''}</td>
                    <td><span className="inline-flex items-center gap-1.5 text-xs"><span className={clsx('h-2 w-2 rounded-full', ls[1])} />{ls[0]}</span></td>
                    <td className="min-w-[220px]">
                      <Select
                        value={e.user_id ?? ''}
                        onChange={(ev) => {
                          const v = ev.target.value;
                          if (v && taken.has(v) && taken.get(v) !== e.internal_number) toast(`Этот пользователь уже связан с вн. ${taken.get(v)} — связь перенесена`);
                          if (v) emps.filter((x) => x.user_id === v && x.employee_id !== e.employee_id).forEach((x) => link(x, ''));
                          link(e, v);
                        }}
                        options={userOpts}
                      />
                    </td>
                    {SIP && (
                      <td className="whitespace-nowrap">
                        {sipReady.has(e.employee_id) ? <span className="mr-2 text-xs text-lime-600">✓ SIP {e.sip_login}</span> : <span className="mr-2 text-xs text-amo-muted">не настроено</span>}
                        <Button onClick={() => setSipEdit({ id: e.employee_id, server: e.sip_server || 'ats01.kz.sipuni.com', login: e.sip_login || '', password: '' })}>SIP</Button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {sipEdit && (
          <div className="mt-3 space-y-2 rounded-lg border border-amo-border p-3">
            <div className="text-sm font-medium">SIP-линия для звонков прямо в CRM (браузер)</div>
            <p className="text-xs text-amo-muted">Сипуни → Пользователи → «Данные устройств» → строка «Другое SIP устройство»: скопируйте Сервер, Логин и Пароль. Одна линия Сипуни = один пользователь CRM.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field label="Сервер"><Input value={sipEdit.server} onChange={(ev) => setSipEdit({ ...sipEdit, server: ev.target.value })} /></Field>
              <Field label="Логин"><Input value={sipEdit.login} onChange={(ev) => setSipEdit({ ...sipEdit, login: ev.target.value })} placeholder="030074100002" /></Field>
              <Field label="Пароль"><Input type="password" autoComplete="new-password" value={sipEdit.password} onChange={(ev) => setSipEdit({ ...sipEdit, password: ev.target.value })} placeholder={sipReady.has(sipEdit.id) ? '•••••••• (сохранён)' : ''} /></Field>
            </div>
            <div className="flex gap-2">
              <Button variant="primary" onClick={saveSip}>Сохранить</Button>
              <Button onClick={() => setSipEdit(null)}>Отмена</Button>
            </div>
          </div>
        )}
        <p className="mt-2 text-xs text-amo-muted">Сотрудники связываются с пользователями CRM автоматически по email или имени. Связь нужна для звонков из CRM (кнопка 📞) и чтобы звонки попадали к нужному менеджеру.</p>
      </Card>
      {toastNode}
    </div>
  );
}
