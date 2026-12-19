import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { authCookieOptions } from './cookieDomain';

export async function sbServer() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      ...(authCookieOptions ? { cookieOptions: authCookieOptions } : {}),
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(list) {
          try {
            list.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Server Component ішінен шақырылса — proxy жаңартады
          }
        },
      },
    },
  );
}

export async function requireUser() {
  const supabase = await sbServer();
  // getClaims: JWT жергілікті тексеріледі (Auth серверіне әр бетте сұраныс жібермейді) — беттер тезірек ашылады
  const { data } = await supabase.auth.getClaims();
  const c = data?.claims;
  return { supabase, user: c?.sub ? { id: c.sub as string, email: (c.email as string | undefined) ?? null } : null };
}
