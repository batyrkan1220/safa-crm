/** Домен қосылғанда сессия барлық субдоменде ортақ болсын (.domain.com). Домен жоқ болса — әдепкі. */
export const authCookieOptions = process.env.NEXT_PUBLIC_ROOT_DOMAIN ? { domain: '.' + process.env.NEXT_PUBLIC_ROOT_DOMAIN, path: '/', sameSite: 'lax' as const, secure: true } : undefined;
