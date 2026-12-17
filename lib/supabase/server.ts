import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export async function sbServer() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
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
  const { data } = await supabase.auth.getUser();
  return { supabase, user: data.user };
}
