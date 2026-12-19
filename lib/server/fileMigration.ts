/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Бір реттік көшіру: SaaS-қа дейін жүктелген файлдар (chat/…, avatars/…, lead/…) → safa/… папкасына.
 * Cron әр айналымда бөлігін көшіреді; бәрі біткенде system_state-ке белгі қойылады.
 * Әр файл көшкен соң DB-дағы жолдар (files, messages, notes) және аватар сілтемелері жаңартылады.
 */
import { sbAdmin } from '../supabase/admin';
import { logServerError } from './errors';

const LEGACY = ['chat', 'avatars', 'common', 'lead', 'contact', 'company', 'task', 'conversation', 'file', 'logo'];
const DONE_KEY = 'files_moved_to_safa';
const BUCKET = 'crm-files';

async function listAll(admin: ReturnType<typeof sbAdmin>, prefix: string, out: string[], max: number) {
  for (let offset = 0; out.length < max; offset += 1000) {
    const { data, error } = await admin.storage.from(BUCKET).list(prefix, { limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`list ${prefix}: ${error.message}`);
    for (const it of data ?? []) {
      if (out.length >= max) break;
      const full = `${prefix}/${it.name}`;
      if (it.id === null) await listAll(admin, full, out, max); // папка
      else out.push(full);
    }
    if (!data || data.length < 1000) break;
  }
}

export async function migrateLegacyFiles(maxFiles = 150) {
  const admin = sbAdmin();
  const { data: st } = await admin.from('system_state').select('value').eq('key', DONE_KEY).maybeSingle();
  if ((st?.value as any)?.done) return 0;
  const { data: safa } = await admin.from('tenants').select('id, slug').eq('slug', 'safa').maybeSingle();
  if (!safa) return 0;
  const files: string[] = [];
  for (const top of LEGACY) {
    if (files.length >= maxFiles) break;
    await listAll(admin, top, files, maxFiles);
  }
  let moved = 0;
  for (const oldPath of files) {
    const newPath = `${safa.slug}/${oldPath}`;
    try {
      const { error } = await admin.storage.from(BUCKET).move(oldPath, newPath);
      if (error && !/exists/i.test(error.message)) throw new Error(error.message);
      if (error) await admin.storage.from(BUCKET).remove([oldPath]); // көшірмесі бұрын жасалған
      const { error: e2 } = await admin.rpc('tenant_relink_path', { p_old: oldPath, p_new: newPath });
      if (e2) throw new Error(e2.message);
      // Ұзақ мерзімді сілтемесі бар аватарлар — жаңа сілтеме
      if (oldPath.startsWith('avatars/')) {
        const { data: signed } = await admin.storage.from(BUCKET).createSignedUrl(newPath, 60 * 60 * 24 * 365 * 5);
        if (signed?.signedUrl) {
          const like = `%/${BUCKET}/${oldPath}?%`;
          await admin.from('profiles').update({ avatar_url: signed.signedUrl }).like('avatar_url', like);
          await admin.from('conversations').update({ avatar_url: signed.signedUrl }).like('avatar_url', like);
        }
      }
      moved++;
    } catch (e) {
      await logServerError('file-migration', e, { path: oldPath, tenant_id: safa.id });
    }
  }
  if (files.length === 0) await admin.from('system_state').upsert({ key: DONE_KEY, value: { done: true, at: new Date().toISOString() } });
  return moved;
}
