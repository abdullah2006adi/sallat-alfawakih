// لاعبون آليون للاختبار: مثالي، وملتقط كل شيء، وبشري تقريبي، وخامل.
import type { Flight, Sim, SimEvent } from '../src/core/sim';
import { maxSteps } from '../src/core/sim';

export type Bot = (sim: Sim, dt: number) => void;

const flying = (sim: Sim) => sim.flights.filter((f) => f.state === 'flying');
const eta = (sim: Sim, f: Flight) => f.t0 + f.arc.T - sim.time;

/** يعرف الصواب، ويمد السلة قبيل الوصول فقط. */
export const perfect: Bot = (sim) => {
  const good = flying(sim).filter((f) => f.correct).sort((a, b) => eta(sim, a) - eta(sim, b))[0];
  sim.input.held = false;
  if (!good) return;
  sim.input.x = good.arc.target.x;
  sim.input.y = good.arc.target.y;
  sim.input.held = eta(sim, good) < 0.16;
};

/** يلتقط كل ثمرة تصل بلا تمييز. */
export const greedy: Bot = (sim) => {
  const next = flying(sim).sort((a, b) => eta(sim, a) - eta(sim, b))[0];
  sim.input.held = false;
  if (!next) return;
  sim.input.x = next.arc.target.x;
  sim.input.y = next.arc.target.y;
  sim.input.held = eta(sim, next) < 0.16;
};

export const idle: Bot = (sim) => {
  sim.input.held = false;
};

/** يبقي السلة ممدودة في الوسط دائماً. */
export const heldCentre: Bot = (sim) => {
  sim.input.x = 0;
  sim.input.y = (sim.view.yTop + sim.view.yBottom) / 2;
  sim.input.held = true;
};

/** بشري تقريبي: يقرأ الكلمة بعد مهلة، ويخطئ في الحكم والتصويب أحياناً، وسرعته محدودة. */
export function human(o: { know: number; read: number; speed: number; aim: number; seed: number }): Bot {
  let s = o.seed >>> 0;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const mind = new Map<number, { want: boolean; ox: number; oy: number }>();
  return (sim, dt) => {
    let pick: Flight | null = null;
    for (const f of flying(sim).sort((a, b) => eta(sim, a) - eta(sim, b))) {
      if (sim.time - f.t0 < o.read) continue;
      if (!mind.has(f.id)) {
        const right = rnd() < o.know;
        mind.set(f.id, { want: right ? f.correct : !f.correct, ox: (rnd() + rnd() - 1) * o.aim, oy: (rnd() + rnd() - 1) * o.aim });
      }
      if (mind.get(f.id)!.want) {
        pick = f;
        break;
      }
    }
    sim.input.held = false;
    if (!pick) return;
    const m = mind.get(pick.id)!;
    const tx = pick.arc.target.x + m.ox;
    const ty = pick.arc.target.y + m.oy;
    const d = Math.hypot(tx - sim.input.x, ty - sim.input.y);
    const go = Math.min(1, (o.speed * dt) / Math.max(1e-6, d));
    sim.input.x += (tx - sim.input.x) * go;
    sim.input.y += (ty - sim.input.y) * go;
    sim.input.held = eta(sim, pick) < 0.22;
  };
}

export function run(sim: Sim, bot: Bot, dt = 1 / 120, onEvent?: (e: SimEvent) => void): SimEvent[] {
  const log: SimEvent[] = [];
  const limit = maxSteps(sim.secondsTotal, sim.states.length, dt);
  for (let i = 0; i < limit && sim.phase !== 'end'; i++) {
    bot(sim, dt);
    sim.step(dt);
    for (const e of sim.events) {
      log.push(e);
      onEvent?.(e);
    }
    sim.events.length = 0;
  }
  return log;
}
