/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Salesbot қозғалтқышы (amoCRM Salesbot сияқты).
 * Таза логика: серверде шын әрекеттерді орындайды (lib/server/salesbot.ts),
 * «Превью бота» дәл осы кодпен браузерде имитация жасайды — нәтиже бірдей.
 */

export type StepType = 'message' | 'internal' | 'pause' | 'condition' | 'action' | 'validator' | 'start_bot' | 'stop';

export interface BotButton { id: string; text: string; next?: string | null }
export interface Cond { field: string; op: string; value?: string }
export interface Rule { id: string; conds: Cond[]; next?: string | null }

export interface Step {
  id: string;
  type: StepType;
  title?: string;
  // message
  text?: string;
  buttons?: BotButton[];
  /** Жауап кез келген басқа мәтін болса (батырмаға сәйкес келмесе) */
  other?: string | null;
  /** Жауап болмаса: қанша секунд күтеді және қайда барады */
  noReply?: { sec: number; next?: string | null } | null;
  /** Жіберу қатесі */
  error?: string | null;
  // internal
  to?: 'responsible' | 'admins';
  // pause
  sec?: number;
  // condition
  rules?: Rule[];
  else?: string | null;
  // action
  action?: 'add_note' | 'change_stage' | 'change_responsible' | 'add_tag' | 'remove_tag' | 'set_field' | 'webhook';
  params?: Record<string, any>;
  // validator
  kind?: 'phone' | 'email' | 'number' | 'any';
  invalid?: string | null;
  // start_bot
  bot_id?: number;
  /** Келесі қадам (жауап күтпейтін блоктарда) */
  next?: string | null;
}

export interface Graph {
  start?: string | null;
  steps: Record<string, Step>;
  /** Конструктордағы блоктардың орны */
  pos?: Record<string, { x: number; y: number }>;
}

export interface RunState {
  step: string | null;
  /** Клиенттің соңғы жауабы (шарт пен валидатор үшін) */
  reply?: string;
  /** Бот осы жүріс ішінде өткен қадамдар саны (цикл қорғанысы) */
  count?: number;
}

export type BotEvent = { kind: 'start' } | { kind: 'reply'; text: string } | { kind: 'timeout' } | { kind: 'timer' };

export interface LeadCtx {
  id?: number;
  name?: string;
  price?: number;
  stage_id?: number;
  pipeline_id?: number;
  responsible_id?: string | null;
  source_id?: number | null;
  custom?: Record<string, any>;
  tags?: string[];
  contact?: { name?: string; phones?: string[]; emails?: string[] } | null;
  channel_label?: string | null;
  messenger?: string | null;
  manager_name?: string | null;
}

/** Ортаға байланысты әрекеттер: серверде — шын, превьюде — имитация */
export interface BotIO {
  lead(): Promise<LeadCtx>;
  send(text: string): Promise<{ ok: boolean; error?: string }>;
  internal(text: string, to: 'responsible' | 'admins'): Promise<void>;
  action(kind: NonNullable<Step['action']>, params: Record<string, any>, reply?: string): Promise<void>;
  startBot(botId: number): Promise<void>;
  log(text: string): void;
}

export interface AdvanceResult {
  state: RunState;
  /** waiting — жауап күтеді; sleeping — таймер; done — аяқталды */
  status: 'waiting' | 'sleeping' | 'done';
  /** Қанша секундтан кейін оятады (жауап болмаса / таймер) */
  wakeIn?: number;
}

const MAX_STEPS = 60;

export const STEP_LABEL: Record<StepType, string> = {
  message: 'Отправить сообщение',
  internal: 'Внутреннее сообщение',
  pause: 'Прерыватель (пауза)',
  condition: 'Условие',
  action: 'Выполнить действие',
  validator: 'Валидатор',
  start_bot: 'Запустить бота',
  stop: 'Остановить бота',
};

export const ACTION_LABEL: Record<NonNullable<Step['action']>, string> = {
  add_note: 'Добавить примечание',
  change_stage: 'Сменить этап сделки',
  change_responsible: 'Сменить ответственного',
  add_tag: 'Добавить тег',
  remove_tag: 'Удалить тег',
  set_field: 'Установить значение поля',
  webhook: 'Отправить webhook',
};

