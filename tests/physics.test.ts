import { describe, expect, it } from 'vitest';
import { BASKET, ROUND, STEP, THROWERS, WEIGHT } from '../src/config';
import { arcAt, makeArc } from '../src/core/ballistics';
import { Basket } from '../src/core/basket';
import { FRUITS, KINDS } from '../src/core/fruits';
import { Bounce, Spring } from '../src/core/math';
import { parseLesson } from '../src/core/questions';
import { Sim, type Flight, type SimEvent } from '../src/core/sim';
import { greedy, perfect, run } from './bots';
import { desk, game, LEVEL_IDS } from './helpers';

describe('المسار والسلة', () => {
  it('معادلة الرمية تصل إلى الهدف وقوسها بالارتفاع المطلوب', () => {
    const a = makeArc({ x: -1.6, y: 1.7, z: -6 }, { x: 0.4, y: 0.7, z: -1.57 }, 1.7, 0.3);
    const p = arcAt(a, 1.7);
    expect(p.x).toBeCloseTo(0.4, 9);
    expect(p.y).toBeCloseTo(0.7, 9);
    expect(p.z).toBeCloseTo(-1.57, 9);
    expect(arcAt(a, 0.85).y - (1.7 + 0.7) / 2).toBeCloseTo(0.3, 9);
  });

  it('النابض يستقر خلال 80 إلى 100 جزء من الألف بلا تجاوز', () => {
    const s = new Spring(0, BASKET.springOmega);
    let t = 0;
    let settled = -1;
    let max = 0;
    while (t < 0.3) {
      s.step(1, STEP);
      t += STEP;
      max = Math.max(max, s.x);
      if (settled < 0 && s.x > 0.98) settled = t;
    }
    expect(max).toBeLessThanOrEqual(1.0001);
    expect(settled).toBeGreaterThan(0.06);
    expect(settled).toBeLessThanOrEqual(0.105);
  });

  it('هبوط السلة تحت الثمرة يبلغ القدر المطلوب، ولا يتغير مع عدد الإطارات، ثم يستقر في أقل من ثانية', () => {
    for (const [omega, peak] of [[WEIGHT.omega[0], WEIGHT.sink[0]], [WEIGHT.omega[1], WEIGHT.sink[1]]]) {
      const low = [30, 60, 144].map((fps) => {
        const b = new Bounce(omega, WEIGHT.damp);
        b.push(-peak);
        let min = 0;
        for (let i = 0; i < fps; i++) {
          b.step(1 / fps);
          min = Math.min(min, b.x);
        }
        expect(Math.abs(b.x)).toBeLessThan(peak * 0.02);
        return min;
      });
      expect(low[2]).toBeCloseTo(-peak, 3);
      expect(low[0]).toBeCloseTo(-peak, 2);
    }
  });

  it('ثقل كل ثمرة بين الأخف والأثقل، وما ينبت على الأرض أثقل مما على الشجر', () => {
    const of = (s: string) => KINDS.filter((k) => FRUITS[k].source === s).map((k) => FRUITS[k].weight);
    for (const k of KINDS) expect(FRUITS[k].weight, k).toBeGreaterThan(0);
    expect(Math.max(...of('ground'))).toBe(1);
    expect(Math.min(...of('ground'))).toBeGreaterThan(Math.max(...of('tree')));
  });

  it('المد في 0.12 ثانية والعودة في 0.18', () => {
    const b = new Basket(desk());
    let n = 0;
    while (b.reach < 1) {
      b.step(0, 0.6, true, STEP);
      n++;
    }
    expect(Math.abs(n * STEP - 0.12)).toBeLessThan(STEP);
    n = 0;
    while (b.reach > 0) {
      b.step(0, 0.6, false, STEP);
      n++;
    }
    expect(Math.abs(n * STEP - 0.18)).toBeLessThan(STEP);
  });

  it('فحص العبور المستمر لا يفوّت ثمرة سريعة ولو كانت الخطوة طويلة', () => {
    for (const dt of [1 / 120, 1 / 60, 1 / 30, 1 / 15]) {
      const b = new Basket(desk());
      for (let i = 0; i < 60; i++) b.step(0, 0.7, true, 1 / 60);
      const a = makeArc({ x: 0.5, y: 1.6, z: -6 }, { x: b.pos.x, y: b.pos.y, z: b.pos.z }, 1.1, 0.3);
      let hit = 'none';
      let prev = arcAt(a, 0);
      for (let t = dt; t < 1.4 && hit === 'none'; t += dt) {
        b.step(0, 0.7, true, dt);
        const p = arcAt(a, t);
        hit = b.test(prev, p);
        prev = p;
      }
      expect(hit, `خطوة ${dt}`).toBe('catch');
    }
  });

  it('الإحساس واحد عند 30 و60 و120 إطاراً: المحاكاة نفسها بخطوة ثابتة تعطي النتيجة نفسها', () => {
    const results = [30, 60, 120].map((fps) => {
      const sim = game('hard', 77);
      let acc = 0;
      let guard = 0;
      while (sim.phase !== 'end' && guard++ < 40000) {
        acc += 1 / fps;
        while (acc >= STEP - 1e-9) {
          perfect(sim, STEP);
          sim.step(STEP);
          sim.events.length = 0;
          acc -= STEP;
        }
      }
      return JSON.stringify(sim.result);
    });
    expect(results[0]).toBe(results[2]);
    expect(results[1]).toBe(results[2]);
  });

  it('حافة السلة ترد الثمرة ولا تحتسب محاولة', () => {
    let rims = 0;
    for (let seed = 0; seed < 40; seed++) {
      const sim = game('medium', seed);
      let left = 0;
      run(
        sim,
        (s) => {
          const f = s.flights.filter((x: Flight) => x.state === 'flying').sort((a, b) => a.t0 - b.t0)[0];
          s.input.held = !!f;
          if (f) Object.assign(s.input, { x: f.arc.target.x + s.view.mouthA * 1.27, y: f.arc.target.y });
        },
        STEP,
        (e: SimEvent) => {
          if (e.type === 'rim') {
            rims++;
            expect(sim.current.attemptsLeft).toBe(left);
          }
          left = sim.current.attemptsLeft;
        },
      );
    }
    expect(rims).toBeGreaterThan(50);
  }, 60000);
});

