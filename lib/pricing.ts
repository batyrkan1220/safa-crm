/** uCRM бағасы: бір қолданушыға (аккаунтқа) айына, қолданушы санына қарай.
 *  10-ға дейін — 3 800 ₸, 50-ге дейін — 3 500 ₸, 100-ге дейін және одан көп — 3 000 ₸. */
export const PRICE_TIERS: { upTo: number | null; rate: number; label: string }[] = [
  { upTo: 10, rate: 3800, label: 'до 10 пользователей' },
  { upTo: 50, rate: 3500, label: '11–50 пользователей' },
  { upTo: 100, rate: 3000, label: '51–100 пользователей' },
  { upTo: null, rate: 3000, label: 'более 100 пользователей' },
];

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