export const OPS: [string, string][] = [
  ['eq', 'Равно'],
  ['neq', 'Не равно'],
  ['contains', 'Содержит'],
  ['not_contains', 'Не содержит'],
  ['empty', 'Пусто'],
  ['not_empty', 'Не пусто'],
  ['gt', 'Больше'],
  ['lt', 'Меньше'],
];

/** {{contact.name}}, {{lead.name}}, {{lead.id}}, {{manager}}, {{reply}} */
export function fillVars(text: string, lead: LeadCtx, reply?: string) {
  return (text ?? '')
    .replace(/\{\{\s*contact\.name\s*\}\}/g, lead.contact?.name ?? '')
    .replace(/\{\{\s*contact\.phone\s*\}\}/g, lead.contact?.phones?.[0] ?? '')
    .replace(/\{\{\s*lead\.name\s*\}\}/g, lead.name ?? '')
    .replace(/\{\{\s*lead\.id\s*\}\}/g, lead.id ? String(lead.id) : '')
    .replace(/\{\{\s*lead\.price\s*\}\}/g, lead.price != null ? String(lead.price) : '')
    .replace(/\{\{\s*manager\s*\}\}/g, lead.manager_name ?? '')
    .replace(/\{\{\s*reply\s*\}\}/g, reply ?? '');
}

/** WhatsApp-та батырма жоқ — нөмірленген тізім ретінде жіберіледі */
export function messageWithButtons(text: string, buttons: BotButton[] = []) {
  const bs = buttons.filter((b) => b.text?.trim());
  if (!bs.length) return text;
  return `${text}\n\n${bs.map((b, i) => `${i + 1}. ${b.text.trim()}`).join('\n')}`;
}

