/** Импорт прогресі — серверде де, бетте де бірдей есептеледі */
type Dict<T = any> = Record<string, T>;

export const STEPS = ['init', 'users', 'structure', 'companies', 'contacts', 'deals', 'deal_contacts', 'comments', 'activities', 'tasks', 'chats', 'verify', 'finish'] as const;
export type Step = (typeof STEPS)[number];

/** Прогресс салмағы (көп уақыт алатын қадамдар ауыр) */
export const WEIGHT: Dict<number> = { users: 2, structure: 1, companies: 4, contacts: 14, deals: 18, deal_contacts: 7, comments: 10, activities: 16, tasks: 6, chats: 16, verify: 6 };
export const STEP_LABEL: Dict<string> = {
  init: 'Подключение', users: 'Сотрудники и отделы', structure: 'Воронки, этапы, поля', companies: 'Компании', contacts: 'Контакты',
  deals: 'Сделки', deal_contacts: 'Связи сделок с контактами', comments: 'Комментарии', activities: 'Звонки, письма, дела',
  tasks: 'Задачи', chats: 'Чаты (открытые линии)', verify: 'Сверка 100%', finish: 'Готово',
};

interface P { step: string | null; totals: Dict<number>; done: Dict<number>; status: string }

/** Жалпы пайыз (қадамдардың салмағы бойынша) */
export function progress(job: P) {
  if (job.status === 'done') return 100;
  const idx = STEPS.indexOf((job.step ?? 'init') as Step);
  let sum = 0;
  let got = 0;
  for (const [k, w] of Object.entries(WEIGHT)) {
    sum += w;
    const si = STEPS.indexOf(k as Step);
    if (si < idx) got += w;
    else if (si === idx) {
      const t = Number(job.totals?.[k] ?? 0);
      got += t > 0 ? w * Math.min(1, Number(job.done?.[k] ?? 0) / t) : 0;
    }
  }
  return Math.min(99, Math.floor((got / sum) * 100));
}

/** Нақтылық: Битрикстегі жазбалардың қаншасы SAFA-да расталды (%) */
export const ACCURACY_KEYS = ['users', 'companies', 'contacts', 'deals', 'activities', 'tasks', 'chats'];
export function accuracy(job: Pick<P, 'totals' | 'done'>) {
  let t = 0;
  let d = 0;
  for (const k of ACCURACY_KEYS) {
    const tt = Number(job.totals?.[k] ?? 0);
    t += tt;
    d += Math.min(Number(job.done?.[k] ?? 0), tt);
  }
  return t ? Math.floor((d / t) * 1000) / 10 : 0;
}
