// يصور الرجال داخل اللعبة نفسها بإضاءتها وكاميرتها، ثم يقص كل رجل مكبراً. الغرض فحص الخامات عند مسافة اللعب.
// node tools/blender/men_game.mjs <بادئة الناتج> [نسبة البكسل] [stand|turn|pick|low|wind|throw|follow|blink] [youth,farmer,elder] [head|full|y:h[:x]] [aniso,nomip,nonormal,nosun,albedo]
// y:h:x تكبير حقيقي بالكاميرا: منتصف الصورة على ارتفاع y من قدمي الرجل، وارتفاعها h، وانزياحها x، بالمتر.
import { createServer } from 'vite';
import { launch, sleep } from '../cdp.mjs';

const [out, ratio = '1', pose = 'stand', names = 'youth,farmer,elder', part = 'full', tweak = ''] = process.argv.slice(2);
const MEN = ['youth', 'farmer', 'elder'];
const W = 1280;
const H = 720;
const vite = await createServer({ root: process.cwd(), logLevel: 'error', cacheDir: 'work/men/vite-game', server: { host: '127.0.0.1', port: 5291, strictPort: false, hmr: false, watch: null } });
await vite.listen();
const url = `http://127.0.0.1:${vite.httpServer.address().port}/#test`;
const b = await launch();
try {
  const p = await b.newPage();
  await p.size(W, H, Number(ratio));
  await p.goto(url);
  await p.until('window.ready', 60000);
  await sleep(700);
  // يُخفى كل ما فوق اللوحة، ويوضع كل رجل في الوقفة المطلوبة ويُثبّت
  await p.eval(`(async () => {
    const st = document.createElement('style');
    st.textContent = 'body > *:not(canvas), #ui, .ui, .screen { visibility: hidden !important } canvas { visibility: visible !important }';
    document.head.append(st);
    const g = window.game, w = g.world, s = g.stage;
    s.renderer.setPixelRatio(${Number(ratio)});
    w.basket.group.visible = false;
    const { THROWERS, THROW } = await import('/src/config.ts');
    const { releasePoint } = await import('/src/core/sim.ts');
    const { makeArc } = await import('/src/core/ballistics.ts');
    const pose = ${JSON.stringify(pose)};
    const clock = { pick: -THROW.grab, low: -THROW.grab, throw: -0.02, wind: -0.28, follow: 0.24 }[pose];
    w.men.forEach((m, i) => {
      m.reset();
      const c = THROWERS[i];
      let t = 100;
      if (clock === undefined) { for (let k = 0; k < 200; k++) m.update((t += 1 / 60), t, 1 / 60, false, null); }
      else {
        const slot = c.slots.find((q) => (q.source === 'ground') === (pose === 'low')) ?? c.slots[0];
        const low = slot.source === 'ground';
        const start = releasePoint(i, 0);
        const at = t + THROW.lead;
        const plan = { id: 1, thrower: i, style: 0, kind: low ? 'melon' : 'apple', slot: 0, question: 0, radius: 0.16, pickAt: t, grabAt: at - THROW.grab, revealAt: at - THROW.reveal, releaseAt: at, word: '', correct: true, start, arc: makeArc(start, { x: 0.15, y: 0.95, z: -0.68 }, 1.7, 0.3), waits: 0, state: 'planned' };
        m.begin(plan, { x: c.x + slot.x, y: low ? 0.085 : slot.y, z: c.z + slot.z });
        for (; t < at + clock; t += 1 / 120) {
          if (plan.state === 'planned' && t >= plan.grabAt) plan.state = 'grabbed';
          if (plan.state === 'grabbed' && t >= plan.revealAt) plan.state = 'revealed';
          if (plan.state === 'revealed' && t >= at) plan.state = 'released';
          m.update(t, t, 1 / 120, false, null);
        }
      }
      m.update = () => {};
      if (pose === 'turn') { // التفات قوي إلى يمينه، لفحص الرقبة والياقة
        const Q = m.group.quaternion.constructor, V = m.rig.pos.head.constructor, up = new V(0, 1, 0);
        const b = m.rig.bones;
        b.get('neck').bone.quaternion.premultiply(new Q().setFromAxisAngle(up, -0.42 * 0.9));
        b.get('head').bone.quaternion.premultiply(new Q().setFromAxisAngle(up, -0.58 * 0.9));
      }
      const l = m.group.getObjectByName('lids');
      if (l) l.visible = pose === 'blink';
      const tweak = ${JSON.stringify(tweak)};
      m.group.traverse((o) => {
        const a = o.material;
        if (!a?.map) return;
        for (const x of [a.map, a.normalMap]) {
          if (!x) continue;
          if (tweak.includes('aniso')) x.anisotropy = 8;
          if (tweak.includes('noaniso')) x.anisotropy = 1;
          if (tweak.includes('nomip')) x.minFilter = 1006;
          x.needsUpdate = true;
        }
        if (tweak.includes('nonormal')) { a.normalMap = null; a.needsUpdate = true; }
        if (tweak.includes('albedo')) { a.emissiveMap = a.map; a.emissive.setRGB(0.8, 0.8, 0.8); a.color.setRGB(0, 0, 0); a.needsUpdate = true; } // الخامة وحدها بلا إضاءة
      });
      if (tweak.includes('nosun')) s.sun.light.intensity = 0;
    });
  })()`);
  await sleep(500);
  for (const n of names.split(',')) {
    const i = MEN.indexOf(n);
    const box = await p.eval(`(() => {
      const g = window.game, m = g.world.men[${i}].rig, inv = g.world.men[${i}].group.matrixWorld;
      const f = (v) => { const q = v.clone().applyMatrix4(inv); return g.stage.toScreen(q); };
      const h = f(m.pos.head), a = f(m.pos.footL), c = f(m.pos.footR);
      return [h.x, h.y, (a.x + c.x) / 2, (a.y + c.y) / 2];
    })()`);
    const tall = box[3] - box[1];
    if (part.includes(':')) {
      const [cy, h, cx = 0] = part.split(':').map(Number);
      await p.eval(`(() => {
        const g = window.game, s = g.stage, m = g.world.men[${i}], c = s.camera;
        s.renderer.setPixelRatio(1);
        const at = m.rig.pos.head.clone().set(${cx}, ${cy}, 0), top = at.clone();
        top.y += ${h} / 2;
        const f = (v) => { v.applyMatrix4(m.group.matrixWorld).applyMatrix4(c.matrixWorldInverse).applyMatrix4(c.projectionMatrix); return v; };
        f(at); f(top);
        const k = 1 / Math.abs(top.y - at.y);
        const M = new c.projectionMatrix.constructor().set(k, 0, 0, -k * at.x, 0, k, 0, -k * at.y, 0, 0, 1, 0, 0, 0, 0, 1);
        window.__render ??= s.render.bind(s);
        s.render = () => { const P = c.projectionMatrix.clone(); c.projectionMatrix.premultiply(M); c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); window.__render(); c.projectionMatrix.copy(P); c.projectionMatrixInverse.copy(P).invert(); };
      })()`);
      await sleep(350);
      await p.shot(`${out}-${n}-${pose}.png`, { clip: { x: (W - H) / 2, y: 0, width: H, height: H } });
      await p.eval('window.game.stage.render = window.__render');
      continue;
    }
    const clip = part === 'head' ? { x: box[0] - tall * 0.2, y: box[1] - tall * 0.24, width: tall * 0.4, height: tall * 0.4 } : { x: (box[0] + box[2]) / 2 - tall * 0.5, y: box[1] - tall * 0.42, width: tall, height: tall * 1.6 };
    await p.shot(`${out}-${n}-${pose}-${part}.png`, { clip });
  }
  await p.shot(`${out}-${pose}.jpg`);
  const bad = p.logs.filter((x) => /exception|error/i.test(x) && !/favicon/.test(x));
  if (bad.length) console.log(bad.slice(0, 5).join('\n'));
  console.log('GAME', pose, ratio);
} finally {
  await b.close();
  await vite.close();
}
process.exit(0);
