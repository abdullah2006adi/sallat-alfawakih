// يشغّل نسخة النشر في Firefox بلا نافذة وبلا صوت، بملف تعريف مؤقت خاص به، ويلعب جولة كاملة ويلتقط صوراً.
// محركه غير محرك Chrome، فما ينجح فيهما معاً لا يعتمد على خصائص متصفح واحد.
// وفيه يُجرَّب إمساك الفأرة نفسه لا بديله: بلا نافذة لا يصل أثره إلى فأرة الجهاز.
// node tools/firefox-check.mjs [web|single] [مجلد اللقطات]
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [edition = 'web', out = join(tmpdir(), 'fb-firefox-shots')] = process.argv.slice(2);
const FIREFOX = ['C:/Program Files/Mozilla Firefox/firefox.exe', 'C:/Program Files (x86)/Mozilla Firefox/firefox.exe'].find(existsSync);
if (!FIREFOX) {
  console.log('Firefox غير مثبت، فلم يُجرَ الفحص');
  process.exit(0);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(out, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'fb-firefox-'));
const prefs = {
  'app.update.disabledForTesting': true,
  'app.update.enabled': false,
  'app.update.auto': false,
  'app.update.background.enabled': false,
  'browser.shell.checkDefaultBrowser': false,
  'browser.aboutwelcome.enabled': false,
  'datareporting.policy.dataSubmissionEnabled': false,
  'toolkit.telemetry.reportingpolicy.firstRun': false,
  'media.volume_scale': '0.0', // بلا صوت على جهاز المستخدم
  'media.autoplay.default': 0,
};
writeFileSync(join(profile, 'user.js'), Object.entries(prefs).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));

const port = await new Promise((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const p = s.address().port;
    s.close(() => done(p));
  });
});
const proc = spawn(FIREFOX, ['--headless', '--no-remote', '--profile', profile, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore' });
let ws;
for (let i = 0; i < 100 && !ws; i++) {
  await sleep(200);
  ws = await new Promise((done) => {
    const w = new WebSocket(`ws://127.0.0.1:${port}/session`);
    w.onopen = () => done(w);
    w.onerror = () => done(null);
  });
}
if (!ws) throw new Error('لم يفتح Firefox منفذ التحكم');

let id = 0;
const wait = new Map();
const logs = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) {
    const [ok, bad] = wait.get(m.id);
    wait.delete(m.id);
    m.type === 'error' ? bad(new Error(`${m.error}: ${m.message}`)) : ok(m.result);
  } else if (m.method === 'log.entryAdded') logs.push(`[${m.params.level}] ${m.params.text}`);
};
const send = (method, params = {}) => new Promise((r, j) => (wait.set(++id, [r, j]), ws.send(JSON.stringify({ id, method, params }))));

