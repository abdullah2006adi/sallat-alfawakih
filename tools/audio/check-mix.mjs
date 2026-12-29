// يشغّل محرك الصوت نفسه في Chrome بلا نافذة، ويقيس ما يخرج منه: المحدِّد، والوصلات، والاتجاه، وحد الأصوات، والعودة بعد الانقطاع.
//   node tools/audio/check-mix.mjs
// يحفظ أسوأ مزيج وجولة لعب نموذجية في work/audio (mix.wav وround.wav)، ويخرج برمز 1 إن خالف شيء الحدود.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import { launch, sleep } from '../cdp.mjs';

const PAGE = `<!doctype html><meta charset="utf-8"><title>audio</title><link rel="icon" href="data:,"><button id="b" style="width:200px;height:100px">start</button><script type="module">
const get = (u) => fetch(u).then((r) => r.arrayBuffer());
const TRACKS = ['sfx', 'ambience', 'rhythm'];
const RATE = 48000;
const Real = window.AudioContext;
const Limiter = window.DynamicsCompressorNode;
const { GameAudio } = await import('/src/audio/audio.ts');
const cues = await import('/src/audio/cues.ts');
Object.assign(window, { GameAudio, cues, get, TRACKS, RATE });

/** يرسم المحرك في سياق بلا سماعة. at(ثانية، دالة) تُطلق في وقتها كما في اللعب. free: بلا محدِّد، لمعرفة ما كان سيخرج بدونه */
window.render = async (seconds, run, free = false) => {
  let c, seed = 7;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647; // التنويعات نفسها في كل رسم
  window.AudioContext = function () { return (c = new OfflineAudioContext(2, Math.round(seconds * RATE), RATE)); };
  if (free) window.DynamicsCompressorNode = function (ctx) { return new GainNode(ctx); };
  const a = new GameAudio();
  await a.load(get, TRACKS);
  a.unlock();
  window.AudioContext = Real;
  window.DynamicsCompressorNode = Limiter;
  const plan = new Map();
  run(a, (t, f) => {
    const q = (Math.round((t * RATE) / 128) * 128) / RATE;
    plan.set(q, [...(plan.get(q) ?? []), f]);
  });
  for (const [t, list] of plan) c.suspend(t).then(() => {
    a.touched = performance.now(); // السياق متوقف لحظة الإطلاق، والمحرك يقبل الأصوات بعد اللمسة مباشرة
    for (const f of list) f();
    c.resume();
  });
  const b = await c.startRendering();
  return [b.getChannelData(0), b.getChannelData(1)];
};
window.db = (v) => 20 * Math.log10(Math.max(v, 1e-9));
window.peak = (x, a = 0, b = x[0].length / RATE) => {
  let m = 0;
  for (const d of x) for (let i = Math.round(a * RATE); i < Math.round(b * RATE); i++) m = Math.max(m, Math.abs(d[i]));
  return m;
};
window.rms = (d, a, b) => {
  let s = 0;
  for (let i = Math.round(a * RATE); i < Math.round(b * RATE); i++) s += d[i] * d[i];
  return Math.sqrt(s / Math.round((b - a) * RATE));
};
/** أحدّ انعطاف في الموجة حول اللحظة t مقارنةً بأحدّ انعطاف في جوارها: فرقعة الوصلة ترفعه فوق 1 */
window.click = (x, t) => {
  let near = 0;
  const all = [];
  for (const d of x) for (let i = Math.round((t - 0.25) * RATE); i < Math.round((t + 0.25) * RATE); i++) {
    const v = Math.abs(d[i] - 2 * d[i - 1] + d[i - 2]);
    if (Math.abs(i / RATE - t) < 0.002) near = Math.max(near, v); else all.push(v);
  }
  all.sort((p, q) => q - p);
  return near / all[20];
};
/** أكبر فرق بين الصوت ونفسه بعد دورة كاملة */
window.drift = (x, period) => {
  const p = Math.round(period * RATE);
  let m = 0;
  for (const d of x) for (let i = 8 * RATE; i < 14 * RATE; i++) m = Math.max(m, Math.abs(d[i] - d[i + p]));
  return m;
};
/** جولة نموذجية بتوقيت المستوى المتوسط: عد، ثم سؤال، ثم رميات تصيب وتخطئ وتفوت، ثم إتقان وختام */
window.round = (a, at) => {
  const play = (t, n, o) => at(t, () => a.play(n, o));
  a.startAmbience(); a.setRhythm(true);
  for (const k of [0, 1, 2]) play(1 + k, 'count');
  play(4, 'go'); play(4.9, 'question');
  const from = [[-1.87, -6.6], [0.02, -6.3], [1.76, -6.5]];
  ['good', 'fade', 'good', 'bad', 'good', 'rim', 'good', 'good'].forEach((r, i) => {
    const [x, z] = from[(i * 2) % 3], t = 6.4 + i * 1.5, hit = { x: ((i * 7) % 5) * 0.3 - 0.6, y: 0.9, z: -1.5 };
    const kind = ['apple', 'mango', 'banana', 'grapes', 'watermelon'][i % 5], hand = { x, y: 1.5, z: z + 0.8 };
    play(t - 1.5, 'crack', { x, y: 1.9, z }); play(t - 1.3, 'pluck', { x, y: 1.9, z });
    at(t - 0.09, () => cues.shout(a, (i * 2) % 3, kind, hand, i));
    at(t, () => cues.fly(a, kind, hand, hit, 1.7, i));
    if (r === 'fade') return play(t + 1.75, 'fade', hit);
    play(t + 1.55, 'creak', { x: hit.x });
    at(t + 1.7, () => a.hush(i));
    if (r === 'rim') return play(t + 1.7, 'rim', hit);
    at(t + 1.78, () => cues.land(a, kind, r === 'good', hit, i / 20));
  });
  play(19.2, 'mastery'); play(21.8, 'question');
  for (let k = 0; k < 6; k++) play(23.5 + k, 'tick');
  play(29.5, 'questionEnd'); play(30.8, 'end');
};
window.wav = (x) => {
  const n = x[0].length;
  const s = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) for (const c of [0, 1]) s[i * 2 + c] = Math.round(Math.max(-1, Math.min(1, x[c][i])) * 32767);
  const b = new Uint8Array(s.buffer);
  let t = '';
  for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(t);
};
window.ready = true;
</script>`;

