export interface V3 {
  x: number;
  y: number;
  z: number;
}

export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};
export const rad = (d: number) => (d * Math.PI) / 180;

/** مولّد عشوائي ببذرة ثابتة: يجعل الجولة قابلة للإعادة في الاختبارات. */
export class Rng {
  private s: number;
  constructor(seed = (Math.random() * 2 ** 32) >>> 0) {
    this.s = seed >>> 0;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  int(n: number) {
    return Math.floor(this.next() * n);
  }
  pick<T>(a: readonly T[]): T {
    return a[this.int(a.length)];
  }
  shuffle<T>(a: readonly T[]): T[] {
    const r = a.slice();
    for (let i = r.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [r[i], r[j]] = [r[j], r[i]];
    }
    return r;
  }
}

/** نابض مخمَّد حرج بحل تحليلي، فيستقر بلا اهتزاز ولا يتأثر بعدد الإطارات. */
export class Spring {
  v = 0;
  constructor(public x = 0, public omega = 60) {}
  step(target: number, dt: number) {
    const w = this.omega;
    const d = this.x - target;
    const c = this.v + w * d;
    const e = Math.exp(-w * dt);
    this.x = target + (d + c * dt) * e;
    this.v = (this.v - w * c * dt) * e;
    return this.x;
  }
  set(x: number) {
    this.x = x;
    this.v = 0;
  }
}

/** نابض يُدفع فيبتعد عن سكونه ثم يعود ويتجاوزه قليلاً، كيدين تتلقيان حملاً. حله تحليلي، فلا يتغير مع عدد الإطارات. */
export class Bounce {
  x = 0;
  v = 0;
  constructor(public omega: number, private readonly damp: number) {}
  /** دفعة تبلغ به من السكون أقصى بُعد قدره peak. */
  push(peak: number) {
    const z = this.damp;
    this.v += peak * this.omega * Math.exp((z / Math.sqrt(1 - z * z)) * Math.acos(z));
  }
  step(dt: number) {
    const { x, v, omega: w, damp: z } = this;
    const wd = w * Math.sqrt(1 - z * z);
    const e = Math.exp(-z * w * dt);
    const c = Math.cos(wd * dt);
    const s = Math.sin(wd * dt) / wd;
    this.x = e * (x * c + (v + z * w * x) * s);
    this.v = e * (v * c - (w * w * x + z * w * v) * s);
  }
  reset() {
    this.x = this.v = 0;
  }
}
