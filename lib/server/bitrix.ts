/**
 * Битрикс24 REST клиенті (входящий вебхук арқылы).
 * - Секундына ~2 сұраныс шегін ұстайды, QUERY_LIMIT_EXCEEDED болса күтіп қайталайды.
 * - batch: бір сұраныста 50 команда (тізімдерді 2500 жолдан алу).
 */

export class BitrixError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** PHP http_build_query сияқты: {filter: {'>ID': 5}, select: ['ID']} → filter[>ID]=5&select[0]=ID */
export function qs(obj: unknown, prefix = ''): string {
  const out: string[] = [];
  const walk = (v: unknown, key: string) => {
    if (v === undefined) return;
    if (v === null) out.push(`${encodeURIComponent(key)}=`);
    else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${key}[${i}]`));
    else if (typeof v === 'object') Object.entries(v as Record<string, unknown>).forEach(([k, x]) => walk(x, key ? `${key}[${k}]` : k));
    // batch ішіндегі $result[...] сілтемесі кодталмайды — әйтпесе Битрикс оны алмастырмайды
    else if (typeof v === 'string' && v.startsWith('$result[')) out.push(`${encodeURIComponent(key)}=${v}`);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(typeof v === 'boolean' ? (v ? 'Y' : 'N') : String(v))}`);
  };
  walk(obj, prefix);
  return out.join('&');
}

export type BatchCmd = [method: string, params?: Record<string, unknown>];
export interface BatchResult {
  result: Record<string, any>;
  errors: Record<string, any>;
  total: Record<string, number>;
  next: Record<string, number>;
}

export class Bitrix {
  private last = 0;
  readonly origin: string;
  constructor(private webhook: string) {
    this.webhook = webhook.trim().replace(/\/*$/, '/');
    this.origin = new URL(this.webhook).origin;
  }

  /** Вебхук сілтемесін тексеру: https://<портал>/rest/<user>/<кілт>/ */
  static valid(url: string) {
    try {
      const u = new URL(url.trim());
      return u.protocol === 'https:' && /^\/rest\/\d+\/[A-Za-z0-9]+\/?$/.test(u.pathname);
    } catch {
      return false;
    }
  }

  private async throttle() {
    const wait = this.last + 520 - Date.now();
    if (wait > 0) await sleep(wait);
    this.last = Date.now();
  }

  async raw(method: string, params: Record<string, unknown> = {}): Promise<any> {
    for (let attempt = 0; ; attempt++) {
      await this.throttle();
      let r: Response;
      try {
        r = await fetch(`${this.webhook}${method}.json`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(params),
          signal: AbortSignal.timeout(60000),
        });
      } catch (e) {
        if (attempt < 4) { await sleep(1500 * (attempt + 1)); continue; }
        throw new BitrixError('NETWORK', `Битрикс недоступен: ${(e as Error).message}`);
      }
      const j: any = await r.json().catch(() => null);
      if (j?.error) {
        if ((j.error === 'QUERY_LIMIT_EXCEEDED' || r.status === 503) && attempt < 8) { await sleep(1200 * (attempt + 1)); continue; }
        throw new BitrixError(String(j.error), String(j.error_description || j.error));
      }
      if (!r.ok || !j) {
        if (r.status >= 500 && attempt < 4) { await sleep(1500 * (attempt + 1)); continue; }
        throw new BitrixError(`HTTP_${r.status}`, `Битрикс ответил ${r.status}`);
      }
      return j;
    }
  }

  async call<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    return (await this.raw(method, params)).result as T;
  }

  /** 50-ге дейін команда бір сұраныста */
  async batch(cmds: Record<string, BatchCmd>): Promise<BatchResult> {
    const cmd: Record<string, string> = {};
    for (const [k, [m, p]] of Object.entries(cmds)) cmd[k] = p && Object.keys(p).length ? `${m}?${qs(p)}` : m;
    const j = await this.raw('batch', { halt: 0, cmd });
    const r = j.result ?? {};
    const arr = (x: any) => (Array.isArray(x) ? {} : x ?? {});
    return { result: arr(r.result), errors: arr(r.result_error), total: arr(r.result_total), next: arr(r.result_next) };
  }

  /** Жалпы саны (тізімнің бірінші беті) */
  async total(method: string, params: Record<string, unknown> = {}) {
    const j = await this.raw(method, { ...params, start: 0 });
    return Number(j.total ?? (Array.isArray(j.result) ? j.result.length : 0)) || 0;
  }

  /**
   * Тізімді offset бойынша оқу: from-нан бастап 50 беттен ең көбі pages бет (batch).
   * Қайтарады: жолдар және келесі offset (null — соңы).
   */
  async listPages(method: string, params: Record<string, unknown>, from: number, pages = 50, pick: (r: any) => any[] = (r) => r) {
    const cmds: Record<string, BatchCmd> = {};
    for (let i = 0; i < pages; i++) cmds[`p${i}`] = [method, { ...params, start: from + i * 50 }];
    const b = await this.batch(cmds);
    const rows: any[] = [];
    let end = false;
    for (let i = 0; i < pages; i++) {
      if (b.errors[`p${i}`]) throw new BitrixError('BATCH', `${method}: ${JSON.stringify(b.errors[`p${i}`]).slice(0, 300)}`);
      const part = pick(b.result[`p${i}`]) ?? [];
      rows.push(...part);
      if (part.length < 50) { end = true; break; }
    }
    return { rows, next: end ? null : from + pages * 50 };
  }

  /**
   * Жылдам оқу (keyset): «ID > соңғы ID» сүзгісімен, start=-1 (жалпы санды есептемейді).
   * Терең offset-тегі баяулық жоқ — 400 000-ыншы жазбаны оқу да бірінші беттей тез.
   * Бір batch ішінде беттер бір-біріне $result сілтемесімен тізбектеледі.
   */
  async listAfterId(method: string, params: Record<string, any>, afterId: number, pages = 10) {
    const cmds: Record<string, BatchCmd> = {};
    for (let i = 0; i < pages; i++) {
      const prev = i === 0 ? afterId : `$result[p${i - 1}][49][ID]`;
      cmds[`p${i}`] = [method, { ...params, order: { ID: 'ASC' }, filter: { ...(params.filter ?? {}), '>ID': prev }, start: -1 }];
    }
    const b = await this.batch(cmds);
    const rows: any[] = [];
    let end = false;
    let refsOk = true;
    let prevLast = afterId;
    for (let i = 0; i < pages; i++) {
      const part = b.result[`p${i}`];
      if (!Array.isArray(part)) {
        if (i === 0) throw new BitrixError('BATCH', `${method}: ${JSON.stringify(b.errors[`p${i}`] ?? 'empty').slice(0, 300)}`);
        refsOk = false; // толық беттен кейін сілтеме істемеді — соңы емес, келесі айналымда жалғасады
        break;
      }
      // Сүзгі/сілтеме дұрыс істемесе (ID өспесе) — бұл бетті тастаймыз, сілтемесіз режимге көшеміз
      if (part.length && Number(part[0].ID) <= prevLast) { refsOk = false; break; }
      rows.push(...part);
      if (part.length) prevLast = Number(part[part.length - 1].ID);
      if (part.length < 50) { end = true; break; }
    }
    const last = rows.length ? Number(rows[rows.length - 1].ID) : afterId;
    return { rows, last, end, refsOk };
  }
}