const DIGIT_EMOJI: Record<string, string> = { '1️⃣': '1', '2️⃣': '2', '3️⃣': '3', '4️⃣': '4', '5️⃣': '5', '6️⃣': '6', '7️⃣': '7', '8️⃣': '8', '9️⃣': '9', '🔟': '10' };
const norm = (s: string) =>
  Object.entries(DIGIT_EMOJI)
    .reduce((a, [k, v]) => a.split(k).join(v), String(s ?? ''))
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[«»"'.!?,;:()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Клиент жауабы қай батырмаға сәйкес: «1», «1.», «1️⃣», батырма мәтіні немесе оны қамтыған жауап */
export function matchButton(reply: string, buttons: BotButton[] = []): BotButton | null {
  const bs = buttons.filter((b) => b.text?.trim());
  const r = norm(reply);
  if (!r) return null;
  const num = r.match(/^(\d{1,2})\b/);
  if (num && r.replace(/^\d{1,2}\s*/, '').length <= 2) {
    const b = bs[Number(num[1]) - 1];
    if (b) return b;
  }
  const exact = bs.find((b) => norm(b.text) === r);
  if (exact) return exact;
  // «да, хочу» → «Да»: батырма мәтіні жауаптың басында тұрса
  const starts = bs.filter((b) => norm(b.text).length >= 2 && (r.startsWith(norm(b.text) + ' ') || r === norm(b.text)));
  return starts.length === 1 ? starts[0] : null;
}

function valueOf(field: string, lead: LeadCtx, reply?: string): any {
  if (field === 'message') return reply ?? '';
  if (field === 'tag') return lead.tags ?? [];
  if (field === 'contact.name') return lead.contact?.name ?? '';
  if (field === 'contact.phone') return lead.contact?.phones ?? [];
  if (field === 'contact.email') return lead.contact?.emails ?? [];
  if (field === 'lead.name') return lead.name ?? '';
  if (field === 'price') return lead.price ?? 0;
  if (field === 'stage') return lead.stage_id != null ? String(lead.stage_id) : '';
  if (field === 'pipeline') return lead.pipeline_id != null ? String(lead.pipeline_id) : '';
  if (field === 'responsible') return lead.responsible_id ?? '';
  if (field === 'source') return lead.source_id != null ? String(lead.source_id) : '';
  if (field === 'channel') return lead.channel_label ?? '';
  if (field === 'messenger') return lead.messenger ?? '';
  if (field.startsWith('custom.')) return lead.custom?.[field.slice(7)] ?? '';
  return '';
}

export function checkCond(c: Cond, lead: LeadCtx, reply?: string): boolean {
  const v = valueOf(c.field, lead, reply);
  const want = String(c.value ?? '');
  const list: string[] = Array.isArray(v) ? v.map(String) : [String(v ?? '')];
  const s = list.join(', ');
  const n = (x: string) => norm(x);
  switch (c.op) {
    case 'eq': return list.some((x) => n(x) === n(want));
    case 'neq': return !list.some((x) => n(x) === n(want));
    case 'contains': return want.split('|').map(n).filter(Boolean).some((w) => n(s).includes(w));
    case 'not_contains': return !want.split('|').map(n).filter(Boolean).some((w) => n(s).includes(w));
    case 'empty': return !s.trim();
    case 'not_empty': return !!s.trim();
    case 'gt': return Number(String(s).replace(/[^\d.-]/g, '')) > Number(want);
    case 'lt': return Number(String(s).replace(/[^\d.-]/g, '')) < Number(want);
    default: return false;
  }
}

export function validate(kind: Step['kind'], reply: string): boolean {
  const r = (reply ?? '').trim();
  if (!r) return false;
  if (kind === 'phone') return /^\+?[\d\s()-]{10,18}$/.test(r) && r.replace(/\D/g, '').length >= 10;
  if (kind === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r);
  if (kind === 'number') return /^-?\d+([.,]\d+)?$/.test(r.replace(/\s/g, ''));
  return true;
}

/** Хабар блогы жауап күте ме: батырма, «Другой ответ» не «Нет ответа» бар болса — иә */
export const waitsForReply = (s: Step) => s.type === 'message' && (!!s.buttons?.some((b) => b.text?.trim()) || !!s.other || !!s.noReply);

/**
 * Ботты бір оқиғамен алға жылжыту.
 * start — басынан; reply — клиент жауабы; timeout — жауап болмады; timer — пауза бітті.
 */
export async function advance(graph: Graph, state: RunState, ev: BotEvent, io: BotIO): Promise<AdvanceResult> {
  const steps = graph.steps ?? {};
  let cur: string | null | undefined;
  let reply = state.reply;
  let count = state.count ?? 0;

  if (ev.kind === 'start') {
    cur = graph.start ?? null;
  } else {
    const s = state.step ? steps[state.step] : null;
    if (!s) return { state: { ...state, step: null }, status: 'done' };
    if (ev.kind === 'timer') cur = s.next;
    else if (ev.kind === 'timeout') {
      cur = s.type === 'message' ? s.noReply?.next : null;
      if (s.type === 'message' && !s.noReply?.next) io.log('Нет ответа — бот завершён');
    } else {
      reply = ev.text;
      if (s.type === 'message') {
        const b = matchButton(ev.text, s.buttons);
        if (b) {
          io.log(`Выбрана кнопка «${b.text}»`);
          // {{reply}} және шарттар үшін — клиент «1» жазса да, батырма мәтіні
          reply = b.text.trim();
          cur = b.next;
        } else cur = s.other ?? null;
        if (!b && !s.other) io.log('Ответ не совпал с кнопками — «Другой ответ» не настроен, бот завершён');
      } else cur = s.next;
    }
  }

  const lead = await io.lead();
  while (cur) {
    if (++count > MAX_STEPS) {
      io.log('Остановлено: слишком много шагов подряд (возможен цикл)');
      return { state: { step: null, reply, count }, status: 'done' };
    }
    const s: Step | undefined = steps[cur];
    if (!s) break;
    switch (s.type) {
      case 'message': {
        const body = messageWithButtons(fillVars(s.text ?? '', lead, reply), s.buttons);
        const r = body.trim() ? await io.send(body) : { ok: true };
        if (!r.ok) {
          io.log('Ошибка отправки: ' + (r.error ?? ''));
          cur = s.error ?? null;
          continue;
        }
        if (waitsForReply(s)) {
          const sec = s.noReply ? Math.max(60, Number(s.noReply.sec) || 3600) : 7 * 86400;
          return { state: { step: s.id, reply, count: 0 }, status: 'waiting', wakeIn: sec };
        }
        cur = s.next;
        break;
      }
      case 'internal':
        await io.internal(fillVars(s.text ?? '', lead, reply), s.to ?? 'responsible');
        cur = s.next;
        break;
      case 'pause': {
        const sec = Math.max(0, Number(s.sec) || 0);
        if (sec <= 0) { cur = s.next; break; }
        return { state: { step: s.id, reply, count: 0 }, status: 'sleeping', wakeIn: sec };
      }
      case 'condition': {
        const rule = (s.rules ?? []).find((r) => r.conds?.length && r.conds.every((c) => checkCond(c, lead, reply)));
        cur = rule ? rule.next : s.else;
        io.log(rule ? `Условие выполнено (${(s.rules ?? []).indexOf(rule) + 1})` : 'Ни одно из условий');
        break;
      }
      case 'action':
        if (s.action) {
          await io.action(s.action, s.params ?? {}, reply);
          // Сделка өзгерген соң келесі шарттар жаңа мәнмен тексерілсін
          Object.assign(lead, await io.lead());
        }
        cur = s.next;
        break;
      case 'validator': {
        const ok = validate(s.kind ?? 'any', reply ?? '');
        if (ok && s.params?.field) {
          await io.action('set_field', { field: s.params.field, value: '{{reply}}' }, reply);
          Object.assign(lead, await io.lead());
        }
        io.log(ok ? 'Валидатор: ответ корректный' : 'Валидатор: ответ некорректный');
        cur = ok ? s.next : s.invalid;
        break;
      }
      case 'start_bot':
        if (s.bot_id) await io.startBot(s.bot_id);
        return { state: { step: null, reply, count }, status: 'done' };
      case 'stop':
        return { state: { step: null, reply, count }, status: 'done' };
      default:
        cur = null;
    }
  }
  return { state: { step: null, reply, count }, status: 'done' };
}

/** Іске қосу шарттары */
export type TriggerType =
  | 'conversation_created'
  | 'incoming_message'
  | 'first_message_of_day'
  | 'stage_enter'
  | 'stage_create'
  | 'stage_enter_or_create'
  | 'responsible_change';

export interface Trigger {
  id: string;
  type: TriggerType;
  pipeline_id?: number | null;
  /** Ескі формат: бір этап */
  stage_id?: number | null;
  /** Бірнеше этап; бос — воронканың кез келген этапы */
  stage_ids?: number[];
  /** Тек осы нөмірлерден келген чаттар (channel_label); бос — барлығы */
  channels?: string[];
  delay_min?: number;
  /** «Для всех сделок, у которых»: барлығы орындалса ғана іске қосылады */
  conds?: Cond[];
}

export interface Hours { mode: 'always' | 'custom'; days?: number[]; from?: string; to?: string }

export const TRIGGER_LABEL: Record<TriggerType, string> = {
  conversation_created: 'При создании беседы (первое сообщение клиента)',
  incoming_message: 'При каждом входящем сообщении',
  first_message_of_day: 'При первом входящем сообщении за день',
  stage_enter: 'После перехода сделки в этап',
  stage_create: 'После создания сделки в этапе',
  stage_enter_or_create: 'После перехода или создания сделки в этапе',
  responsible_change: 'При смене ответственного',
};

/** Жұмыс уақыты: 1=Пн … 7=Вс; from/to «10:00» */
export function inHours(h: Hours | null | undefined, now: Date, tz = 'Asia/Almaty') {
  if (!h || h.mode !== 'custom') return true;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
  const wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.find((p) => p.type === 'weekday')?.value ?? '') + 1;
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  const t = hh * 60 + mm;
  const toMin = (s?: string, d = 0) => { const [a, b] = String(s ?? '').split(':').map(Number); return Number.isFinite(a) ? a * 60 + (b || 0) : d; };
  const from = toMin(h.from, 0);
  const to = toMin(h.to, 24 * 60);
  const days = h.days?.length ? h.days : [1, 2, 3, 4, 5, 6, 7];
  if (!days.includes(wd)) return false;
  return from <= to ? t >= from && t < to : t >= from || t < to;
}

