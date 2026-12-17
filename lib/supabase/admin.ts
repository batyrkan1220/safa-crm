import { createClient } from '@supabase/supabase-js';

/** Тек серверде: webhook, cron, сыртқы API. RLS-ті айналып өтеді. */
export function sbAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_SERVICE_ROLE_KEY орнатылмаған');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
