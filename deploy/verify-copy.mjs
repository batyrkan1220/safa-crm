#!/usr/bin/env node
// Бұлттағы Supabase пен өз базамыздағы көшірмені салыстыру: әр компания (tenant) бойынша әр кестенің жол саны.
// Бұлт — REST (service key, count=exact), жергілікті — psql. Нәтиже: /root/sbmig/verify.tsv және экранға қысқаша.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const env = (f) => Object.fromEntries(readFileSync(f, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]));
const cloud = env('/etc/safa-crm.env');
const SRC = (cloud.SUPABASE_URL_CLOUD || cloud.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/, '');
const KEY = cloud.SUPABASE_SERVICE_ROLE_KEY_CLOUD || cloud.SUPABASE_SERVICE_ROLE_KEY;
const psql = (sql) => execFileSync('docker', ['exec', 'supabase-db', 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-F', '\t', '-c', sql], { maxBuffer: 1 << 28 }).toString().trim().split('\n').filter(Boolean).map((l) => l.split('\t'));

// Дамптан кейін бұлтқа жаңа жазбалар түседі — created_at бар кестелерде тек дамп уақытына дейінгілерді санаймыз
const CUT = process.argv[2] || null; // мыс. 2026-12-23T13:32:00Z
const tables = psql(`select c.relname, exists(select 1 from information_schema.columns k where k.table_schema='public' and k.table_name=c.relname and k.column_name='tenant_id'),
  exists(select 1 from information_schema.columns k where k.table_schema='public' and k.table_name=c.relname and k.column_name='created_at')
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') order by 1`);
const tenants = psql('select id::text, coalesce(name, slug, id::text) from public.tenants order by id');

async function cloudCount(table, tenant, cut) {
  const q = (tenant == null ? '' : `&tenant_id=eq.${tenant}`) + (cut ? `&created_at=lt.${encodeURIComponent(cut)}` : '');
  for (let a = 0; a < 3; a++) {
    const r = await fetch(`${SRC}/rest/v1/${table}?select=*${q}&limit=1`, { method: 'HEAD', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, Prefer: 'count=exact' } });
    const cr = r.headers.get('content-range');
    if (r.ok && cr) return Number(cr.split('/')[1]);
    await new Promise((res) => setTimeout(res, 800));
  }
  return null;
}

const out = [['table', 'tenant', 'cloud', 'local', 'ok'].join('\t')];
let bad = 0;
const summary = {};
for (const [t, hasTenant, hasCreated] of tables) {
  const cut = CUT && hasCreated === 't' ? CUT : null;
  const where = cut ? ` where created_at < '${cut}'` : '';
  if (hasTenant === 't') {
    const loc = Object.fromEntries(psql(`select tenant_id::text, count(*) from public."${t}"${where} group by 1`));
    for (const [tid] of tenants) {
      const c = await cloudCount(t, tid, cut);
      const l = Number(loc[tid] ?? 0);
      const ok = c === l;
      if (!ok) bad++;
      out.push([t, tid, c, l, ok ? 'OK' : 'DIFF'].join('\t'));
      (summary[tid] ??= { cloud: 0, local: 0, diff: [] });
      summary[tid].cloud += c ?? 0; summary[tid].local += l;
      if (!ok) summary[tid].diff.push(`${t}: ${c} → ${l}`);
    }
  } else {
    const c = await cloudCount(t, null, cut);
    const l = Number(psql(`select count(*) from public."${t}"${where}`)[0][0]);
    const ok = c === l;
    if (!ok) bad++;
    out.push([t, '*', c, l, ok ? 'OK' : 'DIFF'].join('\t'));
  }
}
writeFileSync('/root/sbmig/verify.tsv', out.join('\n') + '\n');
for (const [tid, name] of tenants) {
  const s = summary[tid] ?? { cloud: 0, local: 0, diff: [] };
  console.log(`tenant ${tid} (${name}): cloud=${s.cloud} local=${s.local} diffs=${s.diff.length}${s.diff.length ? ' ' + s.diff.join('; ') : ''}`);
}
console.log(`tables=${tables.length} tenants=${tenants.length} mismatches=${bad}`);
