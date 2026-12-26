/**
 * Менеджерлерді отдел (команда) бойынша топтау — барлық тізімдерде (MultiSelect, Select) өзі қолданылады.
 * RefsProvider жүктелгенде setUserGroups шақырылады; тізім опциялары қолданушы id-лары болса — отделдермен шығады.
 */
type G = { name: string; sort: number };
let byUser = new Map<string, G>();
let hasGroups = false;
const NO_GROUP: G = { name: 'Без отдела', sort: 1e9 };

export function setUserGroups(profiles: { id: string; group_id: number | null }[], groups: { id: number; name: string; sort?: number | null }[]) {
  const gm = new Map(groups.map((g, i) => [g.id, { name: g.name, sort: g.sort ?? i }]));
  byUser = new Map(profiles.map((p) => [p.id, (p.group_id != null && gm.get(p.group_id)) || NO_GROUP]));
  hasGroups = groups.length > 0;
}

export type Grouped<T> = { name: string | null; items: [T, string][] }[];

/** Опциялар қолданушылар болса — отделдерге бөледі (басқа мәндер, мысалы «Все», ең басында топсыз қалады). Әйтпесе null. */
export function groupUserOptions<T extends string | number>(options: [T, string][]): Grouped<T> | null {
  if (!hasGroups || options.length < 2) return null;
  const users = options.filter(([v]) => byUser.has(String(v)));
  if (users.length < 2 || users.length < options.length * 0.6) return null;
  const head = options.filter(([v]) => !byUser.has(String(v)));
  const map = new Map<string, { g: G; items: [T, string][] }>();
  for (const o of users) {
    const g = byUser.get(String(o[0]))!;
    if (!map.has(g.name)) map.set(g.name, { g, items: [] });
    map.get(g.name)!.items.push(o);
  }
  const groups = [...map.values()].sort((a, b) => a.g.sort - b.g.sort || a.g.name.localeCompare(b.g.name));
  if (groups.length < 2 && groups[0]?.g === NO_GROUP) return null;
  return [...(head.length ? [{ name: null, items: head }] : []), ...groups.map((x) => ({ name: x.g.name, items: x.items }))];
}
