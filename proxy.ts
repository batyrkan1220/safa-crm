import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { authCookieOptions } from './lib/supabase/cookieDomain';

const PUBLIC = ['/login', '/signup', '/api/signup', '/api/tenant', '/api/tls-ask', '/manifest.webmanifest', '/api/webhooks', '/api/v1', '/api/pbx', '/api/cron', '/forms', '/tg', '/api/tg', '/tel', '/tv/'];
// Ескі адрестер (sslip.io): беттер жаңа доменге бұрылады, ал /api/* (вебхуктар, телефония) сол жерде жұмыс істей береді
const OLD_HOSTS = (process.env.OLD_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
const APP_URL = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/$/, '');

export async function proxy(request: NextRequest) {
  // Ескі хостинг (Render) жабылғанда: барлық сұранысты жаңа серверге бұру (308 — POST сол күйі қалады)
  const host = request.headers.get('host') ?? '';
  const moved = process.env.REDIRECT_ALL_TO || (host.endsWith('.onrender.com') ? 'https://77-110-80-11.sslip.io' : '');
  if (moved) return NextResponse.redirect(moved.replace(/\/$/, '') + request.nextUrl.pathname + request.nextUrl.search, 308);
  if (APP_URL && OLD_HOSTS.includes(host.split(':')[0].toLowerCase()) && !request.nextUrl.pathname.startsWith('/api/')) {
    return NextResponse.redirect(APP_URL + request.nextUrl.pathname + request.nextUrl.search, 308);
  }
  let response = NextResponse.next({ request });
  const path = request.nextUrl.pathname;
  if (path === '/' || PUBLIC.some((p) => path.startsWith(p))) return response;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      ...(authCookieOptions ? { cookieOptions: authCookieOptions } : {}),
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(list) {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // getClaims: JWT-ті жергілікті тексереді (қажет болса сессияны жаңартады) — әр навигацияда Auth-қа бармайды
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims?.sub) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', path);
    return NextResponse.redirect(url);
  }
  // «Лог авторизаций»: бет ашылғанда, бір пайдаланушыдан 10 минутта бір рет жазылады
  if (!path.startsWith('/api') && !request.cookies.get('crm_al')) {
    await logVisit(request, data.claims as Record<string, unknown>, path);
    response.cookies.set('crm_al', '1', { maxAge: 600, httpOnly: true, sameSite: 'lax', path: '/' });
  }
  return response;
}

async function logVisit(request: NextRequest, claims: Record<string, unknown>, path: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return;
  const hdr = { apikey: key, authorization: `Bearer ${key}` };
  let tenant = Number((claims.app_metadata as { tenant_id?: number } | undefined)?.tenant_id);
  if (!tenant) {
    // Ескі аккаунттарда токенде компания жоқ — профильден аламыз
    try {
      const r = await fetch(`${url}/rest/v1/profiles?id=eq.${encodeURIComponent(String(claims.sub))}&select=tenant_id`, { headers: hdr, signal: AbortSignal.timeout(1500) });
      tenant = Number((await r.json())?.[0]?.tenant_id);
    } catch { /* */ }
  }
  if (!tenant) return;
  const h = request.headers;
  const row = {
    tenant_id: tenant,
    user_id: claims.sub,
    kind: 'web',
    page: (h.get('host') ?? '') + path,
    ip: (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || null,
    user_agent: (h.get('user-agent') ?? '').slice(0, 300),
  };
  try {
    await fetch(`${url}/rest/v1/auth_log`, {
      method: 'POST',
      headers: { ...hdr, 'content-type': 'application/json', prefer: 'return=minimal' },
      body: JSON.stringify(row),
      signal: AbortSignal.timeout(1500),
    });
  } catch {
    // Лог жазылмаса да бет ашыла береді
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
};
