'use client';
import { ok } from '@/lib/db';
import { amoConfirm } from '@/lib/confirm';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { fileUrl, uploadFile } from '@/lib/crud';
import { dt, fileSize } from '@/lib/format';
import type { CrmFile } from '@/lib/types';
import { ENTITY_LABELS } from '@/lib/types';
import { useRefs } from '../RefsProvider';
import { Button, Select } from '../ui';
import { ListsMenu } from './ListsView';
import { IconSearch } from '../icons';

export function FilesView() {
  const refs = useRefs();
  const [files, setFiles] = useState<CrmFile[]>([]);
  const [q, setQ] = useState('');
  const [deleted, setDeleted] = useState(false);
  const [type, setType] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    let query = sb().from('files').select('*').order('created_at', { ascending: false }).limit(300);
    query = deleted ? query.not('deleted_at', 'is', null) : query.is('deleted_at', null);
    if (q) query = query.ilike('name', `%${q}%`);
    if (type) query = query.ilike('mime', `${type}%`);
    const { data } = await query;
    setFiles(data ?? []);
  }, [q, deleted, type]);

  useEffect(() => {
    load();
  }, [load]);

  async function upload(list: FileList | null) {
    if (!list) return;
    for (const f of Array.from(list)) await uploadFile(f, null, null);
    load();
  }
  async function restore(f: CrmFile) {
    await ok(sb().from('files').update({ deleted_at: null }).eq('id', f.id));
    load();
  }
  async function remove(f: CrmFile) {
    if (!(await amoConfirm('Удалить файл?'))) return;
    await ok(sb().from('files').update({ deleted_at: new Date().toISOString() }).eq('id', f.id));
    load();
  }

  const link = (f: CrmFile) =>
    f.entity === 'lead' ? `/leads/${f.entity_id}` : f.entity === 'contact' ? `/contacts/${f.entity_id}` : f.entity === 'company' ? `/companies/${f.entity_id}` : null;

  return (
    <div>
      <div className="sticky top-0 z-20 flex h-16 items-center gap-4 border-b border-amo-border bg-white px-6">
        <ListsMenu current="/files" />
        <div className="flex flex-1 items-center gap-2 border-l pl-4">
          <IconSearch size={18} className="text-amo-muted" />
          <input className="flex-1 outline-none" placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select className="w-40" value={type} onChange={(e) => setType(e.target.value)} placeholder="Все типы" options={[['image', 'Изображения'], ['video', 'Видео'], ['audio', 'Аудио'], ['application', 'Документы']]} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={deleted} onChange={(e) => setDeleted(e.target.checked)} /> Удаленные
        </label>
        <Button variant="primary" onClick={() => input.current?.click()}>+ Файл</Button>
        <input ref={input} type="file" hidden multiple onChange={(e) => upload(e.target.files)} />
      </div>
      <div className="p-4">
        <table className="amo-table">
          <thead>
            <tr>
              <th>Название</th><th>Владелец</th><th>Источник</th><th>Связанные объекты</th><th>Тип</th><th>Размер</th><th>Дата создания</th><th>Дата изменения</th><th />
            </tr>
          </thead>
          <tbody>
            {files.map((f) => (
              <tr key={f.id}>
                <td>
                  <button className="link" onClick={async () => window.open(await fileUrl(f.storage_path), '_blank')}>{f.name}</button>
                </td>
                <td>{refs.userName(f.owner_id)}</td>
                <td>{f.source}</td>
                <td>{link(f) ? <Link href={link(f)!} className="link">{ENTITY_LABELS[f.entity!]} #{f.entity_id}</Link> : '—'}</td>
                <td>{f.mime?.split('/')[1] ?? ''}</td>
                <td>{fileSize(f.size)}</td>
                <td>{dt(f.created_at)}</td>
                <td>{dt(f.updated_at)}</td>
                <td>
                  {deleted ? (
                    <button className="text-xs text-amo-link" onClick={() => restore(f)}>восстановить</button>
                  ) : (
                    <button className="text-xs text-red-500" onClick={() => remove(f)}>удалить</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
