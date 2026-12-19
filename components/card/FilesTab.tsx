'use client';
import { ok } from '@/lib/db';
import { amoConfirm } from '@/lib/confirm';
import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { fileUrl, uploadFile } from '@/lib/crud';
import { dt, fileSize } from '@/lib/format';
import type { CrmFile } from '@/lib/types';
import { useRefs } from '../RefsProvider';

export function FilesTab({ entity, entityId }: { entity: string; entityId: number }) {
  const refs = useRefs();
  const [files, setFiles] = useState<CrmFile[]>([]);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const { data } = await sb()
      .from('files')
      .select('*')
      .eq('entity', entity)
      .eq('entity_id', entityId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    setFiles(data ?? []);
  }, [entity, entityId]);

  useEffect(() => {
    load();
  }, [load]);

  async function onPick(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(list)) await uploadFile(f, entity, entityId);
      await load();
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function open(f: CrmFile) {
    window.open(await fileUrl(f.storage_path), '_blank');
  }
  async function remove(f: CrmFile) {
    if (!(await amoConfirm(`Удалить файл «${f.name}»?`))) return;
    await ok(sb().from('files').update({ deleted_at: new Date().toISOString() }).eq('id', f.id));
    load();
  }

  return (
    <div
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onPick(e.dataTransfer.files);
      }}
    >
      <button onClick={() => input.current?.click()} disabled={busy} className="mb-3 flex items-center gap-2 text-amo-muted hover:text-amo-text">
        <span className="flex h-7 w-7 items-center justify-center rounded-full border text-lg">+</span>
        {busy ? 'Загрузка...' : 'Загрузить'}
      </button>
      <input ref={input} type="file" multiple hidden onChange={(e) => onPick(e.target.files)} />
      {files.map((f) => (
        <div key={f.id} className="group flex items-center justify-between border-b py-2 text-sm">
          <button onClick={() => open(f)} className="min-w-0 flex-1 text-left">
            <div className="truncate text-amo-link">{f.name}</div>
            <div className="text-xs text-amo-muted">
              {fileSize(f.size)} · {dt(f.created_at)} · {refs.userName(f.owner_id)}
            </div>
          </button>
          <button onClick={() => remove(f)} className="hidden text-xs text-red-500 group-hover:block">
            удалить
          </button>
        </div>
      ))}
      {files.length === 0 && <div className="py-6 text-center text-xs text-amo-muted">Перетащите файлы сюда</div>}
    </div>
  );
}
