// يختبر الربط داخل محاكاة المنصة: درس معزول داخل صفحة المنصة، ونسخة النشر داخله. يلزمه npm run build قبله.
// node tools/bridge-check.mjs [web|single] [ملف لقطة]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, ONE_PROCESS, sleep } from './cdp.mjs';
import { serve } from './serve.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bot = readFileSync(join(root, 'tools', 'player.js'), 'utf8');
const server = await serve();
const game = `${server.url}/${process.argv[2] ?? 'web'}/#test`;
const b = await launch(ONE_PROCESS);
let failed = 0;
const check = (name, ok, extra = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'نجح ' : 'فشل '} ${name}${ok ? '' : `  ${extra}`}`);
};

/** يفتح المحاكاة بأسئلة معينة، وينتظر حالة اللعبة المطلوبة. */
async function open(lesson, mode, o) {
  const p = await b.newPage(o);
  await p.size(1180, 760, 1, false);
  await p.goto(`${server.url}/dev/platform.html#game=${encodeURIComponent(game)}${lesson ? `&lesson=${encodeURIComponent(JSON.stringify(lesson))}` : ''}`);
  const g = (x) => p.inFrame([0, 0], x);
  for (let i = 0; i < 400; i++) {
    if (await g(`Boolean(window.ready) && game.mode === ${JSON.stringify(mode)}`).catch(() => false)) break;
    await sleep(80);
  }
  return { p, g, lesson: (x) => p.inFrame([0], x) };
}

