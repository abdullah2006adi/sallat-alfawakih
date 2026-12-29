// يختبر التحكم في نسخة النشر بأحداث حقيقية من المتصفح: فأرة ولوحة مفاتيح ولمس بأكثر من إصبع.
// node tools/input-check.mjs [web|single] [ملف لقطة الوضع الطولي] [ملف لقطة زر الإيقاف]
import { readFileSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';
import { serve } from './serve.mjs';

const server = await serve();
const url = process.env.GAME_URL ?? `${server.url}/${process.argv[2] ?? 'web'}/#test`;
let failed = 0;

/** قسم من الفحوص في متصفح خاص به، فتعمل الأقسام معاً ويُطبع كل منها مجتمعاً. */
async function part(title, run) {
  const lines = [title];
  const check = (name, ok, extra = '') => {
    if (!ok) failed++;
    lines.push(`${ok ? 'نجح ' : 'فشل '} ${name}${ok ? '' : `  ${extra}`}`);
  };
  const b = await launch();
  try {
    await run(b, check);
  } catch (e) {
    check('القسم اكتمل', false, e.stack);
  } finally {
    await b.close();
    console.log(lines.join('\n'));
  }
}

async function open(b, width, height, mobile) {
  const p = await b.newPage();
  await p.size(width, height, 1, mobile);
  await p.goto(url);
  await p.until('window.ready', 60000);
  // ما يمنعه اللاعب من سلوك المتصفح يُسجَّل بعد وصوله إلى آخر الصفحة
  await p.eval(`(() => { window.seen = { menu: null, touch: null }; addEventListener('contextmenu', (e) => (seen.menu = e.defaultPrevented)); addEventListener('touchmove', (e) => (seen.touch = e.defaultPrevented), { passive: true }); game.settings.seen = true; game.play('medium', 3); })()`);
  await p.until('game.sim.phase === "play"', 30000);
  return p;
}
const state = (p) => p.eval(`(() => { const s = game.sim, b = s.basket, q = game.stage.toScreen(b.pos); return { held: game.input.held, reach: b.reach, x: b.pos.x, y: b.pos.y, sx: q.x, sy: q.y, time: s.timeLeft, paused: game.paused }; })()`);

async function arrows(b, check) {
  const p = await b.newPage();
  await p.size(1280, 720, 1, false);
  await p.goto(url);
  await p.until('window.ready', 60000);
  await p.eval(readFileSync(new URL('player.js', import.meta.url), 'utf8'));
  // شكل السهم في شبكة نقاط تغطي الشاشة كلها، وفي وسط كل زر ظاهر
  const arrow = () =>
    p.eval(`(() => {
      const at = [];
      for (let i = 0; i <= 16; i++) for (let j = 0; j <= 9; j++) at.push([Math.min(innerWidth - 1, (innerWidth * i) / 16), Math.min(innerHeight - 1, (innerHeight * j) / 9)]);
      for (const e of document.querySelectorAll('button')) { const r = e.getBoundingClientRect(); if (r.width) at.push([r.x + r.width / 2, r.y + r.height / 2]); }
      return [...new Set(at.map(([x, y]) => getComputedStyle(document.elementFromPoint(x, y) ?? document.documentElement).cursor))].sort().join(' ');
    })()`);
  const gone = async (when) => {
    const a = await arrow();
    check(`غائب ${when}`, a === 'none', a);
  };
  const back = async (when) => {
    const a = await arrow();
    check(`ظاهر ${when}`, !/none/.test(a), a);
  };
  const spot = (label) => p.eval(`(() => { const e = [...document.querySelectorAll('button')].find((x) => x.offsetParent && x.textContent.includes(${JSON.stringify(label)})); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const press = async (x, y) => {
    await p.mouse('mouseMoved', x, y);
    await p.mouse('mousePressed', x, y, 'left', 1);
    await p.mouse('mouseReleased', x, y, 'left', 0);
  };
  const face = (sel) => p.eval(`getComputedStyle(document.querySelector('${sel}')).backgroundColor`);

  await back('في شاشة البداية');
  await p.eval('game.settings.seen = false');
  await press(...(await spot('ابدأ')));
  await p.until('game.mode === "guide"', 20000);
  await sleep(60);
  await gone('في الشرح');
  const dim = await face('.skip');
  await p.mouse('mouseMoved', ...(await spot('تخطي')));
  await sleep(260);
  check('وزر التخطي يضيء تحت الفأرة', (await face('.skip')) !== dim, dim);
  await press(...(await spot('تخطي')));
  await p.until('game.mode === "round"', 20000);
  await gone('في العد قبل البداية');
  await p.until('game.sim.phase === "play"', 30000);
  await p.mouse('mouseMoved', 640, 520);
  await gone('أثناء اللعب');
  // تسريع الزمن حتى أول مراجعة سؤال
  await p.eval(`(() => { const f = game.frame.bind(game); const t0 = performance.now(); window.pace = 5; let t = t0, last = t0; game.frame = (now) => { t += (now - last) * pace; last = now; f(t); }; bot.play('all'); })()`);
  await p.until('game.sim.phase === "review"', 60000);
  await gone('في مراجعة السؤال');
  await p.until('game.sim.phase === "play"', 30000);
  await p.eval('pace = 1; bot.stop()');
  const calm = await face('.round-btn');
  await p.mouse('mouseMoved', 3, 3);
  await sleep(260);
  check('زر الإيقاف يضيء حين تبلغ الفأرة زاوية الشاشة', (await face('.round-btn')) !== calm, calm);
  if (process.argv[4]) await p.shot(process.argv[4]);
  await press(3, 3);
  await sleep(120);
  check('والضغط في الزاوية يوقف اللعبة', await p.eval('game.paused'));
  await back('عند الإيقاف');
  await press(...(await spot('متابعة')));
  await sleep(120);
  await gone('في عد العودة');
  await p.until('!game.paused', 20000);
  await gone('بعد العودة');
  for (const [code, look, when] of [['Escape', back, 'بعد الإيقاف بمفتاح Esc'], ['Escape', gone, 'بعد المتابعة به']]) {
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', code, key: code, windowsVirtualKeyCode: 27 });
    await p.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: code, windowsVirtualKeyCode: 27 });
    await sleep(120);
    await look(when);
  }
  await p.until('!game.paused', 20000);
  await p.eval('bot.finish(1)');
  await p.until('game.mode === "result"', 30000);
  await sleep(300);
  await back('في النتيجة');
  await p.until('!document.querySelector(".result").hidden', 30000);
  await press(...(await spot('إعادة اللعب')));
  await p.until('game.mode === "round"', 20000);
  await sleep(60);
  await gone('في الجولة التالية');
  check('بلا أخطاء', !p.logs.some((x) => /exception|\[error\]/.test(x)), p.logs.join('\n'));
  await p.close();
}
async function desktop(b, check) {
  const p = await open(b, 1280, 720, false);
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
async function phone(b, check) {
  const p = await open(b, 844, 390, true);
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
  check('الإصبع الثاني لا يحركها', Math.abs(d.sx - 560) < 15, JSON.stringify([c, d]));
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

await Promise.all([part('السهم', arrows), part('الحاسوب', desktop), part('الجوال', phone)]);
server.close();
console.log(failed ? `فشل ${failed}` : 'نجحت كل فحوص التحكم');
process.exit(failed ? 1 : 0);
