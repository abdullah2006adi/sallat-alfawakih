// المحاكاة: القواعد والمؤقت ومدير الرمي والالتقاط. لا رسم هنا ولا صوت، فهي تعمل كما هي في الاختبارات وفي اللعبة.
import { BASKET, FRUIT, LEVELS, ROUND, THROW, THROWERS, type Level, type LevelConfig, type SlotConfig } from '../config';
import { arcAt, arcVelocity, arcVisible, makeArc, wordHidden, type Arc } from './ballistics';
import { Basket } from './basket';
import { FRUITS, isLong, KINDS, type FruitKind } from './fruits';
import { clamp, lerp, Rng, type V3 } from './math';
import { roundSeconds, scoreOf, type Question } from './questions';
import type { View } from './view';

export type Phase = 'countdown' | 'play' | 'review' | 'end';
export type EndReason = 'complete' | 'finished' | 'time' | 'quit';
export type ThrowStyle = 0 | 1 | 2; // من فوق الكتف، وجانبية، ومن أسفل

export interface ThrowPlan {
  id: number;
  thrower: number;
  style: ThrowStyle;
  kind: FruitKind;
  slot: number; // موضعها من مخزون الرامي
  question: number;
  radius: number;
  pickAt: number;
  grabAt: number;
  revealAt: number;
  releaseAt: number;
  word: string;
  correct: boolean;
  start: V3;
  arc: Arc | null;
  waits: number; // مرات تأجيلها حتى لا تحجب كلمة أخرى
  shouted: boolean;
  state: 'planned' | 'grabbed' | 'revealed' | 'released' | 'cancelled';
}

export interface Flight {
  id: number;
  plan: ThrowPlan;
  arc: Arc;
  t0: number;
  radius: number;
  word: string;
  correct: boolean;
  pos: V3;
  prev: V3;
  vel: V3;
  off: { x: number; y: number };
  state: 'flying' | 'caught' | 'bounced' | 'missed' | 'cancelled';
  doneAt: number; // لحظة مغادرة حالة الطيران
}

/** ثمرة حية قرب الرامي: ما يراه اللاعب على الغصن أو الأرض هو نفسه ما يُقطف ويُرمى. */
export interface StockSlot extends SlotConfig {
  kind: FruitKind;
}

export interface QuestionState {
  q: Question;
  got: Set<string>;
  attempts: number;
  attemptsLeft: number;
  wrongCaught: string[];
  thrown: number;
  thrownCorrect: number;
  counts: Map<string, number>;
  ended: 'complete' | 'attempts' | 'time' | null;
}

export interface RoundResult {
  score: number;
  exact: number;
  outOf: number;
  collected: number;
  total: number;
  level: Level;
  secondsUsed: number;
  secondsTotal: number;
  completed: boolean;
  endReason: EndReason;
  review: { text: string; correct: string[]; missing: string[]; wrongCaught: string[] }[];
}

export type SimEvent =
  | { type: 'countdown'; n: number }
  | { type: 'question'; index: number }
  | { type: 'plan'; plan: ThrowPlan }
  | { type: 'grab'; plan: ThrowPlan }
  | { type: 'reveal'; plan: ThrowPlan }
  | { type: 'shout'; plan: ThrowPlan }
  | { type: 'release'; flight: Flight }
  | { type: 'catch'; flight: Flight; correct: boolean; points: number; attemptsLeft: number }
  | { type: 'rim'; flight: Flight }
  | { type: 'miss'; flight: Flight }
  | { type: 'cancel'; plan: ThrowPlan }
  | { type: 'questionEnd'; index: number; reason: 'complete' | 'attempts'; missing: string[] }
  | { type: 'tick'; seconds: number }
  | { type: 'end'; result: RoundResult };

export interface SimOptions {
  questions: Question[];
  level: Level;
  seconds?: number | null;
  view: View;
  seed?: number;
}

/** نقطة انطلاق الثمرة من يد الرامي بحسب نوع الرمية. */
export function releasePoint(thrower: number, style: ThrowStyle): V3 {
  const c = THROWERS[thrower];
  const dy = style === 0 ? 0 : style === 1 ? -0.16 : -0.42;
  const dx = style === 1 ? 0.12 * Math.sign(c.release.x) : 0;
  return { x: c.x + c.release.x + dx, y: c.release.y + dy, z: c.z + c.release.z };
}

