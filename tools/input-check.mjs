// يختبر التحكم في نسخة النشر بأحداث حقيقية من المتصفح: فأرة ولوحة مفاتيح ولمس بأكثر من إصبع.
// node tools/input-check.mjs [web|single] [ملف لقطة الوضع الطولي]
import { launch, sleep } from './cdp.mjs';
import { serve } from './serve.mjs';

const server = await serve();
const url = `${server.url}/${process.argv[2] ?? 'web'}/#test`;
const b = await launch();
let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'نجح ' : 'فشل '} ${name}${ok ? '' : `  ${extra}`}`);
};

async function open(width, height, mobile) {
  const p = await b.newPage();
  await p.size(width, height, 1, mobile);
  await p.goto(url);
  await p.until('window.ready', 60000);
  // ما يمنعه اللاعب من سلوك المتصفح يُسجَّل بعد وصوله إلى آخر الصفحة
  await p.eval(`(() => { window.seen = { menu: null, touch: null }; addEventListener('contextmenu', (e) => (seen.menu = e.defaultPrevented)); addEventListener('touchmove', (e) => (seen.touch = e.defaultPrevented), { passive: true }); game.settings.seen = true; game.play('medium', 3); })()`);
  await p.until('game.sim.phase === "play"', 8000);
  return p;
}
const state = (p) => p.eval(`(() => { const s = game.sim, b = s.basket, q = game.stage.toScreen(b.pos); return { held: game.input.held, reach: b.reach, x: b.pos.x, y: b.pos.y, sx: q.x, sy: q.y, time: s.timeLeft, paused: game.paused }; })()`);

{
  console.log('الحاسوب');
  const p = await open(1280, 720, false);
  await p.mouse('mouseMoved', 400, 560);
  await sleep(450);
  const a = await state(p);
  check('السلة تتبع الفأرة', Math.abs(a.sx - 400) < 45, JSON.stringify(a));
  await p.mouse('mouseMoved', 860, 500);
  await sleep(450);
  const c = await state(p);
  check('وتنتقل معها يميناً وإلى أعلى', c.x > a.x + 0.3 && c.y > a.y, JSON.stringify([a, c]));
  check('لا مد بلا ضغط', c.reach < 0.05 && !c.held);
  await p.mouse('mousePressed', 860, 500, 'right', 2);
  await sleep(300);
  check('الزر الأيمن يمد السلة', (await state(p)).reach > 0.95);
  await p.mouse('mouseMoved', 700, 520, 'right', 2);
  await sleep(350);
  const d = await state(p);
  check('وتتحرك وهي ممدودة', d.reach > 0.95 && d.x < c.x - 0.1, JSON.stringify(d));
  await p.mouse('mouseReleased', 700, 520, 'right', 0);
  await sleep(350);
  check('وتعود بتركه', (await state(p)).reach < 0.05);
  check('قائمة الزر الأيمن ممنوعة', (await p.eval('seen.menu')) === true, String(await p.eval('seen.menu')));
  await p.mouse('mousePressed', 700, 520, 'left', 1);
  await sleep(250);
  check('الزر الأيسر بديل', (await state(p)).reach > 0.95);
  await p.mouse('mouseReleased', 700, 520, 'left', 0);
  await sleep(300);
  const key = (type, code, k) => p.send('Input.dispatchKeyEvent', { type, code, key: k, windowsVirtualKeyCode: code === 'Space' ? 32 : 27 });
  await key('keyDown', 'Space', ' ');
  await sleep(250);
  check('مفتاح المسافة بديل', (await state(p)).reach > 0.95);
  await key('keyUp', 'Space', ' ');
  await sleep(300);
  check('ويعيدها بتركه', (await state(p)).reach < 0.05);
  await key('keyDown', 'Escape', 'Escape');
  await key('keyUp', 'Escape', 'Escape');
  await sleep(150);
  const e = await state(p);
  await sleep(500);
  const f = await state(p);
  check('مفتاح Esc يوقف اللعبة والمؤقت', e.paused && e.time === f.time);
  await key('keyDown', 'Escape', 'Escape');
  await key('keyUp', 'Escape', 'Escape');
  await sleep(700);
  check('والعودة بعد عد قصير', (await state(p)).paused);
  await sleep(1300);
  check('ثم تستمر', !(await state(p)).paused);
  // صفحة أخرى في الأمام، كمن بدّل التبويب أو أقفل الجهاز
  await p.eval(`Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`);
  await sleep(100);
  check('إخفاء الصفحة يوقف اللعبة', (await state(p)).paused);
  check('بلا أخطاء', !p.logs.some((x) => /exception|\[error\]/.test(x)), p.logs.join('\n'));
  await p.close();
}
{
  console.log('الجوال');
  const p = await open(844, 390, true);
  await p.touch('touchStart', [[300, 330]]);
  await sleep(450);
  const a = await state(p);
  check('وضع الإصبع يمد السلة', a.reach > 0.95 && a.held, JSON.stringify(a));
  check('والسلة فوق الإصبع لا تحته', a.sy < 330 - 20, JSON.stringify(a));
  await p.touch('touchMove', [[420, 320]]);
  await p.touch('touchMove', [[560, 300]]);
  await sleep(450);
  const c = await state(p);
  check('السحب يحركها', c.x > a.x + 0.3 && c.y > a.y, JSON.stringify([a, c]));
  check('المتصفح لا يمرر الصفحة', (await p.eval('seen.touch')) === true && (await p.eval('scrollY')) === 0);
  await p.touch('touchStart', [[560, 300], [120, 200]]);
  await p.touch('touchMove', [[560, 300], [200, 350]]);
  await sleep(350);
  const d = await state(p);
  check('الإصبع الثاني لا يحركها', Math.abs(d.x - c.x) < 0.03, JSON.stringify([c, d]));
  await p.touch('touchEnd', []);
  await sleep(350);
  const e = await state(p);
  check('رفع الأصابع يعيدها', e.reach < 0.05 && !e.held, JSON.stringify(e));
  await p.send('Input.synthesizePinchGesture', { x: 420, y: 200, scaleFactor: 2.5 }).catch(() => {});
  check('التكبير بإصبعين ممنوع', (await p.eval('visualViewport.scale')) === 1);
  await p.touch('touchStart', [[420, 60]]);
  await sleep(900);
  await p.touch('touchEnd', []);
  check('الضغط المطول لا يحدد نصاً', (await p.eval('String(getSelection())')) === '');
  await p.size(390, 844, 1, true);
  await sleep(500);
  const f = await state(p);
  await sleep(600);
  const g = await state(p);
  if (process.argv[3]) await p.shot(process.argv[3]);
  check('الوضع الطولي: طلب تدوير لطيف والمؤقت متوقف', f.time === g.time && (await p.eval('!document.querySelector(".turn").hidden')), JSON.stringify([f.time, g.time]));
  await p.size(844, 390, 1, true);
  await sleep(1200);
  const h = await state(p);
  check('والعودة إلى العرض تكمل الجولة', h.time < g.time, JSON.stringify([g.time, h.time]));
  check('بلا أخطاء', !p.logs.some((x) => /exception|\[error\]/.test(x)), p.logs.join('\n'));
  await p.close();
}
await b.close();
server.close();
console.log(failed ? `فشل ${failed}` : 'نجحت كل فحوص التحكم');
process.exit(failed ? 1 : 0);