{
  // إمساك المتصفح نفسه لا بديله: إطار الدرس في المنصة لا يأذن به، فيرفضه المتصفح قبل أن يبلغ الفأرة
  const { p, g, lesson } = await open(null, 'start', { realLock: true });
  check('الدرس معزول بلا نطاق ولا تخزين', (await lesson('origin')) === 'null' && (await g('origin')) === 'null');
  check('أُعلنت الجاهزية أولاً', (await lesson('log[0]?.type')) === 'ready');
  check('وصل المستوى من الدرس فاختفى اختياره', await g('game.lesson.level === "easy" && !document.querySelector(".levels")'));
  check('السؤال الذي فيه ذكرٌ أُعيد إلى الدرس ولم يُرمَ', await lesson('JSON.stringify(log[1])').then((s) => s === JSON.stringify({ type: 'rejected', rejectedQuestions: [{ index: 1, text: 'أيُّ العبارات الآتية ذكرٌ؟', reason: 'sacred' }] })), await lesson('JSON.stringify(log)'));
  await g(bot);
  await g('game.settings.seen = true; [...document.querySelectorAll(".btn.main")].find((x) => x.offsetParent).click()');
  await sleep(300);
  check('زر البدء يبدأ الجولة', (await g('game.mode')) === 'round');
  const blocked = p.logs.filter((x) => /Blocked pointer lock/.test(x));
  check('إطار بلا إذن: يُرفض إمساك الفأرة مرة واحدة، ويبقى السهم مخفياً', blocked.length === 1 && !(await g('game.input.grips')) && (await g('getComputedStyle(document.querySelector("#stage")).cursor')) === 'none', blocked.join('\n'));
  await g('bot.play("right")');
  await g('bot.when((s) => s.points > 0, false)');
  if (process.argv[3]) await p.shot(process.argv[3]);
  await g('bot.finish(1)');
  for (let i = 0; i < 60 && !(await lesson('log.some((m) => m.type === "result")')); i++) await sleep(100);
  const r = await lesson('log.find((m) => m.type === "result")');
  check('النتيجة بالصيغة المتفق عليها', r && ['type', 'score', 'outOf', 'collected', 'total', 'level', 'secondsUsed', 'completed', 'rejectedQuestions'].every((k) => k in r), JSON.stringify(r));
  check('النتيجة صحيحة', r?.score === 5 && r.outOf === 5 && r.collected === 5 && r.total === 5 && r.completed === true && r.level === 'easy' && r.rejectedQuestions.length === 1, JSON.stringify(r));
  check('أرسل الدرس الدرجة إلى المنصة', (await p.eval('JSON.stringify(log.at(-1))')) === JSON.stringify({ iste: 'submit', data: { auto: 5, scores: { basket: 5 } } }));
  await sleep(1200);
  await g('[...document.querySelectorAll(".result .btn")].find((x) => x.textContent.includes("تابع الدرس")).click()');
  await sleep(200);
  check('زر متابعة الدرس يصل', (await lesson('log.at(-1).type')) === 'continue');
  check('بلا أخطاء أخرى في المتصفح', !p.logs.some((x) => /exception|\[error\]/.test(x) && !/Blocked pointer lock/.test(x)), p.logs.join('\n'));
  await p.close();
}
{
  const { p, g, lesson } = await open({ type: 'start', questions: [{ text: 'أيٌّ مما يأتي ذكر؟', correct: ['سبحان الله'], wrong: ['صباح الخير'] }] }, 'error');
  check('درس كله نصوص شرعية: رسالة واضحة', (await g('document.querySelector(".error").textContent')).includes('نصوص شرعية'));
  check('وأُبلغ الدرس بالسبب', (await lesson('log[1]?.type')) === 'unplayable');
  await p.close();
}
{
  const { p, g } = await open({ type: 'start', questions: 'خطأ' }, 'error');
  check('بيانات تالفة: رسالة واضحة بلا توقف', (await g('document.querySelector(".error h2").textContent')) === 'لا يمكن بدء اللعبة');
  // وصول أسئلة سليمة بعدها يصلح الحال
  await p.inFrame([0], 'document.getElementById("basket").contentWindow.postMessage({ type: "start", level: "hard", questions: [{ text: "أيٌّ مما يأتي ركن؟", correct: ["الصلاة"], wrong: ["السفر"] }] }, "*")');
  await sleep(400);
  check('أسئلة سليمة بعدها تفتح البداية', (await g('game.mode')) === 'start' && (await g('game.lesson.level')) === 'hard');
  // رسالة من نافذة ليست الأم تُهمل
  await g('postMessage({ type: "start", level: "easy", questions: [{ text: "دخيل", correct: ["س"], wrong: ["ص"] }] }, "*")');
  await sleep(300);
  check('رسالة من غير الدرس تُهمل', (await g('game.lesson.level')) === 'hard');
  await p.close();
}
{
  // قد يخفي الدرس الإطار إلى أن تصله الجاهزية
  const p = await b.newPage();
  await p.size(1180, 760, 1, false);
  await p.eval(`(() => {
    window.log = [];
    addEventListener('message', (e) => log.push(e.data.type));
    const f = document.body.appendChild(document.createElement('iframe'));
    f.style.cssText = 'display:none;border:0;width:100%;height:700px';
    f.src = ${JSON.stringify(game)};
  })()`);
  for (let i = 0; i < 400 && !(await p.eval('log.includes("ready")')); i++) await sleep(80);
  check('إطار مخفي يكمل تحميله ويعلن الجاهزية', await p.eval('log.includes("ready")'));
  await p.eval('document.querySelector("iframe").style.display = "block"');
  for (let i = 0; i < 80 && !(await p.inFrame([0], 'Boolean(window.ready)')); i++) await sleep(100); // لم تصله أسئلة، فينتظرها مهلتها
  await sleep(300);
  check('وحين يظهر يملأ المشهد مساحته', await p.inFrame([0], 'innerWidth > 1000 && Math.abs(game.stage.camera.aspect - innerWidth / innerHeight) < 0.01'));
  check('بلا أخطاء وهو مخفي', !p.logs.some((x) => /exception|\[error\]/.test(x)), p.logs.slice(-6).join('\n'));
  await p.close();
}
await b.close();
server.close();
console.log(failed ? `فشل ${failed}` : 'نجحت كل فحوص الربط');
process.exit(failed ? 1 : 0);
