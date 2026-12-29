// قياس الأداء أثناء لعب آلي حقيقي: زمن الإطار، وحمل المعالج، وزمن بطاقة الرسم، وعدد أوامر الرسم والمثلثات.
// node tools/perf.mjs [الثواني] [حالات: اسم:جودة:إبطاء_المعالج ...]
//   مثال: node tools/perf.mjs 8 phone:1:4 phone:0:6 desktop:2:1
// إبطاء المعالج يحاكي هاتفاً أبطأ. أما بطاقة الرسم فلا تُبطَّأ، فزمنها هنا على بطاقة هذا الحاسوب وحده.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bot = readFileSync(join(root, 'tools', 'player.js'), 'utf8');
const URL_ = process.env.GAME_URL ?? 'http://127.0.0.1:5199/#test';
const SIZES = { desktop: [1920, 1080, 1, false], phone: [844, 390, 3, true], old: [667, 375, 2, true], ipad: [1180, 820, 2, true] };
const seconds = Number(process.argv[2] ?? 8);
const cases = process.argv.slice(3).length ? process.argv.slice(3) : ['desktop:2:1', 'phone:2:4', 'phone:1:4', 'old:0:6'];

const probe = `(() => {
  const g = window.game, r = g.stage.renderer, gl = r.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const S = (window.stat = { js: [], dt: [], gpu: [], calls: [], tris: [], on: false });
  const loop = r.render.bind(r);
  let last = 0, t0 = 0, q = null, wait = [];
  const inner = g.frame.bind(g);
  r.setAnimationLoop((now) => {
    if (S.on && last) S.dt.push(now - last);
    last = now;
    r.info.autoReset = false; r.info.reset();
    if (S.on && ext && wait.length < 6) { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); }
    t0 = performance.now();
    inner(now);
    if (S.on) S.js.push(performance.now() - t0);
    if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); wait.push(q); q = null; }
    while (wait.length && gl.getQueryParameter(wait[0], gl.QUERY_RESULT_AVAILABLE)) { const w = wait.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) S.gpu.push(gl.getQueryParameter(w, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(w); }
    if (S.on) { S.calls.push(r.info.render.calls); S.tris.push(r.info.render.triangles); }
  });
})()`;
const summary = `(() => {
  const st = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const at = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))]; return { avg: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2), p95: +at(0.95).toFixed(2), p99: +at(0.99).toFixed(2), max: +s[s.length - 1].toFixed(2) }; };
  const S = window.stat, i = game.stage.renderer.info;
  return { fps: +(1000 / (S.dt.reduce((x, y) => x + y, 0) / S.dt.length)).toFixed(1), slow: S.dt.filter((x) => x > 34).length, frames: S.dt.length, dt: st(S.dt), js: st(S.js), gpu: st(S.gpu), calls: st(S.calls), tris: st(S.tris), textures: i.memory.textures, geometries: i.memory.geometries, programs: i.programs.length, points: game.sim?.points, buffer: [game.stage.canvas.width, game.stage.canvas.height] };
})()`;

async function one(spec) {
  const [name, q, slow] = spec.split(':');
  const [w, h, dpr, mobile] = SIZES[name];
  const b = await launch();
  const p = await b.newPage();
  await p.size(w, h, dpr, mobile);
  await p.goto(URL_);
  await p.until('window.ready', 60000);
  await p.eval(bot);
  await p.eval(`game.settings.quality = ${Number(q)}; game.stage.setQuality(${Number(q)}); game.play('hard', 5); bot.play('all')`);
  await p.eval(probe);
  await p.send('Emulation.setCPUThrottlingRate', { rate: Number(slow) || 1 });
  await sleep(4200);
  await p.eval('window.stat.on = true');
  await sleep(seconds * 1000);
  await p.eval('window.stat.on = false');
  await p.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const r = await p.eval(summary);
  const bad = p.logs.filter((x) => /exception|error/i.test(x) && !/favicon/.test(x));
  await b.close();
  console.log(`\n${name}  جودة ${q}  إبطاء المعالج ×${slow || 1}  مقاس الرسم ${r.buffer.join('×')}`);
  console.log(`  ${r.fps} إطاراً في الثانية، وإطارات بطيئة فوق 34 جزءاً: ${r.slow} من ${r.frames}`);
  for (const k of ['dt', 'js', 'gpu', 'calls', 'tris']) if (r[k]) console.log(`  ${k.padEnd(6)}`, JSON.stringify(r[k]));
  console.log(`  خامات ${r.textures}، وأشكال ${r.geometries}، وبرامج ${r.programs}، ونقاط ${r.points}`);
  if (bad.length) console.log(bad.slice(0, 4).join('\n'));
}

// واحدة بعد أخرى حتى لا يتنافس القياسان
for (const c of cases) await one(c);
process.exit(0);
