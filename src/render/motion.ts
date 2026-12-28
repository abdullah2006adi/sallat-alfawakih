// أوصاف الرميات الثلاث: وقفات الجسم، ومسار الثمرة، واتجاه الكفين. الزمن نسبةً إلى لحظة الانطلاق.
// الفضاء فضاء الرجل: س الموجب يساره، وع الموجب أمامه. الأطوال لرجل طوله 1.75 م وتُضبط على طول كل واحد.
import { rad } from '../core/math';

/** قيم الجسم: إزاحة الحوض (م)، ثم دوران الحوض والصدر (درجة: ميل، والتفات، وانحناء جانبي)، ثم رفع الكعبين، ثم رفع الكتفين. */
export const BODY = ['sx', 'sy', 'sz', 'hx', 'hy', 'hz', 'tx', 'ty', 'tz', 'heelL', 'heelR', 'shrug'] as const;
export type BodyKey = (typeof BODY)[number];
const isAngle = (k: BodyKey) => k[0] === 'h' || k[0] === 't';
export const body = (o: Partial<Record<BodyKey, number>>): number[] => BODY.map((k) => (isAngle(k) ? rad(o[k] ?? 0) : (o[k] ?? 0)));
export const STILL = body({});
/** الحوض يسبق، والصدر يتبعه، والكتفان آخراً. */
export const BODY_LAG = BODY.map((k) => (k[0] === 's' && k !== 'shrug' ? -0.05 : k[0] === 'h' ? -0.06 : k === 'shrug' ? 0.02 : 0));

type P = [number, number, number];
/** وقفة كف: اتجاه الراحة إلى الثمرة، واتجاه الأصابع، وجهة المرفق. */
export interface Grip {
  n: P;
  f: P;
  e: P;
}
const grip = (n: P, f: P, e: P): Grip => ({ n, f, e });
export const mirror = (g: Grip): Grip => ({ n: [-g.n[0], g.n[1], g.n[2]], f: [-g.f[0], g.f[1], g.f[2]], e: [-g.e[0], g.e[1], g.e[2]] });

export interface Hands {
  mid: P; // مسار الثمرة من الصدر إلى أقصى التلويح
  wind: P;
  grips: { wind: Grip; release: Grip; follow: Grip };
  follow: P; // موضع الراحة بعد الانطلاق
}
export interface Style {
  wind: number[];
  release: number[];
  follow: number[];
  stride: number; // خطوة القدم اليسرى إلى الأمام
  one: Hands;
  two: Hands;
  /** الذراع اليسرى حين لا تمسك: موضع راحتها نسبةً إلى الكتف الأيسر. */
  free: { wind: P; release: P; follow: P };
}

export const HOLD = {
  body: body({ sy: -0.012, hy: -5, tx: 3, ty: -5 }),
  one: { at: [-0.14, 1.17, 0.31] as P, grip: grip([0.15, 0.97, 0.1], [0.35, -0.1, 0.93], [-0.65, -0.7, -0.25]) },
  two: { at: [-0.03, 1.1, 0.33] as P, grip: grip([0.76, 0.62, 0.2], [0.3, -0.35, 0.88], [-0.75, -0.6, -0.25]) },
};

