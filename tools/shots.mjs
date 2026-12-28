// لقطات من اللعب الفعلي بلاعب آلي، على مقاسات الأجهزة.
// npm run shots                         كل الأجهزة، والناتج في Docs/shots
// node tools/shots.mjs <outdir> [desktop,phone,ipad] [start,throw,flight,good,wrong,review,result,pause,settings,credits,guide]
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bot = readFileSync(join(root, 'tools', 'player.js'), 'utf8');
const URL_ = process.env.GAME_URL ?? 'http://127.0.0.1:5199/#test';
export const DEVICES = {
  desktop: [1280, 720, 1.5, false],
  wide: [1920, 1080, 1, false],
  phone: [844, 390, 2, true],
  small: [667, 375, 2, true],
  android: [800, 360, 2, true],
  ipad: [1180, 820, 1.5, true],
};
const out = process.argv[2] ?? join(root, 'Docs', 'shots');
const devices = (process.argv[3] ?? 'desktop,phone,ipad').split(',');
const wanted = (process.argv[4] ?? 'start,throw,flight,good,wrong,review,result').split(',');
mkdirSync(out, { recursive: true });

async function device(name) {
  const [w, h, dpr, mobile] = DEVICES[name];
  const b = await launch();
  const p = await b.newPage();
  await p.size(w, h, dpr, mobile);
  await p.goto(URL_);
  await p.until('window.ready', 40000);
  await p.eval(bot);
  const shot = (what) => p.shot(join(out, `${name}-${what}.jpg`), { quality: 88 });
  const has = (x) => wanted.includes(x);
  const wait = (cond, ms = 25000) => Promise.race([p.eval(`bot.when((s, g) => ${cond})`), sleep(ms).then(() => Promise.reject(new Error(`لم تأت اللحظة: ${cond}`)))]);
  const take = async (what, cond) => {
    if (!has(what)) return;
    await wait(cond);
    await sleep(40);
    await shot(what);
    await p.eval('bot.go()');
  };
  try {
    await sleep(900);
    if (has('start')) await shot('start');
    for (const [what, open] of [['settings', 'showSettings'], ['credits', 'showCredits']]) {
      if (!has(what)) continue;
      await p.eval(`game.screens.${open}()`);
      await sleep(450);
      await shot(what);
      await p.eval('game.screens.back()');
    }
    if (has('guide')) {
      await p.eval('game.settings.seen = false; game.begin("medium")');
      await sleep(700);
      await shot('guide');
    }
    await p.eval(`game.play(${JSON.stringify(process.env.LEVEL ?? 'medium')}, ${Number(process.env.SEED ?? 11)}); bot.play('right')`);
    await take('count', 's.time > 1.35');
    await take('grab', 's.phase === "play" && s.plans.some((p) => p.state === "grabbed" && p.releaseAt - s.time < 1.1)');
    await take('windup', 's.plans.some((p) => p.state === "revealed" && p.releaseAt - s.time < 0.24)');
    await take('throw', 's.flights.some((f) => f.state === "flying" && s.time - f.t0 < 0.09)');
    await take('flight', 's.flights.some((f) => f.state === "flying" && (s.time - f.t0) / f.arc.T > 0.5 && (s.time - f.t0) / f.arc.T < 0.62)');
    await take('near', 's.flights.some((f) => f.state === "flying" && (s.time - f.t0) / f.arc.T > 0.84)');
    await take('good', 's.points > 0 && s.flights.some((f) => f.state === "caught" && f.correct && s.time - f.doneAt > 0.13)');
    if (has('wrong')) await p.eval('bot.play("wrong")');
    await take('wrong', 's.flights.some((f) => f.state === "caught" && !f.correct && s.time - f.doneAt > 0.15)');
    await p.eval('bot.play("all")');
    await take('review', 's.phase === "review" && s.flights.length === 0');
    if (has('pause')) {
      await wait('s.phase === "play" && s.flights.length > 0');
      await p.eval('bot.go(); game.pause()');
      await sleep(400);
      await shot('pause');
      await p.eval('game.screens.hidePause(); bot.go()');
    }
    await p.eval('bot.play("right")');
    if (has('mid')) await take('mid', 's.points >= 6 && s.flights.some((f) => f.state === "flying" && (s.time - f.t0) / f.arc.T > 0.5)');
    if (has('result')) {
      await p.eval(`bot.finish(${Number(process.env.SKILL ?? 1)})`);
      await p.until('game.mode === "result" && !document.querySelector(".result").hidden', 90000);
      await sleep(500);
      await shot('result');
    }
    console.log(name, 'تم', await p.eval('JSON.stringify({ points: game.sim?.points, q: game.stage.quality })'));
  } catch (e) {
    console.log(name, 'تعذر:', e.message);
    await shot('error');
  }
  const bad = p.logs.filter((x) => /exception|error/i.test(x) && !/favicon/.test(x));
  if (bad.length) console.log(name, bad.slice(0, 6).join('\n'));
  await b.close();
}

await Promise.all(devices.map(device));
process.exit(0);
