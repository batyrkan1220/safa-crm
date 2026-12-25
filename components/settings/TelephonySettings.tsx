'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useCallback, useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { useRefs } from '../RefsProvider';
import { MultiSelect } from '../MultiSelect';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { BinotelSettings } from './BinotelSettings';
import { Button, Card, Field, Input, Select, Toggle, useToast } from '../ui';

type S = {
  enabled: boolean;
  sip_server: string;
  sip_number: string;
  sip_login: string;
  sip_password: string;
  inbound_mode: 'all' | 'list';
  inbound_users: string[];
  inbound_timeout: number;
  record_calls: boolean;
  wrap_required: boolean;
  status: any;
  provider?: 'own' | 'binotel' | 'sipuni';
  updated_at?: string;
};
const EMPTY: S = {
  enabled: false, sip_server: 'almpbx.tele2.kz', sip_number: '', sip_login: '', sip_password: '',
  inbound_mode: 'all', inbound_users: [], inbound_timeout: 40, record_calls: true, wrap_required: false, status: {},
};

const REG: Record<string, [string, string]> = {
  Registered: ['Подключено', 'bg-lime-500'],
  Unregistered: ['Не подключено', 'bg-red-500'],
  Rejected: ['Отклонено оператором (логин/пароль или IP не разрешён)', 'bg-red-500'],
  'Auth Sent': ['Подключается…', 'bg-amber-400'],
  Unknown: ['Неизвестно', 'bg-gray-400'],
};

/** Настройки → Телефония: SIP оператор (Altel/Tele2), кіріс қоңырау, ішкі нөмірлер. Сервердегі агент 20 сек ішінде қолданады. */
/** 7000264290 → +7 700 026 4290 */
function fmtNum(n: string) {
  const d = (n || '').replace(/\D/g, '');
  const f = d.length === 10 ? '7' + d : d;
  return f.length === 11 ? `+${f[0]} ${f.slice(1, 4)} ${f.slice(4, 7)} ${f.slice(7)}` : `+${f}`;
}