const server = await serve();
let failed = 0;
const check = (name, ok) => {
  if (!ok) failed++;
  console.log(`${ok ? 'نجح ' : 'فشل '} ${name}`);
};
try {
  const { capabilities } = await send('session.new', { capabilities: {} });
  await send('session.subscribe', { events: ['log.entryAdded'] });
  // النافذة الأولى لا تأخذ التركيز بلا شاشة، ولا تُمسك الفأرة بلا تركيز. والتي تُفتح بعدها تأخذه
  const first = (await send('browsingContext.getTree')).contexts[0].context;
  const { context } = await send('browsingContext.create', { type: 'window' });
  await send('browsingContext.close', { context: first });
  await send('browsingContext.setViewport', { context, viewport: { width: 1280, height: 720 }, devicePixelRatio: 1 });
  const run = async (expression) => {
    const r = await send('script.evaluate', { expression, target: { context }, awaitPromise: true, userActivation: true });
    if (r.type === 'exception') throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expression, ms = 60000) => {
    for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) if (await run(`Boolean(${expression})`).catch(() => false)) return true;
    throw new Error(`انتهى الانتظار: ${expression}`);
  };
  const shot = async (name) => {
    const { data } = await send('browsingContext.captureScreenshot', { context, origin: 'viewport', format: { type: 'image/jpeg', quality: 0.9 } });
    writeFileSync(join(out, `firefox-${name}.jpg`), Buffer.from(data, 'base64'));
  };
  const moment = async (name, cond) => {
    await run(`bot.when((s, g) => ${cond})`);
    await sleep(120);
    await shot(name);
    await run('bot.go()');
  };

  console.log(`${capabilities.browserName} ${capabilities.browserVersion}، نسخة ${edition}`);
  const t = Date.now();
  await send('browsingContext.navigate', { context, url: `${server.url}/${edition}/#test`, wait: 'complete' });
  await until('window.ready');
  check(`تفتح وتجهز في ${((Date.now() - t) / 1000).toFixed(1)} ث`, true);
  await sleep(900);
  await shot('start');
  check('الخط العربي للعبة محمَّل', await run('document.fonts.check("700 20px Cairo", "سلة")'));

  const act = (type, id, actions, o = {}) => send('input.performActions', { context, actions: [{ type, id, actions, ...o }] });
  let at = [0, 0];
  const point = (...actions) => act('pointer', 'mouse', actions, { parameters: { pointerType: 'mouse' } });
  const press = async (label) => {
    at = JSON.parse(await run(`(() => { const r = [...document.querySelectorAll('button')].find((x) => x.offsetParent && x.textContent.includes(${JSON.stringify(label)})).getBoundingClientRect(); return JSON.stringify([Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]); })()`));
    await point({ type: 'pointerMove', x: at[0], y: at[1], duration: 60 }, { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 });
  };
  await run('game.settings.seen = true');
  await press('ابدأ');
  await until('document.pointerLockElement?.id === "stage"', 5000);
  check('ضغطة البداية تمسك الفأرة', true);
  const x = await run('game.sim.basket.sx.x');
  await point({ type: 'pointerMove', x: at[0] - 260, y: at[1], duration: 200 });
  await sleep(250);
  check('والسلة تتحرك بمقدار حركتها', (await run('game.sim.basket.sx.x')) < x - 0.2);
  await act('key', 'keys', [{ type: 'keyDown', value: '\uE00C' }, { type: 'keyUp', value: '\uE00C' }]);
  await sleep(250);
  check('ومفتاح Esc يفلتها ويوقف اللعبة', await run('!document.pointerLockElement && game.paused && !game.resumeAt'));
  await press('متابعة');
  await until('document.pointerLockElement && !game.paused', 8000);
  await run('game.pause()');
  await sleep(250);
  check('والمتابعة تمسكها، والإيقاف يفلتها', await run('!document.pointerLockElement'));

  await run(readFileSync(join(root, 'tools', 'player.js'), 'utf8'));
  await run('game.play("medium", 34); bot.play("right")');
  await moment('flight', 's.flights.some((f) => f.state === "flying" && (s.time - f.t0) / f.arc.T > 0.6)');
  await moment('good', 's.points > 0 && s.flights.some((f) => f.state === "caught" && f.correct && s.time - f.doneAt > 0.13)');
  check('الالتقاط الصحيح يزيد النقاط', (await run('game.sim.points')) > 0);
  // سرعة الرسم أثناء اللعب
  const fps = await run('new Promise((done) => { let n = 0; const t0 = performance.now(); const f = () => { n++; const t = performance.now() - t0; t > 4000 ? done(Math.round((n / t) * 1000)) : requestAnimationFrame(f); }; f(); })');
  check(`معدل الرسم أثناء اللعب ${fps} إطاراً في الثانية`, fps > 30);
  await until('game.mode === "result" && !document.querySelector(".result").hidden', 120000);
  await sleep(500);
  await shot('result');
  check(`جولة كاملة إلى النتيجة: ${await run('game.sim.points')} نقطة`, true);
  const bad = logs.filter((l) => /^\[error\]/.test(l) && !/favicon/.test(l));
  check('بلا أخطاء في المتصفح', bad.length === 0);
  if (bad.length) console.log(bad.slice(0, 8).join('\n'));
} catch (e) {
  check(e.message, false);
  console.log(logs.slice(-10).join('\n'));
} finally {
  await Promise.race([send('browser.close').catch(() => {}), sleep(3000)]);
  server.close();
  await sleep(1500);
  proc.kill();
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {}
}
console.log(failed ? `فشل ${failed}` : `نجحت كل الفحوص. اللقطات في ${out}`);
process.exit(failed ? 1 : 0);
