'use client';
import { AutoMore } from './AutoMore';
import { ok } from '@/lib/db';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { sb } from '@/lib/supabase/client';
import { useRefs } from './RefsProvider';
import { Button, Checkbox } from './ui';

export interface Column<T> {
  key: string;
  label: string;
  render: (row: T) => React.ReactNode;
  csv?: (row: T) => string | number | null | undefined;
  width?: number;
}

/** Кесте: баптауға болатын бағандар (Настройки таблицы), таңдау, массалық әрекеттер */
export function EntityTable<T extends { id: number }>({
  entity,
  columns,
  defaultColumns,
  rows,
  selected,
  onSelect,
  bulkBar,
  onSelectAll,
  showSettings,
  onCloseSettings,
  onLoadMore,
  hasMore,
  loading,
}: {
  entity: string;
  columns: Column<T>[];
  defaultColumns: string[];
  rows: T[];
  selected: number[];
  onSelect: (ids: number[]) => void;
  bulkBar?: React.ReactNode;
  /** Тақырып ұяшығы: сүзгіге сай барлығын таңдау (amo-дағыдай). Берілмесе — тек жүктелген жолдар. */
  onSelectAll?: () => void;
  showSettings?: boolean;
  onCloseSettings?: () => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  /** Алғашқы деректер әлі келмеді — қаңқа жолдар */
  loading?: boolean;
}) {
  const { me } = useRefs();
  const [visible, setVisible] = useState<string[]>(defaultColumns);
  const [draft, setDraft] = useState<string[]>(defaultColumns);
  const [forAll, setForAll] = useState(false);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);

  useEffect(() => {
    sb()
      .from('table_settings')
      .select('*')
      .eq('entity', entity)
      .then(({ data }: { data: { user_id: string | null; columns: string[] }[] | null }) => {
        const mine = data?.find((r) => r.user_id === me.id) ?? data?.find((r) => r.user_id === null);
        if (mine?.columns?.length) {
          setVisible(mine.columns);
          setDraft(mine.columns);
        }
      });
  }, [entity, me.id]);

  async function saveSettings() {
    setVisible(draft);
    const user_id = forAll ? null : me.id;
    const supabase = sb();
    if (user_id === null) {
      await ok(supabase.from('table_settings').delete().is('user_id', null).eq('entity', entity));
      await ok(supabase.from('table_settings').insert({ user_id: null, entity, columns: draft }));
    } else {
      await ok(supabase.from('table_settings').upsert({ user_id, entity, columns: draft }, { onConflict: 'user_id,entity' }));
    }
    onCloseSettings?.();
  }

  const cols = visible.map((k) => columns.find((c) => c.key === k)).filter(Boolean) as Column<T>[];
  const allSel = rows.length > 0 && rows.every((r) => selected.includes(r.id));
  // Баған тақырыбын басып сұрыптау (amo-дағыдай ▲▼)
  const sortVal = (r: T, key: string) => {
    const c = columns.find((x) => x.key === key);
    const v = c?.csv ? c.csv(r) : (r as Record<string, unknown>)[key];
    if (v !== undefined && v !== null && typeof v !== 'object') return v as string | number;
    const node = c?.render(r);
    return typeof node === 'string' || typeof node === 'number' ? node : String((r as Record<string, unknown>)[key] ?? '');
  };
  const sorted = sort
    ? [...rows].sort((a, b) => {
        const x = sortVal(a, sort.key);
        const y = sortVal(b, sort.key);
        const nx = Number(x);
        const ny = Number(y);
        const cmp = !isNaN(nx) && !isNaN(ny) && x !== '' && y !== '' ? nx - ny : String(x).localeCompare(String(y), 'ru');
        return cmp * sort.dir;
      })
    : rows;

  return (
    <div>
      {showSettings && (
        <div className="border-b border-amo-border bg-amo-bg p-6">
          <div className="mb-3 text-lg">Дополнительные поля</div>
          <div className="grid max-w-4xl grid-cols-3 gap-2">
            {columns.map((c) => (
              <label key={c.key} className={clsx('flex cursor-pointer items-center gap-2 rounded border bg-white px-3 py-2 text-sm', draft.includes(c.key) && 'border-amo-blue')}>
                <input
                  type="checkbox"
                  checked={draft.includes(c.key)}
                  onChange={() => setDraft((d) => (d.includes(c.key) ? d.filter((x) => x !== c.key) : [...d, c.key]))}
                />
                {c.label}
              </label>
            ))}
          </div>
          <div className="mt-4 flex items-center gap-4">
            <Button onClick={saveSettings}>Готово</Button>
            <Button variant="ghost" onClick={() => { setDraft(visible); onCloseSettings?.(); }}>
              Отменить
            </Button>
            {me.role === 'admin' && <Checkbox label="Для всех пользователей аккаунта" checked={forAll} onChange={(e) => setForAll(e.target.checked)} />}
          </div>
        </div>
      )}
      <div className="scroll-x px-4 pb-8">
        <table className="amo-table amo-table-lg">
          <thead>
            {selected.length > 0 && bulkBar ? (
              // amo-дағыдай: белгіленгенде тақырып жолының орнына массалық әрекеттер панелі
              <tr>
                <th className="w-10 !bg-blue-50">
                  <input type="checkbox" checked onChange={() => onSelect([])} title="Снять выделение" />
                </th>
                <th colSpan={cols.length} className="!bg-blue-50 !py-2 !text-sm !font-normal !normal-case !tracking-normal !text-amo-text">
                  {bulkBar}
                </th>
              </tr>
            ) : (
              <tr>
                <th className="w-10">
                  <input
                    type="checkbox"
                    checked={allSel}
                    title="Выбрать все"
                    onChange={() => (allSel ? onSelect([]) : onSelectAll ? onSelectAll() : onSelect(rows.map((r) => r.id)))}
                  />
                </th>
                {cols.map((c) => (
                  <th key={c.key} style={{ minWidth: c.width ?? 140 }}>
                    <button
                      onClick={() => setSort((s) => (s?.key === c.key ? (s.dir === 1 ? { key: c.key, dir: -1 } : null) : { key: c.key, dir: 1 }))}
                      className="uppercase hover:text-amo-text"
                    >
                      {c.label} {sort?.key === c.key ? (sort.dir === 1 ? '▲' : '▼') : ''}
                    </button>
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id}>
                <td>
                  <input
                    type="checkbox"
                    checked={selected.includes(r.id)}
                    onChange={() => onSelect(selected.includes(r.id) ? selected.filter((x) => x !== r.id) : [...selected, r.id])}
                  />
                </td>
                {cols.map((c) => (
                  <td key={c.key} className="max-w-[320px] truncate">
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
            {loading && !rows.length &&
              Array.from({ length: 10 }).map((_, i) => (
                <tr key={'sk' + i}>
                  <td><div className="h-3.5 w-3.5 animate-pulse rounded-sm bg-amo-border" /></td>
                  {cols.map((c, j) => (
                    <td key={c.key}><div className="h-3 animate-pulse rounded bg-amo-border/70" style={{ width: `${45 + ((i * 7 + j * 13) % 45)}%` }} /></td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
        <AutoMore hasMore={!!hasMore && !!onLoadMore} count={rows.length} onMore={() => onLoadMore?.()} />
      </div>
    </div>
  );
}