async function save(name, file = name) {
  const pcm = Buffer.from(await page.eval(`window.${name}`), 'base64');
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
  head.writeUInt32LE(48000, 24); head.writeUInt32LE(192000, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  writeFileSync(`work/audio/${file}.wav`, Buffer.concat([head, pcm]));
}

let page;
const out = {};
const bad = [];
const need = (ok, text) => ok || bad.push(text);
const server = await createServer({
  configFile: false, root: process.cwd(), cacheDir: 'work/audio/.vite', logLevel: 'error', optimizeDeps: { noDiscovery: true, include: [] },
  server: { host: '127.0.0.1', port: 5233, hmr: false, watch: null },
  plugins: [{ name: 'page', configureServer: (s) => void s.middlewares.use('/__audio', (_, r) => r.setHeader('content-type', 'text/html').end(PAGE)) }],
});
await server.listen();
const url = `${server.resolvedUrls.local[0]}__audio`;
const chrome = await launch();
const strict = await launch(['--autoplay-policy=document-user-activation-required']);
try {
  page = await chrome.newPage();
  await page.goto(url);
  await page.until('window.ready');
  const run = async (name, code) => (out[name] = await page.eval(`(async () => { ${code} })()`));

  await run('مستوى الصوت الهادئ', `
    const quiet = (a) => a.play('air-swift', { x: 0, y: 1.12, z: -1.2, rate: 1 });
    const limited = await render(2, quiet), free = await render(2, quiet, true);
    return { 'أثر المحدِّد dB': db(peak(limited)) - db(peak(free)), 'ذروة': db(peak(limited)) };`);
  for (const n of ['good', 'land', 'end']) await run(`${n} وحده`, `const one = (a) => a.play('${n}', { delay: 0.3 }), x = await render(3, one), f = await render(3, one, true); return { 'بلا محدِّد dBFS': db(peak(f)), 'بعده dBFS': db(peak(x)) };`);
  await run('أسوأ مزيج', `
    const crowd = ['land', 'good', 'mastery', 'rim', 'question'];
    const all = (a, at) => { a.startAmbience(); a.setRhythm(true); for (let k = 0; k < 8; k++) at(1 + k * 0.4, () => crowd.forEach((n) => a.play(n))); };
    const x = await render(6, all), f = await render(6, all, true);
    window.mix = wav(x);
    return { 'بلا محدِّد dBFS': db(peak(f)), 'بعده dBFS': db(peak(x)), 'عينات فوق 1': x.flatMap((d) => [...d].filter((v) => Math.abs(v) >= 1)).length };`);
  await run('كل الأصوات معاً', `
    const names = ['pluck', 'crack', 'voice-0', 'air-deep', 'creak', 'land', 'rim', 'good', 'bad', 'fade', 'question', 'questionEnd', 'mastery', 'count', 'go', 'end'];
    const x = await render(3, (a) => { a.startAmbience(); a.setRhythm(true); for (const n of names) a.play(n, { delay: 0.5 }); });
    return { 'بعده dBFS': db(peak(x)) };`);
  await run('جولة نموذجية', `const x = await render(34, round); window.game = wav(x); return { 'ذروة dBFS': db(peak(x)) };`);
  for (const k of ['أسوأ مزيج', 'كل الأصوات معاً']) need(out[k]['بعده dBFS'] < -1, `${k} يقترب من التشوه`);
  mkdirSync('work/audio', { recursive: true });
  await save('mix');
  await save('game', 'round');

  for (const [bed, start, period] of [['ambience', 'a.startAmbience()', 36], ['rhythm', 'a.setRhythm(true)', 44]]) {
    const r = await run(`تكرار ${bed}`, `
      const x = await render(${period * 2 + 3}, (a) => ${start});
      return { 'فرقعة الوصلة 1': click(x, ${period}), 'فرقعة الوصلة 2': click(x, ${period * 2}), 'انحراف بعد دورة': drift(x, ${period}), 'مستوى dBFS': db(rms(x[0], 5, ${period})) };`);
    need(r['فرقعة الوصلة 1'] < 1.1 && r['فرقعة الوصلة 2'] < 1.1, `وصلة ${bed}`);
    need(r['انحراف بعد دورة'] < 1e-3, `طول دورة ${bed}`);
  }
  await run('الاتجاه: يمين ناقص يسار dB', `
    const side = async (x, yaw = 0) => { const r = await render(1, (a) => { a.setListener(yaw); a.play('pluck', { x, y: 1.9, z: -6.5 }); }); return db(rms(r[1], 0, 0.5)) - db(rms(r[0], 0, 0.5)); };
    return { 'الفتى': await side(-1.87), 'الفلاح': await side(0), 'الشيخ': await side(1.76), 'الوسط والكاميرا ملتفتة يميناً': await side(0, 0.4) };`);
  const d = out['الاتجاه: يمين ناقص يسار dB'];
  need(d['الفتى'] < -2 && d['الشيخ'] > 2 && Math.abs(d['الفلاح']) < 0.5 && d['الوسط والكاميرا ملتفتة يميناً'] < -1, 'الاتجاه');
  await run('الثمرة في الهواء', `
    const start = { x: -1.87, y: 1.7, z: -6.6 }, to = { x: 0.8, y: 0.9, z: -1.57 };
    const lean = (r, a, b) => db(rms(r[1], a, b)) - db(rms(r[0], a, b));
    const whole = await render(2, (a) => a.play('air-swift', { ...start, to, travel: 1.7, tag: 1 }));
    const cut = await render(2, (a, at) => { a.play('air-swift', { ...start, to, travel: 1.7, tag: 1 }); a.play('air-deep', { ...start, to, travel: 1.7, tag: 2 }); at(1.4, () => a.hush(1)); });
    const none = await render(2, (a, at) => { a.play('air-swift', { ...start, to, travel: 1.7, tag: 1 }); at(1.4, () => a.hush()); });
    const mid = await render(2, (a) => a.play('air-swift', { ...start, to, travel: 0.5, from: 1.2, tag: 1 }));
    return { 'اتجاهها عند الرمي dB': lean(whole, 0.05, 0.2), 'وعند السلة': lean(whole, 1.45, 1.65), 'علوّها من أولها إلى آخرها': db(rms(whole[0], 1.4, 1.65)) - db(rms(whole[0], 0.3, 0.6)), 'بعد إسكاتها وحدها': db(rms(cut[0], 1.62, 1.68)) - db(rms(whole[0], 1.45, 1.55)), 'وبعد إسكات الكل': db(rms(none[0], 1.62, 1.68)), 'من وسطها: مدتها': mid[0].findLastIndex((v) => Math.abs(v) > 1e-3) / RATE };`);
  const f = out['الثمرة في الهواء'];
  need(f['اتجاهها عند الرمي dB'] < -2 && f['وعند السلة'] > 2, 'الصوت لا يسير مع الثمرة');
  need(f['علوّها من أولها إلى آخرها'] > 6, 'الصوت لا يعلو مع الاقتراب');
  need(f['بعد إسكاتها وحدها'] > -25 && f['وبعد إسكات الكل'] < -60, 'إسكات الثمرة');
  need(Math.abs(f['من وسطها: مدتها'] - 0.55) < 0.08, 'العودة إلى وسط الصوت');
  await run('فوق الأجواء والإيقاع dB', `
    // النطاق الذي يُميَّز به الكلام والهواء، وأعلى خُمس ثانية من الصوت مقابل أعلى خُمس ثانية من الخلفية
    const band = async (x) => { const c = new OfflineAudioContext(1, x[0].length, RATE), b = c.createBuffer(2, x[0].length, RATE); x.forEach((d, i) => b.copyToChannel(d, i));
      const s = new AudioBufferSourceNode(c, { buffer: b }); s.connect(new BiquadFilterNode(c, { type: 'highpass', frequency: 350 })).connect(c.destination); s.start(); return (await c.startRendering()).getChannelData(0); };
    const top = (d) => { let m = 0; for (let t = 0.4; t < d.length / RATE - 0.25; t += 0.05) m = Math.max(m, rms(d, t, t + 0.2)); return db(m); };
    const back = top(await band(await render(12, (a) => { a.startAmbience(); a.setRhythm(true); })));
    const over = async (f) => top(await band(await render(2.6, (a, at) => at(0.45, () => f(a))))) - back;
    const man = [[-1.87, -5.84], [0.02, -5.5], [1.76, -5.7]], r = {};
    for (const [i, w] of ['الفتى', 'الفلاح', 'الشيخ'].entries()) for (const [k, how] of [['apple', ' بتفاحة'], ['watermelon', ' ببطيخة']]) r[w + how] = await over((a) => cues.shout(a, i, k, { x: man[i][0], y: 1.5, z: man[i][1] }, 1));
    for (const [k, how] of [['apple', 'هواء التفاحة'], ['mango', 'والمانجو'], ['banana', 'والموز'], ['grapes', 'والعنب'], ['watermelon', 'والبطيخة']]) r[how] = await over((a) => cues.fly(a, k, { x: 0, y: 1.5, z: -5.8 }, { x: 0.2, y: 0.9, z: -1.57 }, 1.7, 1));
    r['وقوع تفاحة'] = await over((a) => a.play('land', { x: 0.2, y: 0.9, z: -1.5 })); r['نقرة الصواب'] = await over((a) => a.play('good'));
    return r;`);
  // الأجواء والإيقاع هنا بأعلى مستواهما، وإعدادات اللعبة تخفضهما عن المؤثرات من 4 إلى 7 ديسيبل أخرى
  for (const [k, v] of Object.entries(out['فوق الأجواء والإيقاع dB'])) need(v > 0, `${k}: لا يُسمع بوضوح فوق الخلفية`);
  await run('البعد dB', `
    const at = async (z) => { const r = await render(1, (a) => { a.play('pluck', { x: 0, y: 1.12, z }); }); return db(rms(r[0], 0, 0.5)); };
    const near = await at(-1.2);
    return { 'عند 6.5 م': (await at(-6.5)) - near };`);

  // السياق الحقيقي: الفتح، والإيقاف، والاختفاء، والانقطاع، وازدحام الأصوات
  const real = await run('السياق الحقيقي', `
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const a = new GameAudio();
    a.play('good');
    await a.load(get, TRACKS);
    a.play('good');
    const before = a.voices.length;
    a.unlock(); a.unlock();
    a.play('click');
    const atOnce = a.voices.length;
    a.startAmbience(); a.setRhythm(true);
    await wait(700);
    const s = [a.ctx.state];
    a.suspend(); await wait(200); s.push(a.ctx.state);
    a.play('land'); const paused = a.voices.length;
    a.resume(); await wait(200); s.push(a.ctx.state);
    let hidden = true;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange')); await wait(200); s.push(a.ctx.state);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange')); await wait(200); s.push(a.ctx.state);
    await a.ctx.suspend(); await wait(300); s.push(a.ctx.state);
    let most = 0;
    for (let k = 0; k < 120; k++) { a.play(['land', 'good', 'air-swift', 'pluck', 'rim'][k % 5], { delay: k * 0.05, x: 1, amount: k / 120 }); most = Math.max(most, a.voices.length); }
    a.play('land', { x: NaN }); a.play('لا وجود له');
    a.setVolumes({ sfx: 0.5, ambience: 0, rhythm: 1 }); a.setListener(0.05); a.setRhythm(false); await wait(1500);
    const loops = Object.keys(a.loops).join();
    a.dispose(); a.play('good'); a.dispose();
    return { 'قبل الفتح': before, 'مع الفتح': atOnce, 'أثناء الإيقاف': paused, 'الحالات': s.join('، '), 'أكثر أصوات معاً': most, 'حلقات بعد إيقاف الإيقاع': loops };`);
  need(real['الحالات'] === 'running، suspended، running، suspended، running، running', 'حالات السياق');
  need(real['قبل الفتح'] === 0 && real['مع الفتح'] === 1 && real['أثناء الإيقاف'] === 0, 'أصوات في غير وقتها');
  need(real['أكثر أصوات معاً'] <= 16 && real['حلقات بعد إيقاف الإيقاع'] === 'ambience', 'حد الأصوات أو الحلقات');

  // متصفح يمنع الصوت قبل اللمسة، كما عند اللاعب
  const p = await strict.newPage();
  await p.goto(url);
  await p.until('window.ready');
  await p.eval(`(async () => { window.a = new GameAudio(); a.startAmbience(); await a.load(get, TRACKS); a.play('good'); document.getElementById('b').onclick = () => { a.unlock(); a.play('click'); }; })()`);
  const wait = p.logs.length;
  await p.click(100, 50);
  await sleep(600);
  out['منع الصوت قبل اللمسة'] = { 'تنبيهات قبل اللمسة': wait, 'الحالة بعدها': await p.eval('a.ctx.state'), 'الساعة تتقدم': await p.eval('a.ctx.currentTime > 0.1'), 'تنبيهات بعدها': p.logs.length - wait };
  need(out['منع الصوت قبل اللمسة']['الحالة بعدها'] === 'running' && out['منع الصوت قبل اللمسة']['الساعة تتقدم'] && !p.logs.length, `الفتح باللمسة ${p.logs.join(' | ')}`);
  need(!page.logs.length, `رسائل في السجل: ${page.logs.join(' | ')}`);
} finally {
  await Promise.all([chrome.close(), strict.close(), server.close()]);
}
for (const [k, v] of Object.entries(out)) console.log(k.padEnd(30), Object.entries(v).map(([a, b]) => `${a}: ${typeof b === 'number' && !Number.isInteger(b) ? +b.toFixed(Math.abs(b) < 0.01 ? 6 : 2) : b}`).join('  |  '));
console.log(bad.length ? `\nمخالفات:\n${bad.join('\n')}` : '\nكل الحدود محققة');
process.exit(bad.length ? 1 : 0);