export class Sim {
  readonly cfg: LevelConfig;
  readonly level: Level;
  readonly rng: Rng;
  readonly states: QuestionState[];
  readonly secondsTotal: number;
  readonly total: number;
  readonly basket: Basket;
  readonly events: SimEvent[] = [];
  readonly plans: ThrowPlan[] = [];
  readonly flights: Flight[] = [];
  readonly stock: StockSlot[][];
  readonly input = { x: 0, y: 0, held: false };

  view: View;
  time = 0;
  phase: Phase = 'countdown';
  index = 0;
  points = 0;
  timeLeft: number;
  result: RoundResult | null = null;

  private phaseAt = 0;
  private nextRelease: number;
  private ids = 0;
  private lastWord = '';
  private runWrong = 0;
  private runRight = 0;
  private lastTargets: { x: number; y: number }[] = [];
  private lastRight = { x: 0, y: 0, at: -99 };
  private lastBy: number[] = THROWERS.map((_, i) => -90 - i);
  private lastKinds: FruitKind[] = [];
  private lastSlot: number[] = THROWERS.map(() => -1);
  private lastStyle: number[] = THROWERS.map(() => -1);
  private shownTick = 99;
  private shownCount = 99;

  constructor(o: SimOptions) {
    this.level = o.level;
    this.cfg = LEVELS[o.level];
    this.view = o.view;
    this.rng = new Rng(o.seed);
    this.states = o.questions.map((q) => {
      const attempts = q.correct.length + this.cfg.extraAttempts;
      return { q, got: new Set(), attempts, attemptsLeft: attempts, wrongCaught: [], thrown: 0, thrownCorrect: 0, counts: new Map(), ended: null };
    });
    this.total = o.questions.reduce((n, q) => n + q.correct.length, 0);
    this.secondsTotal = roundSeconds(o.questions, o.level, o.seconds ?? null);
    this.timeLeft = this.secondsTotal;
    this.basket = new Basket(o.view);
    this.stock = THROWERS.map((c) => c.slots.map((s) => ({ ...s, kind: '' as FruitKind })));
    this.stock.forEach((slots, i) => slots.forEach((_, k) => this.refill(i, k)));
    this.input.y = this.basket.sy.x;
    this.nextRelease = ROUND.countdown + ROUND.firstThrowDelay;
  }

  get current(): QuestionState {
    return this.states[this.index];
  }

  setView(v: View) {
    this.view = v;
    this.basket.setView(v);
  }

  quit() {
    if (this.phase !== 'end') this.finish('quit');
  }

  step(dt: number) {
    if (this.phase === 'end') {
      this.time += dt;
      this.moveDone(dt);
      return;
    }
    this.time += dt;
    this.basket.step(this.input.x, this.input.y, this.input.held, dt);
    if (this.phase === 'countdown') this.stepCountdown();
    if (this.phase === 'review' && this.time - this.phaseAt >= ROUND.reviewSeconds) this.nextQuestion();
    if (this.result) return; // انتهت الجولة في هذه الخطوة
    if (this.phase === 'play') {
      this.timeLeft -= dt;
      const s = Math.ceil(this.timeLeft - 1e-9);
      if (s <= ROUND.lastSeconds && s < this.shownTick && s > 0) {
        this.shownTick = s;
        this.events.push({ type: 'tick', seconds: s });
      }
      if (this.timeLeft <= 1e-9) {
        this.timeLeft = 0;
        this.current.ended = 'time';
        this.cancelAll();
        this.finish('time');
        return;
      }
    }
    this.planThrows();
    this.stepPlans();
    this.stepFlights(dt);
    this.moveDone(dt);
  }

  // ---------- مراحل الجولة ----------

  private stepCountdown() {
    const left = ROUND.countdown - this.time;
    const n = Math.ceil(left - 1e-9);
    if (n < this.shownCount && n > 0) {
      this.shownCount = n;
      this.events.push({ type: 'countdown', n });
    }
    if (left <= 1e-9) this.startQuestion();
  }

  private startQuestion() {
    this.phase = 'play';
    this.phaseAt = this.time;
    this.nextRelease = Math.max(this.nextRelease, this.time + ROUND.firstThrowDelay - 0.05);
    this.events.push({ type: 'question', index: this.index });
  }

