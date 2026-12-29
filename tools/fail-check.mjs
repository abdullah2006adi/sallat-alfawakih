// ما يراه الطالب حين تتعطل الأمور: شبكة تنقطع أو تعلق، ومتصفح قديم، وجهاز بلا رسم. يلزمه npm run build قبله.
// node tools/fail-check.mjs [web|single] [مجلد لقطات]
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { launch, ONE_PROCESS, sleep } from './cdp.mjs';
import { serve } from './serve.mjs';

const [edition = 'web', out] = process.argv.slice(2);
if (out) mkdirSync(out, { recursive: true });
const server = await serve();
const game = `${server.url}/${edition}/#test`;
let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'نجح ' : 'فشل '} ${name}${ok ? '' : `  ${extra}`}`);
};

/** نص ما في وسط الشاشة فعلاً، لا ما في الصفحة تحت غيره. */
const SEEN = `(() => {
  const box = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.panel, .box');
  return box ? [...box.querySelectorAll('h2, p, button')].filter((e) => e.offsetParent).map((e) => e.textContent.trim()).join(' | ') : '';
})()`;
const button = (label) => `(() => {
  const r = [...document.querySelectorAll('button')].find((e) => e.offsetParent && e.textContent.trim() === ${JSON.stringify(label)})?.getBoundingClientRect();
  return r && [r.x + r.width / 2, r.y + r.height / 2];
})()`;

async function open(extra = []) {
  const b = await launch(extra);
  const p = await b.newPage();
  await p.size(844, 390, 2, false);
  return { b, p };
}

/** يقرر مصير كل طلب: 'fail' يقطعه، و'break' يعيد ملفاً تالفاً، وغيرهما يمر. */
async function network(p, decide) {
  await p.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  p.onEvent('Fetch.requestPaused', ({ requestId, request }) => {
    const what = decide(request.url);
    if (what === 'fail') p.send('Fetch.failRequest', { requestId, errorReason: 'InternetDisconnected' });
    else if (what === 'break') p.send('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/javascript' }], body: Buffer.from('class { #(').toString('base64') });
    else p.send('Fetch.continueRequest', { requestId });
  });
}

/** يفتح اللعبة في إطار داخل صفحة تسجل رسائلها، وينتظر أولى الرسائل. */
async function inLesson(p, name) {
  await p.eval(`(() => {
    window.log = [];
    addEventListener('message', (e) => log.push(e.data));
    document.body.style.margin = 0;
    const f = document.body.appendChild(document.createElement('iframe'));
    f.style.cssText = 'border:0;width:100vw;height:100vh;display:block';
    f.src = ${JSON.stringify(game)};
  })()`);
  for (let i = 0; i < 100 && !(await p.eval('log.length')); i++) await sleep(100);
  await sleep(400);
  if (out) await p.shot(join(out, `${name}.jpg`));
  return { text: await p.inFrame([0], SEEN), m: await p.eval('log[0]') };
}

/** ينقطع ما يطابق pattern، فتظهر رسالة، ثم تعود الشبكة ويضغط الطالب «إعادة المحاولة». */
async function outage(name, pattern, words) {
  const { b, p } = await open();
  let down = true;
  await network(p, (url) => (down && pattern.test(url) ? 'fail' : ''));
  await p.goto(game);
  let text = '';
  for (let i = 0; i < 150 && !text.includes('إعادة المحاولة'); i++) {
    await sleep(100);
    text = await p.eval(SEEN).catch(() => '');
  }
  await sleep(700);
  if (out) await p.shot(join(out, `${name}.jpg`));
  const wanted = words.every((w) => text.includes(w));
  down = false;
  const at = await p.eval(button('إعادة المحاولة'));
  if (at) await p.click(...at);
  const back = await p.until('window.ready && game.mode === "start"', 30000).then(() => true, () => false);
  await b.close();
  return { wanted, text, back };
}

const cases = {
  async blip() {
    const { b, p } = await open();
    const seen = new Set();
    // كل ملف من ملفات المشهد والصوت والخط ينقطع أول مرة يُطلب
    await network(p, (url) => {
      if (!/\.(webp|glb|mp3|woff2)$/.test(url) || seen.has(url)) return '';
      seen.add(url);
      return 'fail';
    });
    await p.goto(game);
    const ok = await p.until('window.ready && game.mode === "start"', 30000).then(() => true, () => false);
    check(`شبكة انقطعت لحظة عن كل ملف (${seen.size}): تفتح اللعبة وحدها`, ok && seen.size > 6);
    await b.close();
  },
  async stall() {
    // شبكة لا ترجع خطأ ولا بيانات، ثم تعود بعد ثمان ثوان: تعيد اللعبة الطلبات وحدها
    const start = Date.now();
    const stuck = await serve(0, (path) => (Date.now() - start < 8000 && /\.(webp|glb|mp3|woff2)$/.test(path) ? (path.endsWith('.glb') ? 'half' : 'silent') : ''));
    const { b, p } = await open();
    await p.goto(`${stuck.url}/${edition}/#test`);
    const ok = await p.until('window.ready && game.mode === "start"', 40000).then(() => true, () => false);
    const took = (Date.now() - start) / 1000;
    check(`شبكة علقت بلا خطأ: تفتح اللعبة وحدها (بعد ${took.toFixed(0)} ث)`, ok && took > 8);
    await b.close();
    stuck.close();
  },
  async hung() {
    // برنامج اللعبة نفسه لا يصل ولا يُرفض: زر إعادة بعد 20 ثانية، والنسبة باقية لمن شبكته بطيئة فقط
    let held = true;
    const stuck = await serve(0, (path) => (held && /index-.*\.js$/.test(path) ? 'silent' : ''));
    const { b, p } = await open();
    await p.goto(`${stuck.url}/${edition}/#test`);
    await sleep(2000);
    const early = await p.eval(SEEN);
    let text = '';
    for (let i = 0; i < 220 && !text.includes('إعادة المحاولة'); i++) {
      await sleep(100);
      text = await p.eval(SEEN);
    }
    if (out) await p.shot(join(out, 'hung.jpg'));
    check('برنامج اللعبة علق في الطريق: زر إعادة بعد 20 ثانية، لا قبلها', !early.includes('إعادة') && text.includes('بطيئة') && text.includes('0%'), `${early} ثم ${text}`);
    held = false;
    const at = await p.eval(button('إعادة المحاولة'));
    if (at) await p.click(...at);
    check('والزر يفتح اللعبة بعد عودة الشبكة', await p.until('window.ready && game.mode === "start"', 30000).then(() => true, () => false));
    await b.close();
    stuck.close();
  },
  async stranger() {
    // أخطاء من غير اللعبة قبل أن تبدأ، كالتي تأتي من إضافات المتصفح
    const { b, p } = await open();
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: `queueMicrotask(() => { throw new Error('غريب'); }); new MutationObserver((_, o) => { if (!document.head) return; o.disconnect(); const s = document.createElement('script'); s.src = 'http://127.0.0.1:9/x.js'; document.head.append(s); const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'http://127.0.0.1:9/x.css'; document.head.append(c); }).observe(document, { childList: true, subtree: true });` });
    await p.goto(game);
    const ok = await p.until('window.ready && game.mode === "start"', 30000).then(() => true, () => false);
    check('خطأ غريب في الصفحة قبل البدء: لا يمنع اللعبة', ok && (await p.eval('Boolean(document.querySelector("script[src*=\\"127.0.0.1:9\\"]") && document.getElementById("stuck").hidden)')));
    await b.close();
  },
  async scene() {
    const r = await outage('scene', /backdrop/, ['تعذر تحميل اللعبة', 'تحقق من الاتصال']);
    check('انقطاع طويل: رسالة ظاهرة وزر إعادة', r.wanted, r.text);
    check('والزر يفتح اللعبة بعد عودة الشبكة', r.back);
  },
  async program() {
    const r = await outage('program', /index-.*\.js$/, ['تعذر تحميل اللعبة', 'تحقق من الاتصال']);
    check('البرنامج نفسه لم يصل: رسالة ظاهرة وزر إعادة', r.wanted, r.text);
    check('والزر يفتح اللعبة بعد عودة الشبكة', r.back);
  },
  async style() {
    const r = await outage('style', /index-.*\.css$/, ['تعذر تحميل اللعبة', 'تحقق من الاتصال']);
    check('ملف الشكل لم يصل: لا تفتح اللعبة بلا شكل', r.wanted, r.text);
    check('والزر يفتح اللعبة بعد عودة الشبكة', r.back);
  },
  async old() {
    const { b, p } = await open(ONE_PROCESS);
    await network(p, (url) => (/index-.*\.js$/.test(url) ? 'break' : ''));
    const { text, m } = await inLesson(p, 'old');
    check('متصفح لا يقرأ البرنامج: رسالة ظاهرة', text.includes('المتصفح قديم'), text);
    check('ويُبلَّغ الدرس بالسبب', m?.type === 'unplayable' && m.reason.includes('قديم'), JSON.stringify(m));
    await b.close();
  },
  async nogl() {
    const { b, p } = await open(ONE_PROCESS);
    await p.send('Page.addScriptToEvaluateOnNewDocument', { source: 'const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : get.call(this, t, ...a); };' });
    const { text, m } = await inLesson(p, 'nogl');
    check('جهاز بلا رسم: رسالة ظاهرة', text.includes('تعذر تشغيل الرسوم') && text.includes('حدّث المتصفح'), text);
    check('ويُبلَّغ الدرس بالسبب', m?.type === 'unplayable' && m.reason.includes('الرسوم') && Array.isArray(m.rejectedQuestions), JSON.stringify(m));
    const at = await p.inFrame([0], button('تابع الدرس'));
    if (at) await p.click(...at);
    await sleep(200);
    check('وزر متابعة الدرس يصل', (await p.eval('log.at(-1)?.type')) === 'continue');
    await b.close();
  },
};

// ملفات النسخة الواحدة داخلها، فلا تنقطع عنها شبكة بعد وصولها
const lanes = edition === 'web' ? [['stall'], ['hung'], ['blip', 'scene', 'nogl'], ['program', 'style', 'old', 'stranger']] : [['nogl', 'stranger']];
await Promise.all(lanes.map(async (lane) => {
  for (const k of lane) await cases[k]();
}));
server.close();
console.log(failed ? `فشل ${failed}` : 'نجحت كل فحوص الأعطال');
process.exit(failed ? 1 : 0);
