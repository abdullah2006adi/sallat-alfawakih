import { describe, expect, it } from 'vitest';
import { BASKET, STEP } from '../src/config';
import { roundSeconds, scoreOf } from '../src/core/questions';
import { greedy, heldCentre, idle, perfect, run } from './bots';
import { desk, game, LEVEL_IDS, QUESTIONS, TOTAL } from './helpers';

describe('القواعد الثابتة', () => {
  it('الخطأ لا ينقص النقاط، وينقص محاولة واحدة، والفائتة لا تنقص شيئاً', () => {
    for (let seed = 0; seed < 60; seed++) {
      const sim = game(LEVEL_IDS[seed % 3], seed);
      let points = 0;
      let left = sim.current.attemptsLeft;
      run(sim, seed % 2 ? greedy : heldCentre, STEP, (e) => {
        if (e.type === 'question') left = sim.states[e.index].attempts;
        if (e.type === 'catch') {
          expect(e.points).toBe(points + (e.correct ? 1 : 0));
          expect(e.attemptsLeft).toBe(left - 1);
          points = e.points;
          left = e.attemptsLeft;
        }
        if (e.type === 'miss' || e.type === 'rim') expect(sim.points).toBe(points);
      });
    }
  }, 60000);

  it('الخامل لا يخسر محاولة ولا يكسب نقطة، وتنتهي جولته بالوقت', () => {
    const sim = game('medium', 3);
    const log = run(sim, idle);
    expect(sim.result!.endReason).toBe('time');
    expect(sim.result!.score).toBe(0);
    expect(sim.result!.completed).toBe(false);
    expect(sim.current.attemptsLeft).toBe(sim.current.attempts);
    expect(log.filter((e) => e.type === 'catch')).toHaveLength(0);
    expect(log.filter((e) => e.type === 'miss').length).toBeGreaterThan(20);
  });

  it('لا احتساب مضاعف، ولا احتساب لثمرة من سؤال سابق، ولا التقاط والسلة غير ممدودة', () => {
    for (let seed = 0; seed < 80; seed++) {
      const sim = game(LEVEL_IDS[seed % 3], seed + 500);
      const seen = new Set<number>();
      let q = -1;
      run(sim, [greedy, heldCentre, perfect][seed % 3], STEP, (e) => {
        if (e.type === 'question') q = e.index;
        if (e.type !== 'catch') return;
        expect(seen.has(e.flight.id)).toBe(false);
        seen.add(e.flight.id);
        expect(e.flight.plan.question).toBe(q);
        expect(sim.basket.reach).toBeGreaterThanOrEqual(BASKET.catchReach);
      });
    }
  }, 60000);

  it('السلة فوق الثمرة بلا مد لا تلتقط شيئاً', () => {
    for (let seed = 0; seed < 20; seed++) {
      const sim = game('hard', seed);
      const log = run(sim, (s) => {
        const f = s.flights.find((x) => x.state === 'flying');
        if (f) Object.assign(s.input, { x: f.arc.target.x, y: f.arc.target.y });
        s.input.held = false;
      });
      expect(log.some((e) => e.type === 'catch')).toBe(false);
    }
  });

  it('المؤقت يتوقف أثناء مراجعة السؤال، والمجموعة لا تُرمى ثانية، والفائتة تعود', () => {
    const sim = game('medium', 11);
    const thrown = new Map<string, number>();
    const got = new Set<string>();
    let at = 0;
    let skipped = 0;
    run(
      sim,
      (s, dt) => {
        // يفوّت كل إجابة صحيحة أول مرة عمداً
        perfect(s, dt);
        const next = s.flights.filter((f) => f.state === 'flying' && f.correct).sort((a, b) => a.t0 - b.t0)[0];
        if (next && (thrown.get(next.word) ?? 0) < 2) s.input.held = false;
      },
      STEP,
      (e) => {
        if (e.type === 'release' && e.flight.correct) {
          expect(got.has(`${e.flight.plan.question}:${e.flight.word}`)).toBe(false);
          thrown.set(e.flight.word, (thrown.get(e.flight.word) ?? 0) + 1);
        }
        if (e.type === 'miss' && e.flight.correct) skipped++;
        if (e.type === 'catch' && e.correct) got.add(`${e.flight.plan.question}:${e.flight.word}`);
        if (e.type === 'questionEnd') at = sim.timeLeft;
        if (e.type === 'question' && e.index > 0) expect(Math.abs(sim.timeLeft - at)).toBeLessThan(2 * STEP);
      },
    );
    expect(skipped).toBeGreaterThan(8);
    expect(sim.result!.collected).toBeGreaterThan(8);
  });

  it('نفاد المحاولات ينهي السؤال ويعرض ما لم يُجمع', () => {
    let seen = 0;
    for (let seed = 0; seed < 30; seed++) {
      const sim = game('hard', seed);
      run(sim, greedy, STEP, (e) => {
        if (e.type !== 'questionEnd' || e.reason !== 'attempts') return;
        seen++;
        const st = sim.states[e.index];
        expect(st.attemptsLeft).toBe(0);
        expect(e.missing.length).toBe(st.q.correct.length - st.got.size);
        expect(e.missing.length).toBeGreaterThan(0);
      });
      const r = sim.result!;
      expect(r.collected).toBe(sim.states.reduce((n, s) => n + s.got.size, 0));
      expect(r.score).toBe(scoreOf(r.collected, TOTAL).score);
      expect(r.completed).toBe(r.collected === TOTAL);
    }
    expect(seen).toBeGreaterThan(20);
  }, 60000);

  it('انتهاء الوقت يوقف اللعب ولا يحسب ما لم يُجمع', () => {
    const sim = game('easy', 5, desk(), 20);
    expect(sim.secondsTotal).toBe(20);
    run(sim, perfect);
    expect(sim.result!.endReason).toBe('time');
    expect(sim.result!.collected).toBeGreaterThan(0);
    expect(sim.result!.collected).toBeLessThan(TOTAL);
    expect(sim.result!.secondsUsed).toBe(20);
    const points = sim.points;
    for (let i = 0; i < 600; i++) sim.step(STEP);
    expect(sim.points).toBe(points);
  });

  it('حساب الدرجة والوقت', () => {
    expect(scoreOf(14, 14)).toEqual({ score: 5, exact: 5 });
    expect(scoreOf(13, 14).score).toBe(4.5);
    expect(scoreOf(39, 40).score).toBe(4.5);
    expect(scoreOf(7, 14).score).toBe(2.5);
    expect(scoreOf(0, 14).score).toBe(0);
    expect(scoreOf(1, 40).score).toBe(0.5);
    expect(roundSeconds(QUESTIONS, 'easy', null)).toBe(12 + 14 * 9);
    expect(roundSeconds(QUESTIONS, 'medium', null)).toBe(12 + 14 * 7);
    expect(roundSeconds(QUESTIONS, 'hard', null)).toBe(12 + 14 * 5.5);
    expect(roundSeconds(QUESTIONS, 'hard', 100)).toBe(100);
  });
});
