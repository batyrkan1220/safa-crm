'use client';
/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sb } from '@/lib/supabase/client';
import { amoConfirm } from '@/lib/confirm';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { Button, Card, Toggle, useToast } from '../ui';

/** Безопасность (amo-дағыдай): IP ақ тізімі, резервтік көшірме, сеанстар */
export function SecuritySettings() {
  const router = useRouter();
  const { toast, toastNode } = useToast();
  const [enabled, setEnabled] = useState(false);
  const [ips, setIps] = useState<string[]>([]);
  const [myIp, setMyIp] = useState('');
  const [newIp, setNewIp] = useState('');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    sb().from('account_settings').select('ip_whitelist_enabled, ip_whitelist').eq('id', 1).maybeSingle().then(({ data }: any) => {
      setEnabled(!!data?.ip_whitelist_enabled);
      setIps(data?.ip_whitelist ?? []);
    });
    fetch('/api/me/ip').then((r) => r.json()).then((d) => setMyIp(d.ip ?? ''));
  }, []);

  async function save() {
    let list = ips.map((x) => x.trim()).filter(Boolean);
    // Өзін бұғаттап алмауы үшін: қосылса, ағымдағы IP міндетті түрде тізімде
    if (enabled && myIp && !list.includes(myIp)) {
      if (!(await amoConfirm(`Ваш текущий IP ${myIp} не в списке — доступ будет закрыт. Добавить его в список?`, 'Добавить', false))) return;
      list = [...list, myIp];
      setIps(list);
    }
    const { error } = await sb().from('account_settings').update({ ip_whitelist_enabled: enabled, ip_whitelist: list }).eq('id', 1);
    if (error) return toast(error.message, true);
    setDirty(false);
    toast('Сохранено');
    router.refresh();
  }

  async function backup() {
    const r = await fetch('/api/admin/backup');
    if (!r.ok) return toast('Ошибка резервного копирования', true);
    const blob = await r.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `safa-crm-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  }

  async function signOutAll() {
    if (!(await amoConfirm('Завершить все сеансы на всех устройствах? Потребуется войти заново.', 'Выйти везде'))) return;
    await sb().auth.signOut({ scope: 'global' });
    router.push('/login');
  }

  const addIp = () => {
    const v = newIp.trim();
    if (!/^[0-9a-f:.]+(\/\d{1,3})?$/i.test(v)) return toast('Введите IP-адрес, например 95.56.10.20', true);
    if (!ips.includes(v)) setIps([...ips, v]);
    setNewIp('');
    setDirty(true);
  };

  return (
    <SettingsShell title="Безопасность" actions={<Button variant="primary" disabled={!dirty} onClick={save}>Сохранить</Button>}>
      <AdminOnly>
        <Card
          title="Белый список IP-адресов"
          titleExtra={<Toggle checked={enabled} onChange={(v) => { setEnabled(v); setDirty(true); }} />}
          description="Этот список разрешает доступ к аккаунту только с указанных IP-адресов, доступ с остальных компьютеров будет запрещен."
        >
          {myIp && (
            <p className="mb-2 text-sm text-red-400">
              В списке обязательно должен быть указан ваш текущий IP: <b>{myIp}</b>, чтобы избежать ситуации полной блокировки, когда будет закрыт доступ администратора к данной странице.
            </p>
          )}
          <p className="mb-4 text-sm text-amo-muted">Обратите внимание, что некоторые провайдеры предоставляют только динамические IP-адреса, которые могут изменяться со временем.</p>
          {enabled && (
            <div className="max-w-md space-y-2">
              {ips.map((ip) => (
                <div key={ip} className="flex items-center justify-between rounded border border-amo-border px-3 py-1.5 text-sm">
                  <span>{ip}{ip === myIp && <span className="ml-2 text-xs text-amo-muted">(ваш IP)</span>}</span>
                  <button onClick={() => { setIps(ips.filter((x) => x !== ip)); setDirty(true); }} className="text-amo-muted hover:text-red-500">✕</button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  value={newIp}
                  onChange={(e) => setNewIp(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addIp()}
                  placeholder="IP-адрес"
                  className="flex-1 rounded border border-amo-border px-2 py-1.5 text-sm outline-none focus:border-amo-blue"
                />
                <Button onClick={addIp}>Добавить</Button>
                {myIp && !ips.includes(myIp) && <Button variant="ghost" onClick={() => { setIps([...ips, myIp]); setDirty(true); }}>+ мой IP</Button>}
              </div>
            </div>
          )}
        </Card>
        <Card
          title="Резервное копирование"
          description="С помощью резервного копирования вы можете в любой момент получить все данные вашего аккаунта (сделки, контакты, компании, задачи, примечания, события, беседы) одним файлом."
        >
          <Button variant="primary" onClick={backup}>Скачать резервную копию</Button>
        </Card>
        <Card title="Активные сеансы" description="Завершите все сеансы, если подозреваете, что кто-то получил доступ к вашей учетной записи.">
          <Button onClick={signOutAll}>Выйти на всех устройствах</Button>
        </Card>
      </AdminOnly>
      {toastNode}
    </SettingsShell>
  );
}