  private endQuestion(reason: 'complete' | 'attempts') {
    const st = this.current;
    st.ended = reason;
    this.cancelAll();
    this.phase = 'review';
    this.phaseAt = this.time;
    this.nextRelease = this.time + ROUND.reviewSeconds + ROUND.firstThrowDelay;
    this.runRight = this.runWrong = 0;
    this.lastWord = '';
    this.events.push({ type: 'questionEnd', index: this.index, reason, missing: st.q.correct.filter((x) => !st.got.has(x)) });
  }

  private nextQuestion() {
    if (this.index + 1 >= this.states.length) {
      this.finish(this.points === this.total ? 'complete' : 'finished');
      return;
    }
    this.index++;
    this.startQuestion();
  }

  private finish(endReason: EndReason) {
    this.cancelAll();
    this.phase = 'end';
    const { score, exact } = scoreOf(this.points, this.total);
    this.result = {
      score,
      exact,
      outOf: ROUND.outOf,
      collected: this.points,
      total: this.total,
      level: this.level,
      secondsUsed: Math.min(this.secondsTotal, Math.ceil(this.secondsTotal - this.timeLeft)),
      secondsTotal: this.secondsTotal,
      completed: this.points === this.total,
      endReason,
      review: this.states.map((s) => ({ text: s.q.text, correct: s.q.correct, missing: s.q.correct.filter((x) => !s.got.has(x)), wrongCaught: s.wrongCaught.slice() })),
    };
    this.events.push({ type: 'end', result: this.result });
  }

  private cancelAll() {
    for (const f of this.flights) {
      if (f.state !== 'flying') continue;
      f.state = 'cancelled';
      f.doneAt = this.time;
    }
    for (const p of this.plans) {
      if (p.state === 'released' || p.state === 'cancelled') continue;
      p.state = 'cancelled';
      this.events.push({ type: 'cancel', plan: p });
    }
    this.plans.length = 0;
  }

  // ---------- مدير الرمي ----------

  /** السؤال الذي ستُرمى له الثمرة القادمة: الحالي، أو التالي أثناء المراجعة والعد التنازلي. */
  private targetQuestion(): number {
    if (this.phase === 'review') return this.index + 1;
    return this.index;
  }

  private planThrows() {
    while (this.time >= this.nextRelease - THROW.lead) {
      const qi = this.targetQuestion();
      if (qi >= this.states.length) return;
      const releaseAt = this.nextRelease;
      const plan = this.makePlan(qi, releaseAt);
      const jitter = 1 + this.rng.range(-THROW.jitter, THROW.jitter);
      this.nextRelease = releaseAt + this.cfg.throwInterval * jitter;
      if (!plan) continue;
      this.plans.push(plan);
      this.events.push({ type: 'plan', plan });
    }
  }

  private makePlan(qi: number, releaseAt: number): ThrowPlan | null {
    const thrower = this.pickThrower(releaseAt);
    const st = this.states[qi];
    // كلمة مبدئية يُختار بها حجم الثمرة، ثم تُثبَّت الكلمة عند ظهورها للاعب
    const left = st.q.correct.filter((x) => !st.got.has(x));
    const pool = this.rng.next() < this.cfg.correctRatio && left.length ? left : st.q.wrong;
    const long = isLong(this.rng.pick(pool));
    const slot = this.pickSlot(thrower, long);
    const kind = this.stock[thrower][slot].kind;
    const radius = lerp(this.view.dMin, this.view.dMax, FRUITS[kind].size) / 2;
    const style = this.pickStyle(thrower, radius);
    const start = releasePoint(thrower, style);
    const pickAt = Math.max(this.time, releaseAt - THROW.lead);
    this.lastBy[thrower] = releaseAt;
    return {
      id: ++this.ids,
      thrower,
      style,
      kind,
      slot,
      question: qi,
      radius,
      pickAt,
      grabAt: releaseAt - THROW.grab,
      revealAt: releaseAt - THROW.reveal,
      releaseAt,
      word: '',
      correct: false,
      start,
      arc: null,
      waits: 0,
      shouted: false,
      state: 'planned',
    };
  }

