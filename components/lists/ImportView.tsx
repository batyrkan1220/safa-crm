'use client';
import { startJob } from '@/lib/progress';
import { useState } from 'react';
import { createLead } from '@/lib/crud';
import { useRefs } from '../RefsProvider';
import { Button, Card, Select, TopBar } from '../ui';

/** CSV импорт (сделкалар + контактілер). Бірінші жол — тақырыптар. */
export function ImportView() {
  const refs = useRefs();
  const [rows, setRows] = useState<string[][]>([]);
  const [map, setMap] = useState<Record<string, number>>({});
  const [stage, setStage] = useState<number>(refs.stages.find((s) => s.kind === 'open')?.id ?? 0);
  const [tag, setTag] = useState(`импорт_${new Date().toISOString().slice(0, 10)}`);
  const [progress, setProgress] = useState('');

  function parse(text: string) {
    const sep = text.split('\n')[0].includes(';') ? ';' : ',';
    const out: string[][] = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const cells: string[] = [];
      let cur = '';
      let q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q;
        } else if (ch === sep && !q) { cells.push(cur); cur = ''; } else cur += ch;
      }
      cells.push(cur);
      out.push(cells);
    }
    setRows(out);
  }

  const targets: [string, string][] = [['name', 'Название сделки'], ['price', 'Бюджет'], ['contact', 'Контакт: Имя'], ['phone', 'Телефон'], ['email', 'Email'], ['company', 'Компания']];
  const header = rows[0] ?? [];

  async function run() {
    const { setTags } = await import('@/lib/crud');
    const data = rows.slice(1);
    let ok = 0;
    let fail = 0;
    const job = startJob(`Импорт сделок · ${data.length}`, data.length);
    const one = async (r: string[]) => {
      const get = (k: string) => (map[k] !== undefined ? r[map[k]]?.trim() : undefined);
      try {
        const lead = await createLead({
          name: get('name'),
          price: Number(get('price')?.replace(/\s/g, '')) || 0,
          stage_id: stage,
          responsible_id: refs.me.id,
          contactName: get('contact'),
          phone: get('phone'),
          email: get('email'),
          companyName: get('company'),
          source_id: refs.sources.find((s) => s.kind === 'import')?.id,
        });
        if (tag) await setTags('lead', lead.id, [tag]);
        ok++;
      } catch {
        fail++; // жолды өткізіп жібереміз
      }
      job.add(1);
      setProgress(`${ok + fail} / ${data.length}`);
    };
    // 5 жол қатар — үлкен файл бірнеше есе тез жүктеледі
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(5, data.length) }, async () => {
      while (i < data.length) await one(data[i++]);
    }));
    job.finish(`Импортировано ${ok} из ${data.length}${fail ? ` · пропущено ${fail}` : ''}`);
    setProgress(`Готово: импортировано ${ok} из ${data.length}`);
  }

  return (
    <div>
      <TopBar><h1 className="text-base font-bold uppercase">Импорт</h1></TopBar>
      <div className="max-w-3xl space-y-4 p-6">
        <Card title="1. Файл CSV">
          <input type="file" accept=".csv,text/csv" onChange={async (e) => e.target.files?.[0] && parse(await e.target.files[0].text())} />
          {rows.length > 0 && <div className="mt-2 text-sm text-amo-muted">Строк: {rows.length - 1}</div>}
        </Card>
        {rows.length > 0 && (
          <Card title="2. Сопоставление колонок">
            <div className="grid grid-cols-2 gap-3">
              {targets.map(([k, l]) => (
                <label key={k} className="text-sm">
                  {l}
                  <Select value={map[k] ?? ''} onChange={(e) => setMap({ ...map, [k]: e.target.value === '' ? (undefined as unknown as number) : Number(e.target.value) })} placeholder="—" options={header.map((h, i) => [i, h])} />
                </label>
              ))}
              <label className="text-sm">
                Этап
                <Select value={stage} onChange={(e) => setStage(Number(e.target.value))} options={refs.stages.filter((s) => s.kind !== 'unsorted').map((s) => [s.id, `${refs.pipeline(s.pipeline_id)?.name} → ${s.name}`])} />
              </label>
              <label className="text-sm">
                Тег
                <input className="w-full rounded border px-2 py-1.5" value={tag} onChange={(e) => setTag(e.target.value)} />
              </label>
            </div>
            <Button variant="primary" className="mt-4" onClick={run}>Импортировать</Button>
            {progress && <div className="mt-2 text-sm">{progress}</div>}
          </Card>
        )}
      </div>
    </div>
  );
}
