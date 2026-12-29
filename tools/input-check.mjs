// يختبر التحكم في نسخة النشر بأحداث حقيقية من المتصفح: فأرة ولوحة مفاتيح ولمس بأكثر من إصبع.
// node tools/input-check.mjs [web|single] [ملف لقطة الوضع الطولي] [ملف لقطة زر الإيقاف]
import { readFileSync } from 'node:fs';
import { launch, sleep } from './cdp.mjs';
import { serve } from './serve.mjs';

const server = await serve();
const url = process.env.GAME_URL ?? `${server.url}/${process.argv[2] ?? 'web'}/#test`;
let failed = 0;

/** حال اللعبة حين يتوقف الفحص، ليُعرف السبب من أول مرة. */
const STATE = `JSON.stringify({ mode: game.mode, phase: game.sim?.phase, paused: game.paused, by: window.stoppedBy, frames: game.frames, seconds: Math.round(performance.now() / 1000), hidden: document.hidden, focus: document.hasFocus(), glLost: game.stage.renderer.getContext().isContextLost(), held: window.grip.held, asked: window.grip.asked, refused: window.grip.refused })`;
/** يحفظ سبب آخر إيقاف. */
const WATCH = `(() => { const f = game.pause.bind(game); game.pause = () => { if (!game.paused) window.stoppedBy = [Math.round(performance.now()), window.event?.type, new Error().stack.split('\\n').slice(2, 6).map((x) => x.trim().replace(/https?:.*\\//, '')).join(' < ')]; f(); }; })()`;

/** قسم من الفحوص في متصفح خاص به، فتعمل الأقسام معاً ويُطبع كل منها مجتمعاً. */
async function part(title, run) {
  const lines = [];
  const t0 = Date.now();
  const check = (name, ok, extra = '') => {
    if (!ok) failed++;
    lines.push(`${ok ? 'نجح ' : 'فشل '} ${name}${ok ? '' : `  ${extra}`}`);
  };
  const b = await launch();
  let page;
  try {
    await run({ newPage: async () => (page = await b.newPage()) }, check);
  } catch (e) {
    check('القسم اكتمل', false, `${e.stack}\n${await page?.eval(STATE).catch(String)}`);
  } finally {
    await b.close();
    console.log([`${title} (${Math.round((Date.now() - t0) / 1000)} ث)`, ...lines].join('\n'));
  }
}

async function open(b, width, height, mobile) {
  const p = await b.newPage();
  await p.size(width, height, 1, mobile);
  await p.goto(url);
  await p.until('window.ready', 60000);
  await p.eval(WATCH);
  // ما يمنعه اللاعب من سلوك المتصفح يُسجَّل بعد وصوله إلى آخر الصفحة
  await p.eval(`(() => { window.seen = { menu: null, touch: null }; addEventListener('contextmenu', (e) => (seen.menu = e.defaultPrevented)); addEventListener('touchmove', (e) => (seen.touch = e.defaultPrevented), { passive: true }); game.settings.seen = true; game.play('medium', 3); })()`);
  await p.until('game.sim.phase === "play"', 30000);
  return p;
}
const state = (p) => p.eval(`(() => { const s = game.sim, b = s.basket, q = game.stage.toScreen(b.pos); return { held: game.input.held, reach: b.reach, x: b.pos.x, y: b.pos.y, sx: q.x, sy: q.y, time: s.timeLeft, paused: game.paused }; })()`);

