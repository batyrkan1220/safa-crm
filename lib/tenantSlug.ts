/** Компания адресі (slug) ережелері — тіркеуде де, бетте де бірдей */
export const RESERVED_SLUGS = new Set(['www', 'app', 'api', 'admin', 'mail', 'smtp', 'ftp', 'static', 'cdn', 'assets', 'login', 'signup', 'auth', 'dashboard', 'support', 'help', 'blog', 'docs', 'status', 'test', 'demo', 'crm', 'root', 'system']);
export const TRIAL_DAYS = 14;

export function slugOk(slug: string) {
  return /^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$/.test(slug) && slug.length >= 3 && !RESERVED_SLUGS.has(slug);
}

/** Атаудан адрес ұсыну: «Safa Group» → safa-group (кириллица латынға) */
const TR: Record<string, string> = { а: 'a', ә: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', қ: 'k', л: 'l', м: 'm', н: 'n', ң: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ұ: 'u', ү: 'u', ф: 'f', х: 'h', һ: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'y', і: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya' };
export function suggestSlug(name: string) {
  return name
    .toLowerCase()
    .split('')
    .map((ch) => TR[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}