  /** يتناوب الثلاثة بلا نمط ثابت، مع وقت كافٍ لكل واحد ليكمل دورته. */
  private pickThrower(releaseAt: number): number {
    const need = THROW.lead + 0.3;
    const free = THROWERS.map((_, i) => i).filter((i) => releaseAt - this.lastBy[i] >= need);
    if (free.length === 0) return this.lastBy.indexOf(Math.min(...this.lastBy));
    const weights = free.map((i) => Math.min(8, releaseAt - this.lastBy[i]) ** 2);
    let r = this.rng.next() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < free.length; i++) if ((r -= weights[i]) <= 0) return free[i];
    return free[free.length - 1];
  }

  private pickSlot(thrower: number, long: boolean): number {
    const mine = this.stock[thrower];
    const all = mine.map((_, i) => i);
    const fits = all.filter((i) => !long || FRUITS[mine[i].kind].wide);
    const fresh = fits.filter((i) => i !== this.lastSlot[thrower]);
    const varied = fresh.filter((i) => !this.lastKinds.includes(mine[i].kind));
    const slot = this.rng.pick([varied, fresh, fits, all].find((l) => l.length)!);
    this.lastSlot[thrower] = slot;
    this.lastKinds.push(mine[slot].kind);
    if (this.lastKinds.length > 3) this.lastKinds.shift();
    return slot;
  }

  /** تنبت مكان المقطوفة ثمرة من نوع آخر، ويبقى عند كل رجل ثمرة عريضة جاهزة للكلمات الطويلة. */
  private refill(thrower: number, slot: number) {
    const mine = this.stock[thrower];
    const rest = mine.filter((_, k) => k !== slot).map((s) => s.kind);
    let list = KINDS.filter((k) => FRUITS[k].source === mine[slot].source && k !== mine[slot].kind && !rest.includes(k));
    if (!rest.some((k) => k && FRUITS[k].wide)) list = list.filter((k) => FRUITS[k].wide);
    mine[slot].kind = this.rng.pick(list);
  }

  /** لا تتكرر الرمية نفسها من الرجل نفسه، ولا تُختار رمية تنطلق من خلف الواجهة. */
  private pickStyle(thrower: number, radius: number): ThrowStyle {
    const open = ([0, 1, 2] as ThrowStyle[]).filter((s) => this.view.discVisible(releasePoint(thrower, s), radius * 0.75, 0, -this.view.pitchDown));
    const fresh = open.filter((s) => s !== this.lastStyle[thrower]);
    const style = fresh.length ? this.rng.pick(fresh) : (open[0] ?? 2);
    this.lastStyle[thrower] = style;
    return style;
  }

  private stepPlans() {
    for (let i = 0; i < this.plans.length; i++) {
      const p = this.plans[i];
      if (p.state === 'planned' && this.time >= p.grabAt) {
        p.state = 'grabbed';
        this.refill(p.thrower, p.slot);
        this.events.push({ type: 'grab', plan: p });
      }
      if (p.state === 'grabbed' && this.time >= p.revealAt) {
        if (this.phase !== 'play' || p.question !== this.index || !this.bind(p)) {
          this.postpone(p, 0.15);
          continue;
        }
        p.state = 'revealed';
        this.events.push({ type: 'reveal', plan: p });
      }
      if (p.state === 'revealed' && !p.shouted && this.time >= p.releaseAt - THROW.shout) {
        p.shouted = true;
        this.events.push({ type: 'shout', plan: p });
      }
      if (p.state === 'revealed' && this.time >= p.releaseAt) {
        if (this.flights.filter((f) => f.state === 'flying').length >= this.cfg.maxAirborne) {
          p.releaseAt += 0.05;
          continue;
        }
        this.release(p);
        this.plans.splice(i--, 1);
      }
    }
  }

  /** تأخير قصير لهذه الرمية وما بعدها، فلا تتصادم المواعيد. */
  private postpone(p: ThrowPlan, by: number) {
    for (const q of this.plans) {
      if (q.id < p.id) continue;
      if (q.state === 'planned') q.grabAt += by;
      q.revealAt += by;
      q.releaseAt += by;
      this.lastBy[q.thrower] = Math.max(this.lastBy[q.thrower], q.releaseAt);
    }
    this.nextRelease += by;
  }

  /** يثبّت الكلمة قبيل الرمي: لا كلمة جُمعت، ولا كلمة في الهواء، ولا تكرار متتالٍ. */
  private bind(p: ThrowPlan): boolean {
    const st = this.current;
    const busy = new Set<string>();
    for (const f of this.flights) if (f.state === 'flying') busy.add(f.word);
    for (const q of this.plans) if (q.state === 'revealed') busy.add(q.word);
    const ok = (x: string) => !busy.has(x) && x !== this.lastWord;
    const right = st.q.correct.filter((x) => !st.got.has(x) && ok(x));
    const wrong = st.q.wrong.filter(ok);
    if (!right.length && !wrong.length) return false;
    let wantRight: boolean;
    if (!right.length) wantRight = false;
    else if (!wrong.length) wantRight = true;
    else if (this.runWrong >= THROW.maxRun) wantRight = true;
    else if (this.runRight >= THROW.maxRun) wantRight = false;
    else {
      const ratio = this.cfg.correctRatio;
      // يقترب من النسبة المقررة داخل السؤال الواحد، ويبقى فيه من العشوائية ما يمنع التوقع
      const debt = clamp(ratio * (st.thrown + 1) - st.thrownCorrect, -0.5, 1.5);
      wantRight = this.rng.next() < clamp(lerp(ratio, debt, THROW.balance), 0.08, 0.92);
    }
    if (!wantRight && this.runWrong >= THROW.maxRun) return false;
    const list = wantRight ? right : wrong;
    // الأقل ظهوراً أولاً، ويُفضَّل ما يناسب عرض الثمرة
    const wide = FRUITS[p.kind].wide;
    const rank = (x: string) => (st.counts.get(x) ?? 0) + (isLong(x) && !wide ? 0.8 : 0) + this.rng.next() * 0.7;
    const word = list.map((x) => [x, rank(x)] as const).sort((a, b) => a[1] - b[1])[0][0];
    const { arc, hidden } = this.aim(p, wantRight);
    if (hidden > 0.12 && p.waits++ < 2) return false;
    this.lastTargets.push({ x: arc.target.x, y: arc.target.y });
    if (this.lastTargets.length > 3) this.lastTargets.shift();
    if (wantRight) this.lastRight = { x: arc.target.x, y: arc.target.y, at: p.releaseAt + this.cfg.flightTime };
    p.word = word;
    p.correct = wantRight;
    p.arc = arc;
    st.thrown++;
    if (wantRight) st.thrownCorrect++;
    st.counts.set(word, (st.counts.get(word) ?? 0) + 1);
    this.runRight = wantRight ? this.runRight + 1 : 0;
    this.runWrong = wantRight ? 0 : this.runWrong + 1;
    this.lastWord = word;
    return true;
  }

  /** يختار موضع الوصول: ظاهر طوال الطريق، وبعيد عما قبله، ولا يحجب كلمة أخرى، ويمكن بلوغه. */
  private aim(p: ThrowPlan, correct: boolean): { arc: Arc; hidden: number } {
    const v = this.view;
    const T = this.cfg.flightTime;
    const s = this.cfg.spread;
    const midY = (v.yTop + v.yBottom) / 2;
    const halfY = (v.yTop - v.yBottom) / 2;
    const arrive = p.releaseAt + T;
    const others = this.flights.filter((f) => f.state === 'flying');
    let best: Arc | null = null;
    let bestHidden = 0;
    // إن ضاقت الشاشة بالثمرة الكبيرة، فالمحاولة الثانية بثمرة أصغر قليلاً
    for (const radius of [p.radius, Math.max(v.dMin / 2, p.radius * 0.84)]) {
      let bestScore = -Infinity;
      let found = 0;
      for (let i = 0; i < 72 && found < (others.length ? 40 : 12); i++) {
        const wide = i < 58 ? 1 : 0.5;
        const target = {
          x: this.rng.range(-0.96, 0.96) * v.xMax * s * wide,
          y: midY + this.rng.range(-0.9, 0.9) * halfY * Math.max(0.5, s) * wide,
          z: v.catchZ,
        };
        // القوس المقرر أولاً، ثم الأدنى فالأدنى إن كانت خانة السؤال ستحجب الثمرة
        const heights = [this.rng.range(FRUIT.arcMin, FRUIT.arcMax), FRUIT.arcMin, FRUIT.arcFlat];
        let arc: Arc | null = null;
        let flat = 0;
        for (const h of heights) {
          const a = makeArc(p.start, target, T, h);
          if (arcVisible(v, a, radius * 1.03)) {
            arc = a;
            flat = h < FRUIT.arcMin ? 0.8 : 0;
            break;
          }
        }
        if (!arc) continue;
        found++;
        let score = this.rng.next() * 0.25 - flat;
        this.lastTargets.forEach((l, k) => {
          const d = Math.hypot((l.x - target.x) / v.xMax, (l.y - target.y) / (halfY * 2));
          score += Math.min(1, d) * (k === this.lastTargets.length - 1 ? 0.9 : 0.4);
        });
        const hidden = others.reduce((s, f) => s + wordHidden(v, arc, radius, p.releaseAt, f.arc, f.radius, f.t0), 0);
        score -= 12 * hidden;
        if (correct) {
          const gap = arrive - this.lastRight.at;
          const dist = Math.hypot(target.x - this.lastRight.x, target.y - this.lastRight.y);
          const over = dist - THROW.humanSpeed * gap;
          if (over > 0) score -= 3 + over * 6;
        }
        if (score > bestScore) {
          bestScore = score;
          best = arc;
          bestHidden = hidden;
        }
      }
      p.radius = radius;
      if (best) break;
    }
    return { arc: best ?? makeArc(p.start, { x: 0, y: midY - halfY * 0.4, z: v.catchZ }, T, FRUIT.arcFlat), hidden: bestHidden };
  }

  private release(p: ThrowPlan) {
    p.state = 'released';
    const arc = p.arc!;
    const f: Flight = {
      id: p.id,
      plan: p,
      arc,
      t0: this.time,
      radius: p.radius,
      word: p.word,
      correct: p.correct,
      pos: { ...arc.start },
      prev: { ...arc.start },
      vel: { ...arc.v0 },
      off: { x: 0, y: 0 },
      state: 'flying',
      doneAt: 0,
    };
    this.flights.push(f);
    this.events.push({ type: 'release', flight: f });
  }

  // ---------- الطيران والالتقاط ----------

  private stepFlights(dt: number) {
    const pull = { x: 0, y: 0 };
    for (const f of this.flights) {
      if (f.state !== 'flying') continue;
      const t = this.time - f.t0;
      Object.assign(f.prev, f.pos);
      arcAt(f.arc, t, f.pos);
      this.basket.magnet(f.pos, f.arc.T - t, pull);
      const k = 1 - Math.exp(-dt / 0.07);
      f.off.x += (pull.x - f.off.x) * k;
      f.off.y += (pull.y - f.off.y) * k;
      f.pos.x += f.off.x;
      f.pos.y += f.off.y;
      const hit = this.basket.test(f.prev, f.pos);
      if (hit === 'catch') this.caught(f);
      else if (hit === 'rim') {
        f.state = 'bounced';
        f.doneAt = this.time;
        const side = Math.sign(f.pos.x - this.basket.pos.x) || 1;
        f.vel = { x: side * 0.9, y: 1.5, z: -1.1 };
        this.events.push({ type: 'rim', flight: f });
      } else if (hit === 'pass' || t > f.arc.T + 0.1) {
        f.state = 'missed';
        f.doneAt = this.time;
        f.vel = arcVelocity(f.arc, t);
        this.events.push({ type: 'miss', flight: f });
      }
      if (this.phase !== 'play') return;
    }
  }

  private caught(f: Flight) {
    f.state = 'caught';
    f.doneAt = this.time;
    f.vel = arcVelocity(f.arc, this.time - f.t0);
    const st = this.current;
    st.attemptsLeft--;
    if (f.correct) {
      st.got.add(f.word);
      this.points++;
    } else st.wrongCaught.push(f.word);
    this.events.push({ type: 'catch', flight: f, correct: f.correct, points: this.points, attemptsLeft: st.attemptsLeft });
    if (st.got.size === st.q.correct.length) this.endQuestion('complete');
    else if (st.attemptsLeft <= 0) this.endQuestion('attempts');
  }

  /** حركة ما خرج من الطيران حتى يكتمل تلاشيه، ثم حذفه. */
  private moveDone(dt: number) {
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i];
      if (f.state === 'flying') continue;
      const age = this.time - f.doneAt;
      if (f.state !== 'caught') {
        Object.assign(f.prev, f.pos);
        const drag = Math.exp(-dt / (f.state === 'bounced' ? 0.6 : 0.09));
        f.vel.x *= drag;
        f.vel.z *= drag;
        f.vel.y = f.state === 'bounced' ? f.vel.y - 5 * dt : f.vel.y * drag;
        f.pos.x += f.vel.x * dt;
        f.pos.y += f.vel.y * dt;
        f.pos.z += f.vel.z * dt;
      }
      if (age > 1.2) this.flights.splice(i, 1);
    }
  }
}

/** عدد الخطوات الكافي لإنهاء أي جولة، لتأمين حلقات الاختبار. */
export const maxSteps = (seconds: number, questions: number, dt: number) => Math.ceil((ROUND.countdown + seconds + questions * ROUND.reviewSeconds + 5) / dt);

export { BASKET };
