import { describe, expect, it } from 'vitest';
import { LEVELS, type Level } from '../src/config';
import { greedy, human, perfect, run } from './bots';
import { game, phone, TOTAL } from './helpers';

/** اختبارات المستوى الواحد: ملف لكل مستوى لتعمل متوازية. */
export function balanceSuite(level: Level) {
  describe(`توازن مستوى «${LEVELS[level].name}»`, () => {
    it('اللاعب المثالي ينهيه قبل الوقت في 200 جولة ويجمع كل الإجابات', () => {
      let slowest = 0;
      for (let seed = 0; seed < 200; seed++) {
        const sim = game(level, seed);
        run(sim, perfect);
        expect(sim.result, `بذرة ${seed}`).not.toBeNull();
        expect(sim.result!.collected, `بذرة ${seed}`).toBe(TOTAL);
        expect(sim.result!.score).toBe(5);
        expect(sim.result!.endReason).toBe('complete');
        expect(sim.timeLeft).toBeGreaterThan(0);
        slowest = Math.max(slowest, sim.result!.secondsUsed / sim.secondsTotal);
      }
      console.log(`${level}: أبطأ جولة مثالية استهلكت ${(slowest * 100).toFixed(0)}% من الوقت (${game(level, 1).secondsTotal} ثانية)`);
      expect(slowest).toBeLessThan(0.95);
    }, 120000);

    it('الالتقاط بلا تمييز لا ينال الكاملة بسهولة', () => {
      let full = 0;
      let sum = 0;
      const n = 300;
      for (let seed = 0; seed < n; seed++) {
        const sim = game(level, seed);
        run(sim, greedy);
        if (sim.result!.score === 5) full++;
        sum += sim.result!.exact;
      }
      console.log(`${level}: ملتقط كل شيء نال الكاملة في ${((full / n) * 100).toFixed(1)}%، ومتوسط درجته ${(sum / n).toFixed(2)}`);
      expect(full / n).toBeLessThan(0.08);
    }, 120000);

    it('من يعرف الإجابات وحركته بشرية ينال درجة عالية، ومن يخمّن ينال أقل بوضوح', () => {
      const mean = (know: number) => {
        let sum = 0;
        let done = 0;
        const n = 100;
        for (let seed = 0; seed < n; seed++) {
          const sim = game(level, seed, phone());
          run(sim, human({ know, read: 0.55, speed: 1.6, aim: 0.09, seed }));
          sum += sim.result!.exact;
          if (sim.result!.completed) done++;
        }
        return [sum / n, done / n];
      };
      const [knows, done] = mean(0.97);
      const [guesses] = mean(0.5);
      console.log(`${level}: العارف متوسطه ${knows.toFixed(2)} وأتم ${(done * 100).toFixed(0)}% من الجولات، والمخمّن متوسطه ${guesses.toFixed(2)}`);
      expect(knows).toBeGreaterThan(4.6);
      expect(knows - guesses).toBeGreaterThan(0.6);
    }, 120000);
  });
}
