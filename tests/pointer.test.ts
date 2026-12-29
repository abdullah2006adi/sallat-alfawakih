// المؤشر الخفي الذي يقود السلة والفأرة ممسوكة داخل اللعبة.
import { describe, expect, it } from 'vitest';
import { HiddenPointer } from '../src/core/pointer';
import { SCREENS, viewOf } from './helpers';

const BOX = { l: 0.2, t: 0.5, r: 0.8, b: 0.9 };
/** يد تتحرك حركة متصلة: n أحداث متساوية بينها زمن إطار. */
function hand(x = 0.5, y = 0.7) {
  const p = new HiddenPointer();
  p.place(x, y, BOX);
  let ms = 1000;
  const push = (dx: number, dy: number, n = 1, step = 16) => {
    for (let i = 0; i < n; i++) p.move(dx / n, dy / n, BOX, (ms += step));
    return p;
  };
  return { p, push };
}

describe('المؤشر الخفي', () => {
  it('يتحرك بمقدار حركة الفأرة نفسه', () => {
    const { p, push } = hand();
    push(0.12, -0.08, 6);
    expect(p.x).toBeCloseTo(0.62, 6);
    expect(p.y).toBeCloseTo(0.62, 6);
    push(-0.3, 0.1, 9);
    expect(p.x).toBeCloseTo(0.32, 6);
    expect(p.y).toBeCloseTo(0.72, 6);
  });

  it('مهما دُفعت الفأرة يقف عند حد السلة، ويستجيب لأول رجوع', () => {
    const { p, push } = hand();
    push(9, 0, 300); // كأن الفأرة قطعت عدة شاشات
    expect(p.x).toBe(BOX.r);
    push(-0.03, 0, 2);
    expect(p.x).toBeCloseTo(BOX.r - 0.03, 6);
    push(0, 9, 300);
    expect(p.y).toBe(BOX.b);
    push(0, -0.05, 2);
    expect(p.y).toBeCloseTo(BOX.b - 0.05, 6);
    push(-9, -9, 300);
    expect([p.x, p.y]).toEqual([BOX.l, BOX.t]);
    push(0.02, 0.04, 2);
    expect(p.x).toBeCloseTo(BOX.l + 0.02, 6);
    expect(p.y).toBeCloseTo(BOX.t + 0.04, 6);
  });

  it('الدفع إلى زاوية النافذة يبلغ زر الإيقاف، ولا يبلغه اللعب عند حد السلة', () => {
    const { p, push } = hand(0.3, 0.6);
    push(-0.15, -0.15, 8); // تجاوز معتاد لحد السلة
    expect(p.hand.x).toBeGreaterThan(0.1);
    expect(p.hand.y).toBeGreaterThan(0.4);
    push(-0.8, -0.8, 40);
    expect(p.hand).toEqual({ x: 0, y: 0 });
    // رعشة خفيفة لا تخرجه منه، والرجوع الحقيقي يخرجه
    push(0.002, 0.002);
    expect(p.hand.x).toBeLessThan(0.02);
    expect(p.hand.y).toBeLessThan(0.02);
    push(0.06, 0.14, 6);
    expect(p.hand.x).toBeCloseTo(p.x, 6);
    expect(p.hand.y).toBeCloseTo(p.y, 6);
  });

  it('تكرار الدفع عند الحد لا يتراكم', () => {
    const { p, push } = hand(0.5, 0.52);
    for (let i = 0; i < 40; i++) {
      push(0, -0.06, 4);
      push(0, 0.05, 4);
    }
    expect(p.hand.y).toBeGreaterThan(0.4);
  });

  it('قفزة كبيرة مفاجئة عكس اتجاه اليد تُهمل، والحركة السريعة لا تُهمل', () => {
    const { p, push } = hand(0.3, 0.7);
    push(0.12, 0, 6);
    p.move(-0.36, -0.05, BOX, 1000 + 7 * 16);
    expect(p.x).toBeCloseTo(0.42, 6);
    expect(p.y).toBeCloseTo(0.7, 6);
    const fast = hand(0.25, 0.7);
    fast.push(0.02, 0);
    fast.push(0.4, 0); // في اتجاه اليد نفسه
    expect(fast.p.x).toBeCloseTo(0.67, 6);
    // إطار متأخر تجتمع فيه حركة عكسية طويلة: حركة حقيقية
    fast.push(-0.4, 0, 1, 130);
    expect(fast.p.x).toBeCloseTo(0.27, 6);
  });
});

describe('حدود المؤشر الخفي من الشاشة', () => {
  it('تحويل الموضع إلى مستوى الالتقاط ثم عكسه يعيده كما كان', () => {
    for (const name of Object.keys(SCREENS)) {
      const v = viewOf(name);
      for (const [sx, sy, yaw, pitch] of [[0.5, 0.7, 0, 0], [0.24, 0.55, -0.05, 0.02], [0.79, 0.86, 0.05, -0.01]]) {
        const p = v.pointerToPlane(sx, sy, yaw, pitch);
        const s = v.project({ ...p, z: v.catchZ }, yaw, pitch);
        expect(s.x).toBeCloseTo(sx, 6);
        expect(s.y).toBeCloseTo(sy, 6);
      }
    }
  });

  it('عند كل حد تبلغ السلة أبعد ثمرة تُرمى، والرجوع عنه يحركها فوراً', () => {
    for (const name of Object.keys(SCREENS).filter((n) => !SCREENS[n].touch)) {
      const v = viewOf(name);
      const mid = (v.yTop + v.yBottom) / 2;
      const half = (v.yTop - v.yBottom) / 2;
      for (const yaw of [-v.yawMax, 0, v.yawMax]) {
        const box = v.pointerBox(yaw, 0);
        const at = (sx: number, sy: number) => {
          const p = v.pointerToPlane(sx, sy, yaw, 0);
          const l = v.limit(p.x, p.y);
          return { x: l.x / v.xMax, y: (l.y - mid) / half };
        };
        expect(box.l).toBeGreaterThanOrEqual(0);
        expect(box.r).toBeLessThanOrEqual(1);
        // أبعد موضع يختاره مدير الرمي: 0.96 من المدى أفقياً، و0.9 رأسياً. ونصف فوهة السلة 30 سم
        expect((0.96 - at(box.r, 0.7).x) * v.xMax).toBeLessThan(0.02);
        expect((0.96 + at(box.l, 0.7).x) * v.xMax).toBeLessThan(0.02);
        expect(at(0.5, box.t).y).toBeGreaterThan(0.92);
        expect(at(0.5, box.b).y).toBeLessThan(-0.92);
        // أربعون بكسلاً في نافذة عرضها 1920 تحركها أكثر من سنتيمتر. وكانت من حافة النافذة لا تكاد تحركها، والكاميرا ملتفتة إليها
        const back = (from: number) => (at(from, 0.7).x - at(from - 40 / 1920, 0.7).x) * v.xMax;
        expect(back(box.r)).toBeGreaterThan(0.012);
        if (yaw > 0) expect(back(box.r)).toBeGreaterThan(back(1) * 4);
      }
    }
  });
});
