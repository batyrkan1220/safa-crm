#!/usr/bin/env node
// Supabase Storage файлдарын бұлттан өз серверіміздегі Supabase-ке көшіру.
// Тізім жергілікті базаның storage.objects кестесінен алынады (дамп жүктелгеннен кейін).
// Кілттер: бұлт — /etc/safa-crm.env, жергілікті — /opt/sbsetup/supabase/.env. Ешнәрсе экранға шықпайды.
// Қолдану: node storage-copy.mjs [--only-missing]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const env = (f) => Object.fromEntries(readFileSync(f, 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, '')]));
const cloud = env('/etc/safa-crm.env');
const local = env('/opt/sbsetup/supabase/.env');
const SRC = (cloud.SUPABASE_URL_CLOUD || cloud.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/, '');
const SRC_KEY = cloud.SUPABASE_SERVICE_ROLE_KEY_CLOUD || cloud.SUPABASE_SERVICE_ROLE_KEY;
const DST = 'http://127.0.0.1:8000';
const DST_KEY = local.SERVICE_ROLE_KEY;
const DONE = '/root/sbmig/storage-done.txt';

const rows = execFileSync('docker', ['exec', 'supabase-db', 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-At', '-F', '\t', '-c',
  "select bucket_id, name, coalesce(metadata->>'mimetype','application/octet-stream') from storage.objects where name not like '%.emptyFolderPlaceholder' order by created_at"],
  { maxBuffer: 1 << 30 }).toString().trim().split('\n').filter(Boolean).map((l) => l.split('\t'));
const done = new Set(existsSync(DONE) ? readFileSync(DONE, 'utf8').split('\n') : []);
const todo = rows.filter(([b, n]) => !done.has(`${b}/${n}`));
console.log(`objects: ${rows.length}, to copy: ${todo.length}`);

const enc = (n) => n.split('/').map(encodeURIComponent).join('/');
let ok = 0, fail = 0, bytes = 0;
const failed = [];
async function one([bucket, name, mime]) {
  const path = `${bucket}/${enc(name)}`;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(`${SRC}/storage/v1/object/${path}`, { headers: { Authorization: `Bearer ${SRC_KEY}`, apikey: SRC_KEY } });
      if (r.status === 404 || r.status === 400) { failed.push(`${bucket}/${name}\tsource ${r.status}`); fail++; return; }
      if (!r.ok) throw new Error(`get ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      const u = await fetch(`${DST}/storage/v1/object/${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${DST_KEY}`, apikey: DST_KEY, 'content-type': mime, 'x-upsert': 'true', 'cache-control': 'max-age=3600' },
        body: buf,
      });
      if (!u.ok) throw new Error(`put ${u.status} ${(await u.text()).slice(0, 120)}`);
      ok++; bytes += buf.length;
      writeFileSync(DONE, `${bucket}/${name}\n`, { flag: 'a' });
      return;
    } catch (e) {
      if (attempt === 3) { failed.push(`${bucket}/${name}\t${e.message}`); fail++; }
      else await new Promise((res) => setTimeout(res, 1000 * attempt));
    }
  }
}
const N = 8;
let i = 0;
const t0 = Date.now();
await Promise.all(Array.from({ length: N }, async () => {
  while (i < todo.length) {
    const x = todo[i++];
    await one(x);
    if ((ok + fail) % 200 === 0) console.log(`${ok + fail}/${todo.length} ok=${ok} fail=${fail} ${(bytes / 1048576).toFixed(0)}MB ${Math.round((Date.now() - t0) / 1000)}s`);
  }
}));
writeFileSync('/root/sbmig/storage-failed.txt', failed.join('\n'));
console.log(`DONE ok=${ok} fail=${fail} ${(bytes / 1048576).toFixed(1)}MB in ${Math.round((Date.now() - t0) / 1000)}s`);