/** Блоктан шығатын барлық сілтемелер (конструктор + тексеру үшін) */
export function outputs(s: Step): { key: string; label: string; target?: string | null }[] {
  switch (s.type) {
    case 'message': {
      const bs = (s.buttons ?? []).map((b, i) => ({ key: 'btn:' + b.id, label: b.text?.trim() || `Кнопка ${i + 1}`, target: b.next }));
      const out = [...bs];
      if (!waitsForReply(s)) out.push({ key: 'next', label: 'Далее', target: s.next });
      out.push({ key: 'other', label: 'Другой ответ', target: s.other });
      out.push({ key: 'noReply', label: 'Нет ответа', target: s.noReply?.next });
      out.push({ key: 'error', label: 'Ошибка при отправке', target: s.error });
      return out;
    }
    case 'condition':
      return [...(s.rules ?? []).map((r, i) => ({ key: 'rule:' + r.id, label: `Условие ${i + 1}`, target: r.next })), { key: 'else', label: 'Ни одно из условий', target: s.else }];
    case 'validator':
      return [{ key: 'next', label: 'Корректно', target: s.next }, { key: 'invalid', label: 'Некорректно', target: s.invalid }];
    case 'start_bot':
    case 'stop':
      return [];
    default:
      return [{ key: 'next', label: 'Далее', target: s.next }];
  }
}