/** صفحة تُقاد بفأرة حقيقية من المتصفح، والفأرة فيها تُمسك. */
async function hands(b, check) {
  const p = await b.newPage();
  await p.size(1280, 720, 1, false);
  await p.goto(url);
  await p.until('window.ready', 60000);
  await p.eval(WATCH);
  await p.eval(readFileSync(new URL('player.js', import.meta.url), 'utf8'));
  // شكل السهم في شبكة نقاط تغطي الشاشة كلها، وفي وسط كل زر ظاهر. ويُنتظر إطاران، فلا تختلف النتيجة إن كان الجهاز مشغولاً
  const look = (now) =>
    p.eval(`(async () => {
      if (!${Boolean(now)}) await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const at = [];
      for (let i = 0; i <= 16; i++) for (let j = 0; j <= 9; j++) at.push([Math.min(innerWidth - 1, (innerWidth * i) / 16), Math.min(innerHeight - 1, (innerHeight * j) / 9)]);
      for (const e of document.querySelectorAll('button')) { const r = e.getBoundingClientRect(); if (r.width) at.push([r.x + r.width / 2, r.y + r.height / 2]); }
      return { held: window.grip.held, arrow: [...new Set(at.map(([x, y]) => getComputedStyle(document.elementFromPoint(x, y) ?? document.documentElement).cursor))].sort().join(' ') };
    })()`);
  const inside = async (when) => {
    const s = await look();
    check(`ممسوكة بلا سهم ${when}`, s.held && s.arrow === 'none', JSON.stringify(s));
  };
  const outside = async (when, now) => {
    const s = await look(now);
    check(`طليقة بسهمها ${when}`, !s.held && !/none/.test(s.arrow), JSON.stringify(s));
  };
  const spot = (label) => p.eval(`(() => { const e = [...document.querySelectorAll('button')].find((x) => x.offsetParent && x.textContent.includes(${JSON.stringify(label)})); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  let at = [640, 360];
  const press = async (button = 'left') => {
    await p.mouse('mousePressed', ...at, button, button === 'left' ? 1 : 2);
    await p.mouse('mouseReleased', ...at, button, 0);
  };
  const move = async (x, y) => p.mouse('mouseMoved', ...(at = [x, y]));
  const click = async (label) => {
    await move(...(await spot(label)));
    await press();
  };
  const basket = () => p.eval('(() => { const b = game.sim?.basket ?? game.world.restBasket; return { x: b.sx.x, y: b.sy.x, reach: b.reach, max: game.stage.view.xMax }; })()');
  const face = (sel) => p.eval(`getComputedStyle(document.querySelector('${sel}')).backgroundColor`);
  const clean = async () => {
    check('بلا أخطاء', !p.logs.some((x) => /exception|\[error\]/.test(x)), p.logs.join('\n'));
    await p.close();
  };
  /** الدفع إلى زاوية النافذة يبلغ الزر مهما كان مقاسها. */
  const corner = async (name, sel, bottom) => {
    const bad = [];
    for (const [w, h] of [[1920, 950], [1920, 1080], [2560, 1300], [3440, 1300], [1366, 640], [1024, 768], [640, 360], [1280, 720]]) {
      await p.size(w, h, 1, false);
      await sleep(120);
      if (!(await p.eval(`document.elementFromPoint(0, ${bottom ? 'innerHeight - 1' : 0})?.closest('button') === document.querySelector('${sel}')`))) bad.push(`${w}×${h}`);
    }
    check(`الزاوية تبلغ ${name} بكل مقاس`, !bad.length, bad.join(' '));
  };
  return { p, inside, outside, press, move, click, basket, face, corner, clean, spot: () => at };
}

/** الفأرة ممسوكة من ضغطة البداية إلى النتيجة، ولا حد لدفعها. */
async function grip(b, check) {
  const { p, inside, outside, press, move, click, basket, face, corner, clean, spot } = await hands(b, check);
  await outside('في شاشة البداية');
  await p.eval('game.settings.seen = false');
  const idle = await basket();
  await click('ابدأ');
  await p.until('game.mode === "guide" && window.grip.held', 20000);
  await sleep(250);
  await inside('في الشرح');
  const calm = await basket();
  check('ولا تقفز السلة إلى مكان الزر', Math.abs(calm.x - idle.x) < 0.01 && Math.abs(calm.y - idle.y) < 0.02, JSON.stringify([idle, calm]));
  await move(spot()[0] - 200, spot()[1] - 60);
  await sleep(300);
  const moved = await basket();
  check('وتتحرك بمقدار حركة الفأرة', moved.x < calm.x - 0.3 && moved.y > calm.y, JSON.stringify([calm, moved]));
  await p.key('Escape');
  await sleep(120);
  check('مفتاح Esc يوقف الشرح', await p.eval('game.paused && game.mode === "guide"'));
  await outside('والشرح متوقف');
  await click('متابعة');
  await p.until('!game.paused && window.grip.held', 5000);
  check('ويكمل من حيث وقف', (await p.eval('game.mode')) === 'guide');
  await p.eval('game.stepGuide = () => {}');
  await corner('زر التخطي', '.skip', true);
  const dim = await face('.skip');
  await p.eval('window.grip.push(-1500, 700, 12)');
  await sleep(260);
  check('زر التخطي يضيء حين تُدفع الفأرة إليه', (await face('.skip')) !== dim, dim);
  await press();
  await p.until('game.mode === "round"', 1000);
  await p.eval('void (window.first = game.sim)');
  await press();
  check('وضغطة ثانية في مكانه لا تعيد الجولة', await p.eval('window.first === game.sim'));
  await inside('في العد قبل البداية');
  await p.until('game.sim.phase === "play"', 30000);

  // يد تدفع الفأرة يميناً ما يساوي عدة شاشات، ثم ترجع قليلاً
  await p.eval('window.grip.push(7000, 0, 30)');
  await sleep(200);
  const far = await basket();
  check('دفعها يميناً بلا حد يوقف السلة عند آخر مداها', far.x > far.max * 0.93, JSON.stringify(far));
  await inside('بعد الدفع إلى ما وراء الشاشة');
  await move(spot()[0] - 100, spot()[1]);
  await sleep(150);
  const back = await basket();
  check('والرجوع يحركها فوراً', back.x < far.x - 0.06, JSON.stringify([far, back]));
  await p.mouse('mousePressed', ...spot(), 'right', 2);
  await sleep(250);
  check('الزر الأيمن يمد السلة', (await basket()).reach > 0.95);
  await p.mouse('mouseReleased', ...spot(), 'right', 0);
  await sleep(300);
  await p.mouse('mousePressed', ...spot(), 'left', 1);
  await sleep(250);
  check('والأيسر كذلك، ولا يوقف اللعبة', (await basket()).reach > 0.95 && !(await p.eval('game.paused')));
  await p.mouse('mouseReleased', ...spot(), 'left', 0);

  // تسريع الزمن حتى أول مراجعة سؤال، واللاعب الآلي يقود الفأرة الممسوكة
  await p.eval(`(() => { const f = game.frame.bind(game); const t0 = performance.now(); window.pace = 5; let t = t0, last = t0; game.frame = (now) => { t += (now - last) * pace; last = now; f(t); }; bot.play('all'); })()`);
  await p.until('game.sim.phase === "review"', 60000);
  await inside('في مراجعة السؤال');
  await p.until('game.sim.phase === "play"', 30000);
  await p.eval('pace = 1; bot.stop()');
  check('واللعب بها يلتقط الثمار', (await p.eval('game.sim.points')) > 0);
  await p.eval('bot.finish(1)');
  await p.until('game.mode === "result"', 30000);
  await sleep(300);
  await outside('في النتيجة');
  await p.until('!document.querySelector(".result").hidden', 30000);
  await click('إعادة اللعب');
  await p.until('game.mode === "round"', 20000);
  await sleep(120);
  await inside('في الجولة التالية');
  await clean();
}

/** كل طرق الإيقاف تطلق الفأرة، والعودة تمسكها. */
async function stops(b, check) {
  const { p, inside, outside, press, click, basket, face, corner, clean } = await hands(b, check);
  await p.eval('game.settings.seen = true');
  await click('ابدأ');
  await p.until('game.sim?.phase === "play" && window.grip.held', 30000);
  await p.eval('window.grip.push(150, -40, 8)');
  await sleep(200);

  await corner('زر الإيقاف', '.hud .round-btn', false);
  const plain = await face('.round-btn');
  await p.eval('window.grip.push(-2600, -1500, 12)');
  await sleep(260);
  check('زر الإيقاف يضيء حين تُدفع الفأرة إلى الزاوية', (await face('.round-btn')) !== plain, plain);
  if (process.argv[4]) await p.shot(process.argv[4]);
  await press();
  await sleep(150);
  check('والضغط عنده يوقف اللعبة', await p.eval('game.paused'));
  await outside('عند الإيقاف بالزر');
  const before = await basket();
  await click('متابعة');
  await sleep(150);
  await inside('في عد العودة');
  await p.until('!game.paused', 20000);
  await sleep(200);
  const after = await basket();
  check('وتعود السلة من حيث كانت، لا من مكان الزر', Math.abs(after.x - before.x) < 0.03 && Math.abs(after.y - before.y) < 0.03, JSON.stringify([before, after]));

  await p.key('Escape');
  await sleep(120);
  check('مفتاح Esc يوقف اللعبة', await p.eval('game.paused'));
  await outside('بعد مفتاح Esc');
  await p.key('Escape');
  await sleep(120);
  check('ولا يكمل اللعب والفأرة طليقة', await p.eval('game.paused && !game.resumeAt'));
  // المتصفح يرفض الإمساك ثانيةً وربعاً بعد Esc، فتعيد اللعبة الطلب وحدها
  const refused = await p.eval('(window.grip.busy = 3, window.grip.refused)');
  await click('متابعة');
  await p.until('window.grip.held && !game.paused', 20000);
  check('المتابعة السريعة بعده تنجح ولو رفض المتصفح أول مرة', (await p.eval('window.grip.refused')) >= refused + 3);
  await inside('بعد المتابعة');

  await p.key('Escape');
  await sleep(120);
  for (const type of ['keyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, code: 'Enter', key: 'Enter', windowsVirtualKeyCode: 13, ...(type === 'keyDown' ? { text: '\r' } : {}) });
  await sleep(100);
  check('مفتاح الإدخال يتابع', (await p.eval('game.resumeAt')) > 0);
  await p.until('window.grip.held', 5000);
  await p.key('Escape');
  await sleep(1800);
  check('والإيقاف أثناء عد العودة يلغيه', await p.eval('game.paused && !game.resumeAt'));
  await outside('بعد إلغاء العد');
  await click('متابعة');
  await p.until('!game.paused', 20000);

  // جهاز بطيء لم يرسم بعدُ إطاراً بعد الإيقاف
  await p.eval('void (game.frame = () => {})');
  await p.key('Escape');
  await outside('مع الإيقاف نفسه ولو تأخر الرسم', true);
  await p.eval('void (delete game.frame, game.last = performance.now())');
  await click('متابعة');
  await p.until('!game.paused && window.grip.held', 20000);

  await p.eval('dispatchEvent(new Event("blur"))');
  await sleep(120);
  check('الانتقال إلى نافذة أخرى يوقف اللعبة', await p.eval('game.paused'));
  await outside('عند الانتقال إلى نافذة أخرى');
  await click('متابعة');
  await p.until('!game.paused', 20000);

  // مفتاح المسافة مضغوط يمد السلة، ثم Esc قبل تركه: لا يعود اللعب بتركه
  const space = (type, autoRepeat = false) => p.send('Input.dispatchKeyEvent', { type, code: 'Space', key: ' ', windowsVirtualKeyCode: 32, autoRepeat, ...(type === 'keyDown' ? { text: ' ' } : {}) });
  await space('keyDown');
  await sleep(200);
  const out = (await basket()).reach;
  await p.key('Escape');
  await sleep(80);
  await space('keyDown', true);
  await space('keyUp');
  await sleep(150);
  check('وترك مفتاح المسافة بعد الإيقاف لا يعيد اللعب', out > 0.9 && (await p.eval('game.paused && !game.resumeAt')), String(out));
  await clean();
}

/** متصفح أو إطار لا يأذن بإمساك الفأرة: السلة تتبع السهم نفسه وهو مخفي. */
async function desktop(b, check) {
  const p = await open(b, 1280, 720, false);
  await p.eval('window.grip.deny = true');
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
  const space = (type) => p.send('Input.dispatchKeyEvent', { type, code: 'Space', key: ' ', windowsVirtualKeyCode: 32 });
  await space('keyDown');
  await sleep(250);
  check('مفتاح المسافة بديل', (await state(p)).reach > 0.95);
  await space('keyUp');
  await sleep(300);
  check('ويعيدها بتركه', (await state(p)).reach < 0.05);
  check('السهم مخفي وإن لم تُمسك الفأرة', (await p.eval('getComputedStyle(document.elementFromPoint(700, 520)).cursor')) === 'none');
  await p.key('Escape');
  await sleep(150);
  const e = await state(p);
  await sleep(500);
  const f = await state(p);
  check('مفتاح Esc يوقف اللعبة والمؤقت', e.paused && e.time === f.time);
  await p.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27, autoRepeat: true });
  await sleep(60);
  check('وتكراره وهو مضغوط لا يعيدها', await p.eval('game.paused && !game.resumeAt'));
  await p.key('Escape');
  await sleep(700);
  check('ويعيدها بعد عد قصير', (await state(p)).paused);
  await sleep(1300);
  check('ثم تستمر', !(await state(p)).paused);
  await p.eval('dispatchEvent(new Event("blur"))');
  await sleep(100);
  check('الضغط خارج اللعبة يوقفها', (await state(p)).paused);
  await p.key('Escape');
  await p.until('!game.paused', 20000);
  check('ولا يتكرر طلب الإمساك بعد رفضه', (await p.eval('window.grip.asked')) === 1, String(await p.eval('window.grip.asked')));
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
  await p.size(390, 844, 1, true);
  await sleep(400);
  await p.eval(`Object.defineProperty(document, 'hidden', { get: () => true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'))`);
  await p.size(844, 390, 1, true);
  await sleep(600);
  check('ومن أخفى الصفحة والجهاز طولي يعود إليها متوقفة', (await state(p)).paused);
  check('لا يُطلب إمساك الفأرة من لاعب بإصبعه', (await p.eval('window.grip.asked')) === 0);
  check('بلا أخطاء', !p.logs.some((x) => /exception|\[error\]/.test(x)), p.logs.join('\n'));
  await p.close();
}

await Promise.all([part('الفأرة الممسوكة', grip), part('الإيقاف والعودة بها', stops), part('حاسوب لا يأذن بإمساكها', desktop), part('الجوال', phone)]);
server.close();
console.log(failed ? `فشل ${failed}` : 'نجحت كل فحوص التحكم');
process.exit(failed ? 1 : 0);