export function TelephonySettings() {
  const refs = useRefs();
  const { toast, toastNode } = useToast();
  const [s, setS] = useState<S>(EMPTY);
  const [hasPass, setHasPass] = useState(false);
  const [exts, setExts] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  /** Таңдалған провайдер (жүктеуде бір рет қойылады, автожаңарту бұзбайды) */
  const [prov, setProv] = useState<'own' | 'binotel' | 'sipuni' | null>(null);

  /** Пайдаланушы өрісті өзгертсе — автожаңарту форманы қайта жазбайды (тек күйді жаңартады) */
  const dirty = useRef(false);
  const load = useCallback(async () => {
    const supabase = sb();
    const [a, b, c] = await Promise.all([
      supabase.from('pbx_settings').select('enabled, provider, sip_server, sip_number, sip_login, inbound_mode, inbound_users, inbound_timeout, record_calls, wrap_required, status, updated_at').maybeSingle(),
      supabase.rpc('pbx_has_password'),
      supabase.from('pbx_extensions').select('user_id, ext, enabled').order('ext'),
    ]);
    if (a.data) setProv((p) => p ?? (['binotel', 'sipuni'].includes((a.data as any).provider) ? (a.data as any).provider : 'own'));
    else setProv((p) => p ?? 'own');
    if (a.data) {
      const d: any = a.data;
      if (dirty.current) setS((x) => ({ ...x, status: d.status, updated_at: d.updated_at }));
      else setS({ ...EMPTY, ...d, sip_number: d.sip_number ?? '', sip_login: d.sip_login ?? '', sip_password: '' });
    }
    setHasPass(!!b.data);
    setExts(c.data ?? []);
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15000); // агент күйді жаңартады
    return () => clearInterval(t);
  }, [load]);

  const set = (p: Partial<S>) => { dirty.current = true; setS((x) => ({ ...x, ...p })); };

  async function save() {
    if (s.enabled && !s.sip_login.trim() && !s.sip_number.trim()) return toast('Укажите SIP-логин', true);
    if (s.enabled && !hasPass && !s.sip_password) return toast('Укажите пароль SIP', true);
    setBusy(true);
    const { error } = await sb().rpc('pbx_save_settings', {
      p: {
        enabled: s.enabled, sip_server: s.sip_server, sip_number: s.sip_number, sip_login: s.sip_login,
        sip_password: s.sip_password, inbound_mode: s.inbound_mode, inbound_users: s.inbound_users,
        inbound_timeout: Number(s.inbound_timeout) || 40, record_calls: s.record_calls, wrap_required: s.wrap_required,
      },
    });
    if (!error) await fetch('/api/admin/binotel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'provider', provider: 'own' }) });
    if (!error && s.enabled) await sb().rpc('pbx_ensure_extensions');
    setBusy(false);
    if (error) return toast(error.message, true);
    toast('Сохранено. Сервер применит настройки в течение 20 секунд');
    dirty.current = false;
    load();
  }

  async function toggleExt(userId: string, enabled: boolean) {
    const { error } = await sb().from('pbx_extensions').update({ enabled }).eq('user_id', userId);
    if (error) toast(error.message, true);
    load();
  }

  const st = s.status ?? {};
  const reg = REG[st.registration as string] ?? REG.Unknown;
  const online = new Set<string>(st.online ?? []);
  const stale = st.at ? Date.now() - new Date(st.at).getTime() > 120000 : true;
  const users = refs.profiles.filter((p) => p.is_active);
  const userOpts = users.map((p) => [p.id, p.full_name] as [string, string]);

  return (
    <SettingsShell title="Телефония">
      <AdminOnly>
        <div className="space-y-4">
          <Card title="Как подключена телефония">
            <div className="flex flex-wrap gap-2">
              {([['own', 'Свой сервер · SIP оператора (Altel)'], ['binotel', 'Binotel'], ['sipuni', 'Сипуни']] as const).map(([k, l]) => (
                <button
                  key={k}
                  onClick={() => setProv(k)}
                  className={clsx('rounded-lg border px-4 py-2 text-sm', (prov ?? 'own') === k ? 'border-amo-accent bg-amo-accent/10 font-medium' : 'border-amo-border hover:bg-black/5')}
                >
                  {l}
                </button>
              ))}
            </div>
          </Card>
          {prov === 'binotel' || prov === 'sipuni' ? <BinotelSettings key={prov} provider={prov} onSaved={load} /> : <>
          <Card title="Состояние">
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
              <span className="flex items-center gap-2">
                <span className={clsx('h-2.5 w-2.5 rounded-full', !s.enabled ? 'bg-gray-400' : stale ? 'bg-amber-400' : reg[1])} />
                <b>{!s.enabled ? 'Телефония выключена' : stale ? 'Сервер телефонии не отвечает' : reg[0]}</b>
              </span>
              {s.enabled && !stale && <span className="text-amo-muted">{s.sip_number ? <>Номер: {fmtNum(s.sip_number)} · </> : <>Логин: {s.sip_login} · </>} онлайн сотрудников: {online.size}</span>}
              {st.at && <span className="text-xs text-amo-muted">обновлено {new Date(st.at).toLocaleTimeString('ru-RU')}</span>}
            </div>
            {s.enabled && !stale && st.registration !== 'Registered' && (
              <p className="mt-2 text-xs text-amber-500">
                Оператор не принимает подключение. Чаще всего IP сервера <b>{st.ip ?? ''}</b> ещё не добавлен у оператора в разрешённые — попросите менеджера Altel добавить его. Также проверьте номер и пароль.
              </p>
            )}
          </Card>

          <Card title="Оператор SIP (Altel / Tele2)">
            <div className="space-y-3">
              <Toggle checked={s.enabled} onChange={(v) => set({ enabled: v })} label="Телефония включена" />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="SIP-логин (из письма оператора)">
                  <Input name="pbx-sip-account" autoComplete="off" data-lpignore="true" data-1p-ignore spellCheck={false} value={s.sip_login} onChange={(e) => set({ sip_login: e.target.value.trim() })} placeholder="например zy7YST2b" />
                </Field>
                <Field label="Пароль SIP">
                  <Input type="password" name="pbx-sip-secret" autoComplete="new-password" data-lpignore="true" data-1p-ignore value={s.sip_password} onChange={(e) => set({ sip_password: e.target.value })} placeholder={hasPass ? '•••••••• (сохранён — оставьте пустым)' : 'Пароль из письма оператора'} />
                </Field>
                <Field label="Сервер">
                  <Select value={s.sip_server} onChange={(e) => set({ sip_server: e.target.value })} options={[['almpbx.tele2.kz', 'Алматы — almpbx.tele2.kz'], ['astpbx.tele2.kz', 'Астана — astpbx.tele2.kz']]} />
                </Field>
                <Field label="Номер для показа клиенту (необязательно)">
                  <Input value={s.sip_number} onChange={(e) => set({ sip_number: e.target.value })} placeholder="7000264290" />
                </Field>
              </div>
              <p className="text-xs text-amo-muted">Пароль хранится только на сервере и никому не показывается, даже администратору.</p>
            </div>
          </Card>

          <Card title="Входящие звонки">
            <div className="space-y-3">
              <Field label="Кому звонит входящий">
                <Select value={s.inbound_mode} onChange={(e) => set({ inbound_mode: e.target.value as S['inbound_mode'] })} options={[['all', 'Всем сотрудникам онлайн одновременно'], ['list', 'Только выбранным сотрудникам']]} />
              </Field>
              {s.inbound_mode === 'list' && (
                <MultiSelect placeholder="Сотрудники" options={userOpts} value={s.inbound_users} onChange={(v) => set({ inbound_users: v })} />
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Сколько секунд звонить">
                  <Input type="number" min={10} max={180} value={s.inbound_timeout} onChange={(e) => set({ inbound_timeout: Number(e.target.value) })} />
                </Field>
                <div className="pt-6">
                  <Toggle checked={s.record_calls} onChange={(v) => set({ record_calls: v })} label="Записывать разговоры" />
                </div>
              </div>
              <div className="mt-3 rounded-lg border border-amo-border p-3">
                <Toggle checked={s.wrap_required} onChange={(v) => set({ wrap_required: v })} label="Итог звонка обязателен" />
                <p className="mt-1 text-xs text-amo-muted">
                  После каждого состоявшегося разговора менеджер обязан коротко написать итог в uCall — он сохранится примечанием в сделке
                  (или в контакте). Пропущенные и несостоявшиеся звонки итога не требуют.
                </p>
              </div>
            </div>
          </Card>

          <div className="flex gap-2">
            <Button variant="primary" onClick={save} disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</Button>
          </div>

          {exts.length > 0 && (
            <Card title="Внутренние номера сотрудников">
              <p className="mb-3 text-xs text-amo-muted">Номера выдаются автоматически. Звонить и принимать звонки можно прямо в CRM (браузер), нужна только гарнитура.</p>
              <table className="amo-table">
                <thead><tr><th>Сотрудник</th><th>Внутр. номер</th><th>Статус</th><th>Телефония</th></tr></thead>
                <tbody>
                  {exts.map((e) => (
                    <tr key={e.user_id}>
                      <td>{refs.userName(e.user_id)}</td>
                      <td>{e.ext}</td>
                      <td>{online.has(e.ext) ? <span className="text-lime-600">● онлайн</span> : <span className="text-amo-muted">не в сети</span>}</td>
                      <td><Toggle checked={e.enabled} onChange={(v) => toggleExt(e.user_id, v)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
          </>}
        </div>
      </AdminOnly>
      {toastNode}
    </SettingsShell>
  );
}
