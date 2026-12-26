/** uCRM бағасы: бір қолданушыға (аккаунтқа) айына, қолданушы санына қарай.
 *  1–10 — 3 800 ₸, 11–50 — 3 500 ₸, 51–100 — 3 000 ₸, 100-ден көп — жеке келісім бойынша. */
export const PRICE_TIERS: { upTo: number | null; rate: number; label: string; custom?: boolean }[] = [
  { upTo: 10, rate: 3800, label: '1–10 пользователей' },
  { upTo: 50, rate: 3500, label: '11–50 пользователей' },
  { upTo: 100, rate: 3000, label: '51–100 пользователей' },
  // 100-ден көп — жеке келісім (есептеу үшін базалық баға 3 000 ₸, нақты сома төлем жазғанда қойылады)
  { upTo: null, rate: 3000, label: 'более 100 пользователей', custom: true },
];

/** 100-ден көп — баға жеке келісіледі */
export const isCustom = (users: number) => users > 100;

/** Бір қолданушының айлық бағасы (жалпы санға қарай) */
export function seatRate(users: number): number {
  const n = Math.max(1, Math.floor(users || 1));
  return (PRICE_TIERS.find((t) => t.upTo === null || n <= t.upTo) ?? PRICE_TIERS[PRICE_TIERS.length - 1]).rate;
}

/** Компанияның айлық төлемі */
export function seatMonthly(users: number): number {
  const n = Math.max(1, Math.floor(users || 1));
  return n * seatRate(n);
}

/** Қолданушыға төленетін тариф коды */
export const SEAT_PLAN = 'standard';

/** Қосымша арналар — айына, әрқайсысы үшін: WhatsApp нөмірі және телефония желісі (нөмір) */
export const CHANNEL_PRICE = 5000;

/** Компанияның толық айлық төлемі: қолданушылар + WhatsApp нөмірлері + телефония желілері */
export function companyMonthly(users: number, wa = 0, lines = 0): number {
  return seatMonthly(users) + (Math.max(0, wa) + Math.max(0, lines)) * CHANNEL_PRICE;
}
