import { format, formatDistanceToNowStrict, differenceInCalendarDays, isToday, isTomorrow, isYesterday } from 'date-fns';
import { ru } from 'date-fns/locale';

export const money = (v: number | string | null | undefined, currency = '₸') => {
  const n = Number(v ?? 0);
  return `${currency}${n.toLocaleString('ru-RU', { maximumFractionDigits: 2 }).replace(/,/g, ' ')}`;
};

export const dt = (v?: string | null) => (v ? format(new Date(v), 'dd.MM.yyyy HH:mm') : '');
export const d = (v?: string | null) => (v ? format(new Date(v), 'dd.MM.yyyy') : '');
export const time = (v?: string | null) => (v ? format(new Date(v), 'HH:mm') : '');

export const daysSince = (v?: string | null) => (v ? differenceInCalendarDays(new Date(), new Date(v)) : 0);

export const humanDay = (v: string) => {
  const date = new Date(v);
  if (isToday(date)) return 'Сегодня';
  if (isTomorrow(date)) return 'Завтра';
  if (isYesterday(date)) return 'Вчера';
  return format(date, 'd MMMM yyyy', { locale: ru });
};

export const ago = (v: string) => formatDistanceToNowStrict(new Date(v), { locale: ru, addSuffix: true });

export const phoneFmt = (p: string) => {
  const raw = String(p ?? '').replace(/\D/g, '');
  const digits = raw.length >= 10 ? normalizePhone(raw) : raw;
  if (digits.length === 11) return `+${digits[0]} ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  return p;
};

/**
 * Қазақстан/РФ нөмірі → 7XXXXXXXXXX. 8 777…, 777…, +7 777…, +7 8777…, 007… — бәрі +7 болып қабылданады.
 * Ішкі қысқа нөмірлер (3–4 сан) өзгермейді.
 */
export const normalizePhone = (p: string) => {
  let digits = String(p ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith('78')) digits = '7' + digits.slice(2); // +7 8777…
  if (digits.length === 11 && digits.startsWith('8')) digits = '7' + digits.slice(1);
  if (digits.length === 10) digits = '7' + digits;
  return digits;
};

export const fileSize = (n: number) => {
  if (n < 1024) return `${n} Б`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} КБ`;
  return `${(n / 1024 / 1024).toFixed(1)} МБ`;
};

export type Period = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

export function periodRange(p: string, from?: string, to?: string): [Date, Date] {
  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  switch (p) {
    case 'yesterday':
      start.setDate(start.getDate() - 1);
      end.setDate(end.getDate() - 1);
      break;
    case 'week': {
      const day = (start.getDay() + 6) % 7;
      start.setDate(start.getDate() - day);
      break;
    }
    case 'last30':
      start.setDate(start.getDate() - 30);
      break;
    case 'prevweek': {
      const day = (start.getDay() + 6) % 7;
      start.setDate(start.getDate() - day - 7);
      end.setTime(start.getTime() + 7 * 86400000 - 1);
      break;
    }
    case 'month':
      start.setDate(1);
      break;
    case 'prevmonth':
      start.setMonth(start.getMonth() - 1, 1);
      end.setTime(new Date(now.getFullYear(), now.getMonth(), 1).getTime() - 1);
      break;
    case 'quarter':
      start.setMonth(Math.floor(start.getMonth() / 3) * 3, 1);
      break;
    case 'year':
      start.setMonth(0, 1);
      break;
    case 'custom':
      // Тек «по» берілсе — басынан бастап; тек «с» берілсе — бүгінге дейін
      start.setTime(from ? new Date(from + 'T00:00:00').getTime() : new Date('2000-01-01T00:00:00').getTime());
      if (to) end.setTime(new Date(to + 'T23:59:59').getTime());
      break;
  }
  return [start, end];
}

export const PERIOD_OPTIONS: [string, string][] = [
  ['today', 'За сегодня'],
  ['yesterday', 'За вчера'],
  ['last30', 'За последние 30 дней'],
  ['week', 'За эту неделю'],
  ['prevweek', 'За прошлую неделю'],
  ['month', 'За этот месяц'],
  ['prevmonth', 'За прошлый месяц'],
  ['quarter', 'За квартал'],
  ['year', 'За этот год'],
];

/** amoCRM-дегідей: «Сегодня 23:49», «Вчера 18:02», әйтпесе 12.12.2026 */
export const amoDate = (v?: string | null) => {
  if (!v) return '';
  const x = new Date(v);
  const days = differenceInCalendarDays(new Date(), x);
  if (days === 0) return 'Сегодня ' + format(x, 'HH:mm');
  if (days === 1) return 'Вчера ' + format(x, 'HH:mm');
  return format(x, 'dd.MM.yyyy');
};

/** Аты-жөнінен екі бас әріп: «Айгерім Сәрсен» → «АС» */
export function initials(name: string) {
  const w = name.replace(/[+\d()\-\s]+$/, '').trim().split(/\s+/).filter(Boolean);
  if (!w.length) return name.replace(/\D/g, '').slice(-2) || '?';
  return ((w[0][0] ?? '') + (w[1]?.[0] ?? '')).toUpperCase();
}
