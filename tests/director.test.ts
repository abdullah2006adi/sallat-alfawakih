import { describe, expect, it } from 'vitest';
import { LEVELS, STEP, THROW } from '../src/config';
import { FRUITS, KINDS } from '../src/core/fruits';
import { idle, perfect, run } from './bots';
import { game, LEVEL_IDS } from './helpers';

describe('مدير الرمي', () => {
  for (const level of LEVEL_IDS) {
    it(`التتابع والتكرار والتناوب والتوزيع: ${LEVELS[level].name}`, () => {
      const by = [0, 0, 0];
      let right = 0;
      let all = 0;
      let firstRight = 0;
      let firsts = 0;
      const gaps: number[] = [];
      const xs: number[] = [];
      const ys: number[] = [];
      const kinds = new Map<string, [number, number]>();
      for (let seed = 0; seed < 50; seed++) {
        const sim = game(level, seed);
        let last = '';
        let runR = 0;
        let runW = 0;
        let lastAt = 0;
        const busy = [-99, -99, -99];
        run(sim, seed % 2 ? idle : perfect, STEP, (e) => {
          if (e.type === 'questionEnd') [runR, runW, last, lastAt] = [0, 0, '', 0];
          if (e.type !== 'release') return;
          const f = e.flight;
          runR = f.correct ? runR + 1 : 0;
          runW = f.correct ? 0 : runW + 1;
          expect(runR).toBeLessThanOrEqual(THROW.maxRun);
          expect(runW).toBeLessThanOrEqual(THROW.maxRun);
          expect(f.word).not.toBe(last);
          if (!last) {
            firsts++;
            if (f.correct) firstRight++;
          }
          last = f.word;
          if (lastAt) gaps.push(sim.time - lastAt);
          lastAt = sim.time;
          expect(sim.time - busy[f.plan.thrower]).toBeGreaterThan(THROW.lead - 0.01);
          busy[f.plan.thrower] = sim.time;
          by[f.plan.thrower]++;
          xs.push(f.arc.target.x);
          ys.push(f.arc.target.y);
          all++;
          if (f.correct) right++;
          const c = kinds.get(f.plan.kind) ?? [0, 0];
          c[f.correct ? 0 : 1]++;
          kinds.set(f.plan.kind, c);
          expect(sim.flights.filter((x) => x.state === 'flying').length).toBeLessThanOrEqual(LEVELS[level].maxAirborne);
        });
      }
      const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const share = by.map((n) => n / all);
      const ratio = right / all;
      const left = xs.filter((x) => x < 0).length / xs.length;
      console.log(
        `${level}: الفاصل ${mean.toFixed(2)} ث، والصحيح ${(ratio * 100).toFixed(0)}%، وأول رمية صحيحة في ${((firstRight / firsts) * 100).toFixed(0)}%، والرماة ${share.map((s) => (s * 100).toFixed(0)).join('/')}، ويسار ${(left * 100).toFixed(0)}%، والمدى الأفقي ${Math.min(...xs).toFixed(2)}…${Math.max(...xs).toFixed(2)}، والرأسي ${Math.min(...ys).toFixed(2)}…${Math.max(...ys).toFixed(2)}`,
      );
      expect(mean).toBeGreaterThan(LEVELS[level].throwInterval * 0.95);
      expect(mean).toBeLessThan(LEVELS[level].throwInterval * 1.1);
      expect(Math.abs(ratio - LEVELS[level].correctRatio)).toBeLessThan(0.05);
      for (const s of share) expect(s).toBeGreaterThan(0.25);
      expect(Math.abs(left - 0.5)).toBeLessThan(0.08);
      // الرمية الأولى لا تكشف شيئاً
      expect(firstRight / firsts).toBeGreaterThan(0.2);
      expect(firstRight / firsts).toBeLessThan(0.8);
      // ونوع الثمرة لا يكشف الصحيح: النسبة متقاربة في كل الأنواع
      for (const [kind, [r, w]] of kinds) if (r + w > 80) expect(Math.abs(r / (r + w) - ratio), kind).toBeLessThan(0.17);
    }, 120000);
  }

  it('لكل رمية صيحة واحدة، تسبق خروج الثمرة من اليد بلحظة', () => {
    const gaps: number[] = [];
    for (const level of LEVEL_IDS)
      for (let seed = 0; seed < 14; seed++) {
        const sim = game(level, seed);
        const at = new Map<number, number>();
        run(sim, seed % 2 ? idle : perfect, STEP, (e) => {
          if (e.type === 'shout') {
            expect(at.has(e.plan.id)).toBe(false);
            at.set(e.plan.id, sim.time);
          }
          if (e.type === 'release') gaps.push(sim.time - at.get(e.flight.plan.id)!);
        });
      }
    const early = gaps.filter((g) => g > THROW.shout + 0.03);
    console.log(`${gaps.length} رمية، وصيحة ${early.length} منها أبكر من موعدها، وأبكرها قبل الرمية بـ ${Math.max(...gaps).toFixed(3)} ث`);
    expect(Math.min(...gaps)).toBeGreaterThan(THROW.shout - 0.02);
    expect(early.length / gaps.length).toBeLessThan(0.01);
  });

  it('كل الأنواع تُرمى، ولكل نوع مصدر', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 12; seed++) run(game('hard', seed), idle, STEP, (e) => e.type === 'release' && seen.add(e.flight.plan.kind));
    expect(seen.size).toBe(KINDS.length);
    expect(KINDS.every((k) => FRUITS[k].natural > 0.05)).toBe(true);
  });
});