describe('الثبات', () => {
  it('عشر جولات متتالية بلا تراكم في القوائم', () => {
    for (let i = 0; i < 10; i++) {
      const sim = game(LEVEL_IDS[i % 3], i);
      run(sim, greedy);
      for (let k = 0; k < 240; k++) sim.step(STEP);
      expect(sim.flights.length).toBe(0);
      expect(sim.plans.length).toBe(0);
      expect(sim.events.length).toBe(0);
    }
  });

  it('الأسئلة الصغيرة جداً والكبيرة لا تعلّق الجولة', () => {
    const one = parseLesson({ questions: [{ text: 'س', correct: ['نعم'], wrong: ['لا'] }] }).questions;
    for (const level of LEVEL_IDS) {
      for (let seed = 0; seed < 20; seed++) {
        const sim = new Sim({ questions: one, level, view: desk(), seed });
        run(sim, perfect);
        expect(sim.result!.score, `${level} ${seed}`).toBe(5);
      }
    }
    const many = parseLesson({
      questions: Array.from({ length: 8 }, (_, i) => ({ text: `سؤال ${i}`, correct: Array.from({ length: 9 }, (_, k) => `كلمة صحيحة ${i} ${k}`), wrong: Array.from({ length: 9 }, (_, k) => `كلمة خاطئة ${i} ${k}`) })),
    }).questions;
    const sim = new Sim({ questions: many, level: 'hard', view: desk(), seed: 1 });
    run(sim, perfect);
    expect(sim.result!.collected).toBe(72);
  });

  it('الخروج المبكر يعيد نتيجة صحيحة', () => {
    const sim = game('medium', 9);
    for (let i = 0; i < 30 / STEP; i++) {
      perfect(sim, STEP);
      sim.step(STEP);
    }
    sim.quit();
    expect(sim.result!.endReason).toBe('quit');
    expect(sim.result!.collected).toBe(sim.points);
    expect(sim.result!.completed).toBe(false);
    expect(ROUND.outOf).toBe(5);
    expect(THROWERS).toHaveLength(3);
  });
});
