'use client';
import { createBrowserClient } from '@supabase/ssr';
import { authCookieOptions } from './cookieDomain';

let client: ReturnType<typeof createBrowserClient> | null = null;

export function sb() {
  if (!client) {
    client = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      authCookieOptions ? { cookieOptions: authCookieOptions } : undefined,
    );
  }
  return client;
}
