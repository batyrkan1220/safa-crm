'use client';
import { ok } from '@/lib/db';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { sb } from '@/lib/supabase/client';
import { useRefs } from '../RefsProvider';
import { AdminOnly, SettingsShell } from './SettingsShell';
import { Button, Card, Input } from '../ui';

const DEFAULT_STAGES: [string, string, 'unsorted' | 'open' | 'won' | 'lost'][] = [
  ['Неразобранное', '#c1c1c1', 'unsorted'],
  ['Первичный контакт', '#99ccff', 'open'],
  ['Переговоры', '#ffff99', 'open'],
  ['Принимают решение', '#ffcc66', 'open'],
  ['Согласование договора', '#ff9999', 'open'],
  ['Успешно реализовано', '#ccff66', 'won'],
  ['Закрыто и не реализовано', '#d5d8db', 'lost'],
];

export function PipelinesList({ autoCreate }: { autoCreate?: boolean }) {
  const refs = useRefs();
  const router = useRouter();
  const [name, setName] = useState('');
  const started = useRef(false);

  async function create(n: string) {
    const supabase = sb();
    const { data, error } = await supabase.from('pipelines').insert({ name: n || 'Новая воронка', sort: refs.pipelines.length, is_main: refs.pipelines.length === 0 }).select('id').single();
    if (error || !data) return alert(error?.message);
    await ok(supabase.from('stages').insert(DEFAULT_STAGES.map(([sname, color, kind], i) => ({ pipeline_id: data.id, name: sname, color, kind, sort: kind === 'won' ? 100 : kind === 'lost' ? 101 : i }))));
    router.push(`/settings/pipelines/${data.id}`);
    router.refresh();
  }

  useEffect(() => {
    // amoCRM-дегідей: бірден «Новая воронка» жасалып, баптау бетіне өтеді
    if (autoCreate && !started.current) {
      started.current = true;
      create('Новая воронка');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCreate]);

  return (
    <SettingsShell title="Воронки и автоматизация">
      <AdminOnly>
        <Card title="Воронки">
          {refs.pipelines.map((p) => (
            <Link key={p.id} href={`/settings/pipelines/${p.id}`} className="flex items-center justify-between border-b py-3 hover:bg-gray-50">
              <span className="font-semibold">{p.name} {p.is_main && <span className="ml-2 text-xs text-lime-600">основная</span>} {p.is_archive && <span className="ml-2 text-xs text-amo-muted">архив</span>}</span>
              <span className="text-sm text-amo-muted">{refs.stagesOf(p.id).length} этапов →</span>
            </Link>
          ))}
          <div className="mt-4 flex gap-2">
            <Input placeholder="Название новой воронки" value={name} onChange={(e) => setName(e.target.value)} />
            <Button variant="primary" onClick={() => create(name)}>+ Добавить воронку</Button>
          </div>
        </Card>
      </AdminOnly>
    </SettingsShell>
  );
}