export const STYLES: Style[] = [
  {
    // من فوق الكتف
    wind: body({ sx: -0.055, sy: -0.03, sz: -0.05, hx: -4, hy: -22, hz: 3, tx: -9, ty: -27, tz: 6, heelL: 12, shrug: 0.4 }),
    release: body({ sx: 0.02, sy: -0.035, sz: 0.1, hx: 5, hy: 12, tx: 9, ty: 15, tz: -4, heelR: 26, shrug: 0.3 }),
    follow: body({ sx: 0.04, sy: -0.05, sz: 0.14, hx: 11, hy: 20, tx: 20, ty: 22, tz: -5, heelR: 38 }),
    stride: 0.2,
    one: {
      mid: [-0.37, 1.36, 0.12],
      wind: [-0.37, 1.61, -0.15],
      grips: {
        wind: grip([0.12, 0.62, 0.77], [-0.2, 0.76, -0.62], [-0.85, -0.4, -0.35]),
        release: grip([0.05, 0.12, 0.99], [0, 0.99, -0.12], [-0.65, -0.75, 0.05]),
        follow: grip([0.25, -0.85, -0.2], [0.15, -0.35, 0.92], [-0.8, -0.2, 0.1]),
      },
      follow: [0.09, 0.98, 0.45],
    },
    two: {
      mid: [-0.2, 1.36, 0.27],
      wind: [-0.28, 1.58, 0.05],
      grips: {
        wind: grip([0.66, 0.3, 0.68], [-0.1, 0.92, -0.35], [-0.85, -0.45, -0.2]),
        release: grip([0.5, 0.2, 0.84], [0, 0.97, -0.2], [-0.75, -0.65, 0]),
        follow: grip([0.3, -0.85, 0.1], [0.05, -0.2, 0.97], [-0.8, -0.4, 0]),
      },
      follow: [-0.1, 1.1, 0.5],
    },
    free: { wind: [-0.02, -0.08, 0.5], release: [0.1, -0.4, 0.1], follow: [0.16, -0.55, -0.14] },
  },
  {
    // جانبية
    wind: body({ sx: -0.07, sy: -0.05, sz: -0.03, hx: 3, hy: -27, tx: 4, ty: -33, tz: 4, heelL: 10 }),
    release: body({ sx: 0.03, sy: -0.05, sz: 0.06, hx: 5, hy: 10, tx: 8, ty: 15, tz: -2, heelR: 22 }),
    follow: body({ sx: 0.06, sy: -0.05, sz: 0.08, hx: 6, hy: 25, tx: 10, ty: 32, tz: -3, heelR: 34 }),
    stride: 0.15,
    one: {
      mid: [-0.43, 1.1, 0.14],
      wind: [-0.6, 1.14, -0.13],
      grips: {
        wind: grip([0.1, 0.35, 0.93], [-0.95, 0.1, -0.2], [-0.2, -0.65, -0.72]),
        release: grip([0.35, 0.25, 0.9], [-0.85, 0.3, 0.4], [-0.5, -0.85, -0.1]),
        follow: grip([0.9, 0.05, -0.35], [0.35, 0.1, 0.93], [-0.3, -0.9, 0]),
      },
      follow: [0.28, 1.2, 0.4],
    },
    two: {
      mid: [-0.28, 1.05, 0.25],
      wind: [-0.45, 1.02, 0.02],
      grips: {
        wind: grip([0.72, 0.35, 0.6], [0.25, -0.55, 0.75], [-0.5, -0.5, -0.7]),
        release: grip([0.58, 0.42, 0.7], [0.2, -0.3, 0.92], [-0.6, -0.75, -0.2]),
        follow: grip([0.7, 0.3, 0.2], [0.2, 0.1, 0.96], [-0.5, -0.85, 0]),
      },
      follow: [0.02, 1.2, 0.5],
    },
    free: { wind: [0.08, -0.28, 0.4], release: [0.2, -0.36, 0.02], follow: [0.2, -0.5, -0.15] },
  },
  {
    // من أسفل
    wind: body({ sx: -0.035, sy: -0.06, sz: -0.04, hx: 9, hy: -11, tx: 12, ty: -18, tz: 3, heelL: 5 }),
    release: body({ sx: 0.015, sy: -0.03, sz: 0.09, hx: 3, hy: 6, tx: 3, ty: 9, heelR: 18 }),
    follow: body({ sx: 0.02, sy: 0, sz: 0.1, hx: -2, hy: 10, tx: -6, ty: 14, heelR: 27, shrug: 0.4 }),
    stride: 0.12,
    one: {
      mid: [-0.36, 0.93, 0.05],
      wind: [-0.33, 0.79, -0.27],
      grips: {
        wind: grip([0.05, -0.15, 0.98], [0, -0.97, -0.2], [-0.35, 0.35, -0.85]),
        release: grip([0.05, 0.72, 0.69], [0, -0.66, 0.75], [-0.45, -0.7, -0.55]),
        follow: grip([0.1, 0.85, -0.5], [0, 0.5, 0.86], [-0.6, -0.75, 0]),
      },
      follow: [-0.08, 1.44, 0.47],
    },
    two: {
      mid: [-0.2, 0.9, 0.3],
      wind: [-0.27, 0.72, 0.07],
      grips: {
        wind: grip([0.82, 0.3, 0.48], [0.2, -0.8, 0.5], [-0.6, 0.1, -0.8]),
        release: grip([0.62, 0.6, 0.5], [0.2, -0.45, 0.88], [-0.6, -0.7, -0.4]),
        follow: grip([0.5, 0.8, -0.2], [0, 0.35, 0.93], [-0.7, -0.7, 0]),
      },
      follow: [-0.14, 1.32, 0.48],
    },
    free: { wind: [0.02, -0.24, 0.44], release: [0.15, -0.45, 0.05], follow: [0.2, -0.55, -0.08] },
  },
];

/** حركات صغيرة يرد بها الرجال على الالتقاط: بلا ضحك ولا سخرية. */
export const REACTION = { good: 0.95, wrong: 0.9 };
