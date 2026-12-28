import { describe, expect, it } from 'vitest';
import { FRUIT, STEP } from '../src/config';
import { arcVisible, wordHidden } from '../src/core/ballistics';
import { Sim } from '../src/core/sim';
import { idle, run } from './bots';
import { LEVEL_IDS, QUESTIONS, SCREENS, viewOf } from './helpers';

/** كل رمية على كل مقاس: الثمرة وكلمتها ظاهرتان طوال الطيران، ولا تُخفي ثمرة كلمة أخرى. ملف لكل حالة لتعمل متوازية. */
export function visibilitySuite(rows: number, part: 0 | 1) {
  describe(`ظهور الثمار والسؤال على ${rows === 1 ? 'سطر واحد' : 'سطرين'}`, () => {
    it('كل المقاسات', () => {
      const lines: string[] = [];
      const failed: string[] = [];
      for (const name of Object.keys(SCREENS).filter((_, i) => i % 2 === part)) {
        const view = viewOf(name, rows);
        let bad = 0;
        let n = 0;
        let hidden = 0;
        let flat = 0;
        for (let seed = 0; seed < 9; seed++) {
          const sim = new Sim({ questions: QUESTIONS, level: LEVEL_IDS[seed % 3], view, seed });
          run(sim, idle, STEP, (e) => {
            if (e.type !== 'release') return;
            n++;
            const f = e.flight;
            if (!arcVisible(view, f.arc, f.radius, 40)) bad++;
            if (f.arc.h < FRUIT.arcMin) flat++;
            for (const o of sim.flights) if (o !== f && o.state === 'flying' && wordHidden(view, f.arc, f.radius, f.t0, o.arc, o.radius, o.t0) > 0.15) hidden++;
          });
        }
        const pc = (x: number) => ((x / n) * 100).toFixed(1);
        lines.push(`${name}: ${n} رمية، خارج الظهور ${bad}، كلمة حُجبت لحظات ${pc(hidden)}%، قوس منخفض ${pc(flat)}%`);
        if (bad || hidden / n > 0.04 || flat / n > 0.05) failed.push(name);
      }
      console.log(lines.join('\n'));
      expect(failed).toEqual([]);
    }, 120000);
  });
}