/** Шығыс кілті бойынша сілтемені орнату (иммутабельді) */
export function setOutput(s: Step, key: string, target: string | null): Step {
  const n: Step = JSON.parse(JSON.stringify(s));
  if (key === 'next') n.next = target;
  else if (key === 'other') n.other = target;
  else if (key === 'error') n.error = target;
  else if (key === 'else') n.else = target;
  else if (key === 'invalid') n.invalid = target;
  else if (key === 'noReply') n.noReply = target ? { sec: n.noReply?.sec ?? 3600, next: target } : n.noReply ? { ...n.noReply, next: null } : null;
  else if (key.startsWith('btn:')) n.buttons = (n.buttons ?? []).map((b) => (b.id === key.slice(4) ? { ...b, next: target } : b));
  else if (key.startsWith('rule:')) n.rules = (n.rules ?? []).map((r) => (r.id === key.slice(5) ? { ...r, next: target } : r));
  return n;
}

/** Сақтау алдында тексеру: бос хабар, жоқ қадамға сілтеме т.б. */
export function lint(graph: Graph): string[] {
  const errs: string[] = [];
  const steps = graph.steps ?? {};
  if (!graph.start || !steps[graph.start]) errs.push('Не выбран первый шаг: соедините «Запуск бота» с блоком');
  for (const s of Object.values(steps)) {
    const name = `Шаг ${s.title || STEP_LABEL[s.type]}`;
    if (s.type === 'message' && !s.text?.trim()) errs.push(`${name}: пустое сообщение`);
    if (s.type === 'internal' && !s.text?.trim()) errs.push(`${name}: пустой текст`);
    if (s.type === 'action' && s.action === 'change_stage' && !s.params?.stage_id) errs.push(`${name}: не выбран этап`);
    if (s.type === 'action' && (s.action === 'add_tag' || s.action === 'remove_tag') && !s.params?.tag) errs.push(`${name}: не указан тег`);
    if (s.type === 'action' && s.action === 'set_field' && !s.params?.field) errs.push(`${name}: не выбрано поле`);
    if (s.type === 'action' && s.action === 'webhook' && !/^https?:\/\//.test(s.params?.url ?? '')) errs.push(`${name}: неверный URL`);
    if (s.type === 'start_bot' && !s.bot_id) errs.push(`${name}: не выбран бот`);
    if (s.type === 'condition' && (s.rules ?? []).some((r) => !r.conds?.length)) errs.push(`${name}: пустое условие`);
    for (const o of outputs(s)) if (o.target && !steps[o.target]) errs.push(`${name}: ссылка на удалённый шаг`);
  }
  return errs;
}

/** Триггер этаптары (ескі stage_id + жаңа stage_ids) */
export const trigStages = (t: Trigger): number[] => (t.stage_ids?.length ? t.stage_ids : t.stage_id ? [t.stage_id] : []);

export const uid = () => Math.random().toString(36).slice(2, 9);
