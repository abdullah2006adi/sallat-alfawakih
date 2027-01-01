// الربط بالدرس: استقبال الأسئلة وإعادة الدرجة عبر postMessage. تفاصيل الصيغة في Docs/LESSON_BRIDGE.md
import { BRIDGE, type Level } from '../config';
import { parseLesson, SAMPLE_LESSON, type LessonSet, type RejectedQuestion } from '../core/questions';
import type { RoundResult } from '../core/sim';

export interface ResultMessage {
  type: 'result';
  score: number;
  outOf: number;
  collected: number;
  total: number;
  level: Level;
  secondsUsed: number;
  completed: boolean;
  rejectedQuestions: { index: number; text: string; reason: RejectedQuestion['reason'] }[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** المسموح: نطاق مسجل في الإعدادات، أو درس معزول هو النافذة الأم نفسها. */
export function trusted(origin: string, fromParent: boolean, allowed: readonly string[] = BRIDGE.origins, sandbox: boolean = BRIDGE.allowSandboxedParent): boolean {
  if (!fromParent) return false;
  if (origin === 'null') return sandbox;
  return allowed.some((a) => {
    if (origin === a) return true;
    // http://localhost بلا منفذ يشمل كل منافذه، للتجربة المحلية فقط
    return /^http:\/\/(localhost|127\.0\.0\.1)$/.test(a) && origin.startsWith(`${a}:`) && /^\d+$/.test(origin.slice(a.length + 1));
  });
}

/** صيغة ألعاب المنصة الحالية {bins, items, good} تُحوَّل إلى صيغة هذه اللعبة. */
export function fromPlatform(cfg: Record<string, unknown>): unknown {
  const { bins, items, good } = cfg;
  if (!Array.isArray(bins) || !Array.isArray(items)) return cfg;
  const text = (v: unknown) => (typeof v === 'string' ? v : isObj(v) ? String(v.t ?? v.text ?? v.name ?? '') : '');
  const of = (test: (b: number) => boolean) => items.filter((i) => isObj(i) && test(Number(i.b))).map((i) => text(isObj(i) ? i.t : i));
  const targets = typeof good === 'number' ? [good] : bins.map((_, i) => i);
  return {
    type: 'start',
    level: cfg.level,
    seconds: cfg.seconds,
    questions: targets.map((b) => ({ text: typeof cfg.q === 'string' ? cfg.q : text(bins[b]), correct: of((x) => x === b), wrong: of((x) => x !== b) })),
  };
}

export class Bridge {
  private target = '*';
  private readonly parent: Window | null;
  private lastSent = '';
  private arrived: (() => void) | null = null;
  onLesson: ((set: LessonSet) => void) | null = null;

  constructor() {
    this.parent = window.parent !== window ? window.parent : null;
    addEventListener('message', (e) => {
      if (!isObj(e.data) || e.data.type !== 'start') return;
      if (!trusted(e.origin, e.source !== null && e.source === this.parent)) return;
      this.target = e.origin === 'null' ? '*' : e.origin; // النطاق المعزول لا يُخاطَب باسمه
      this.open(e.data);
    });
  }

  get embedded(): boolean {
    return this.parent !== null;
  }

  /** ينتظر أسئلة الدرس مدة محدودة. وإن وصلت قبل السؤال عنها عاد فوراً. */
  lesson(ms: number): Promise<void> {
    if (!this.parent || this.lastSent) return Promise.resolve();
    return new Promise((done) => {
      this.arrived = done;
      setTimeout(done, ms);
    });
  }

  private open(data: unknown) {
    // قد يعيد الدرس الرسالة نفسها للتأكد من وصولها، فلا تُقطع جولة بدأت
    const key = JSON.stringify(data);
    if (key === this.lastSent) return;
    this.lastSent = key;
    const set = parseLesson(isObj(data) && 'bins' in data ? fromPlatform(data) : data);
    if (set.error) this.send({ type: 'unplayable', reason: set.error, rejectedQuestions: brief(set.rejected) });
    else if (set.rejected.length) this.send({ type: 'rejected', rejectedQuestions: brief(set.rejected) });
    this.onLesson?.(set);
    this.arrived?.();
  }

  /** يعلن الجاهزية للدرس. وما لم يصل منه شيء، فالأسئلة المكتوبة في الصفحة. */
  ready() {
    this.send({ type: 'ready', game: 'fruit-basket', version: 1 });
  }

  /** الأسئلة المكتوبة في وسم الصفحة، ثم أسئلة التجربة. */
  page(): unknown {
    const tag = document.getElementById('lesson')?.textContent?.trim();
    if (!tag) return SAMPLE_LESSON;
    try {
      const data: unknown = JSON.parse(tag);
      return isObj(data) && 'bins' in data ? fromPlatform(data) : data;
    } catch {
      return undefined;
    }
  }

  local(): LessonSet {
    const data = this.page();
    return data === undefined ? { ...parseLesson(null), error: 'أسئلة الصفحة مكتوبة بصيغة غير صحيحة.' } : parseLesson(data);
  }

  result(r: RoundResult, rejected: RejectedQuestion[]): ResultMessage {
    const m: ResultMessage = {
      type: 'result',
      score: r.score,
      outOf: r.outOf,
      collected: r.collected,
      total: r.total,
      level: r.level,
      secondsUsed: r.secondsUsed,
      completed: r.completed,
      rejectedQuestions: brief(rejected),
    };
    this.send(m);
    return m;
  }

  /** اللعبة لا تعمل على هذا الجهاز، أياً كانت الأسئلة. */
  unplayable(reason: string) {
    this.send({ type: 'unplayable', reason, rejectedQuestions: [] });
  }

  /** ضغط اللاعب «تابع الدرس». */
  proceed() {
    this.send({ type: 'continue' });
  }

  private send(m: object) {
    this.parent?.postMessage(m, this.target);
  }
}

const brief = (list: RejectedQuestion[]) => list.map(({ index, text, reason }) => ({ index, text, reason }));
