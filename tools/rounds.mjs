// جولات متتابعة في المتصفح على نسخة النشر: لا توقف، ولا أخطاء، ولا نمو في الذاكرة. ثم فقد سياق الرسم وعودته.
// node tools/rounds.mjs [web|single|file] [عدد الجولات] [تسريع الزمن]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch, sleep } from './cdp.mjs';
import { serve } from './serve.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const kind = process.argv[2] ?? 'web';
const count = Number(process.argv[3] ?? 10);
const speed = Number(process.argv[4] ?? 4);
const server = await serve();
const url = kind === 'file' ? `${pathToFileURL(join(root, 'release', 'single', 'index.html')).href}#test` : `${server.url}/${kind}/#test`;
const b = await launch();
const p = await b.newPage();
await p.size(844, 390, 2, true);
await p.goto(url);
await p.until('window.ready', 60000);
await p.eval(readFileSync(join(root, 'tools', 'player.js'), 'utf8'));
// الزمن الذي تراه اللعبة أسرع من الحقيقي، والرسم والصوت والواجهة كلها عاملة
await p.eval(`(() => { const f = game.frame.bind(game); const t0 = performance.now(); game.frame = (now) => f(t0 + (now - t0) * ${speed}); game.settings.seen = true; game.settings.quality = 1; game.stage.setQuality(1); })()`);

// أي نص يظهر للاعب وفيه أثر من البرنامج، مثل null، يُحفظ حتى نهاية الاختبار
await p.eval(`(() => { window.stray = new Set(); const look = () => { const m = document.body.innerText.match(/.*(null|undefined|NaN|\\[object).*/); if (m) stray.add(m[0]); }; new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true }); look(); })()`);

const measure = async () => {
  await p.send('HeapProfiler.collectGarbage');
  const { usedSize } = await p.send('Runtime.getHeapUsage'); // القياس الدقيق، لا performance.memory المقرَّب
  const m = await p.eval(`(() => { const i = game.stage.renderer.info; return { heap: ${usedSize / 1048576}, textures: i.memory.textures, geometries: i.memory.geometries, programs: i.programs.length, dom: document.querySelectorAll('*').length, scene: (() => { let n = 0; game.stage.scene.traverse(() => n++); return n; })() }; })()`);
  return m;
};
const rows = [];
const levels = ['easy', 'medium', 'hard'];
const policies = ['right', 'all', 'none', 'right'];
for (let i = 0; i < count; i++) {
  const t = Date.now();
  await p.eval(`game.play(${JSON.stringify(levels[i % 3])}, ${i + 1}); bot.play(${JSON.stringify(policies[i % 4])})`);
  // وعد واحد داخل الصفحة بدل السؤال المتكرر من خارجها، لأن كل سؤال يترك أثراً في الذاكرة المقيسة
  await p.eval('new Promise((done) => { const t = setInterval(() => { if (game.mode !== "result" || document.querySelector(".result").hidden) return; clearInterval(t); done(); }, 100); })');
  const r = await p.eval('({ score: game.sim.result.score, reason: game.sim.result.endReason, used: game.sim.result.secondsUsed })');
  const m = await measure();
  rows.push(m);
  console.log(`جولة ${String(i + 1).padStart(2)} ${levels[i % 3].padEnd(6)} ${policies[i % 4].padEnd(5)} الدرجة ${r.score} (${r.reason}، ${r.used} ث) في ${((Date.now() - t) / 1000).toFixed(0)} ث | الذاكرة ${m.heap.toFixed(2)} م.ب، خامات ${m.textures}، أشكال ${m.geometries}، برامج ${m.programs}، عناصر ${m.dom}، مشهد ${m.scene}`);
}
let bad = 0;
const check = (name, ok, extra = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'نجح ' : 'فشل '} ${name} ${ok ? '' : extra}`);
};
// الجولتان الأوليان تملآن المخازن، فيُقاس النمو بعدهما. وما يبقى من نمو طفيف هو ترجمة المتصفح للبرنامج، لا كائنات من اللعبة
const half = rows.slice(Math.min(2, rows.length - 1));
const slope = (half.at(-1).heap - half[0].heap) / Math.max(1, half.length - 1);
check(`نمو الذاكرة ${(slope * 1024).toFixed(0)} ك.ب في الجولة`, slope < 0.1);
check('عدد الأشكال ثابت', half.at(-1).geometries <= half[0].geometries + 1, JSON.stringify(half.map((r) => r.geometries)));
check('الخامات لا تتراكم', half.at(-1).textures <= Math.max(...half.slice(0, 3).map((r) => r.textures)) + 4, JSON.stringify(half.map((r) => r.textures)));
check('لا برامج رسم جديدة أثناء اللعب', half.at(-1).programs === half[0].programs, JSON.stringify(rows.map((r) => r.programs)));
check('عناصر المشهد لا تتراكم', half.at(-1).scene <= Math.max(...half.slice(0, 3).map((r) => r.scene)) + 6, JSON.stringify(half.map((r) => r.scene)));

// فقد سياق الرسم أثناء اللعب ثم عودته
await p.eval('game.play("medium", 5); bot.play("right"); window.lose = game.stage.renderer.getContext().getExtension("WEBGL_lose_context")');
await p.eval('bot.when((s) => s.flights.length > 0 && s.points > 0, false)');
await p.eval('lose.loseContext()');
await sleep(500);
check('عند فقد السياق تتوقف اللعبة وتظهر شاشة الإيقاف', await p.eval('game.paused && !document.querySelector(".paused").hidden'));
await p.eval('lose.restoreContext()');
await sleep(1200);
await p.eval('[...document.querySelectorAll(".paused .btn.main")][0].click()');
await sleep(1200);
check('تستمر الجولة بعدها', await p.eval('!game.paused && game.sim.phase !== "end"'));
// ثم مرة واللعبة متوقفة، فتُقارن الصورتان في اللحظة نفسها
const pixels = () => p.eval(`(() => { game.stage.render(); const c = document.createElement('canvas'); c.width = 64; c.height = 32; const x = c.getContext('2d'); x.drawImage(game.stage.canvas, 0, 0, 64, 32); return [...x.getImageData(0, 0, 64, 32).data]; })()`);
await p.eval('game.pause()');
await sleep(400);
const before = await pixels();
await p.eval('lose.loseContext()');
await sleep(400);
await p.eval('lose.restoreContext()');
await sleep(1200);
const after = await pixels();
const diff = before.reduce((n, v, i) => n + Math.abs(v - after[i]), 0) / before.length;
check(`يعود المشهد كما كان (الفرق ${diff.toFixed(2)} من 255، ومعظمه حركة الأوراق)`, diff < 3);

const stray = await p.eval('[...stray]');
check('لا كلمة برمجية في نص ظاهر', stray.length === 0, stray.join(' | '));
const errors = p.logs.filter((x) => /exception|\[error\]/.test(x));
check('بلا أخطاء في المتصفح', errors.length === 0, errors.slice(0, 5).join('\n'));
const outside = p.requests.filter((u) => !/^(data|blob|about):/.test(u) && !u.startsWith(url.split('#')[0].replace(/index\.html$/, '')));
check('لا طلب إلى خادم خارجي', outside.length === 0, outside.join('\n'));
if (kind === 'file') check('الملف الواحد لا يطلب أي ملف آخر', p.requests.filter((u) => !/^(data|blob|about):/.test(u)).length === 1, p.requests.slice(0, 4).join('\n'));
await b.close();
server.close();
console.log(bad ? `فشل ${bad}` : 'نجح اختبار الجولات المتتابعة');
process.exit(bad ? 1 : 0);
