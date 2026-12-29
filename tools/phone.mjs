// تجربة اللعبة على جوال حقيقي بلا نشر على الإنترنت: الجوال والحاسوب على شبكة الواي فاي نفسها.
// node tools/phone.mjs     ثم افتح العنوان المطبوع من الجوال. والإيقاف بـ Ctrl+C
// لا يصل إلى الشبكة إلا ملفات release/web. ويرسل الجوال زمن التحميل وسرعة الرسم والأخطاء، فتُكتب هنا وفي work/phone.txt.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { networkInterfaces } from 'node:os';
import { dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TYPES } from './serve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const web = join(here, '..', 'release', 'web');
const work = join(here, '..', 'work');
const PORT = 5210;

if (!existsSync(join(web, 'index.html'))) {
  console.log('لا توجد نسخة مبنية. شغّل npm run build أولاً.');
  process.exit(1);
}
// تُقرأ الملفات كلها هنا، ثم لا يُفتح من القرص شيء بطلب من الشبكة
const files = new Map();
for (const e of readdirSync(web, { recursive: true, withFileTypes: true })) {
  const file = join(e.parentPath, e.name);
  if (e.isFile()) files.set(`/${relative(web, file).split(sep).join('/')}`, readFileSync(file));
}
const probe = readFileSync(join(here, 'phone-probe.js'), 'utf8');
files.set('/', Buffer.from(files.get('/index.html').toString('utf8').replace('<script>', () => `<script>\n${probe}</script>\n    <script>`)));

const clean = (x) => String(x).replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ').slice(0, 500);
const num = (x, digits = 0) => Number(x).toFixed(digits);
const WORDS = { __proto__: null, 0: 'خفيفة', 1: 'متوسطة', 2: 'عالية', running: 'يعمل', suspended: 'موقوف', interrupted: 'مقطوع', none: 'لا يوجد', easy: 'سهل', medium: 'متوسط', hard: 'صعب' };
const word = (x) => WORDS[x] ?? clean(x);
/** حدا القسم 18 من المواصفات: 60 على الجوال الحديث، و30 ثابتة على القديم. */
const verdict = (fps) => (fps >= 55 ? 'سلس' : fps >= 30 ? 'مقبول على جوال قديم' : 'دون المطلوب');
const REPORTS = {
  __proto__: null,
  ready: (o) => `اكتمل التحميل في ${num(o.ms / 1000, 1)} ث. الشاشة ${num(o.screen[0])}×${num(o.screen[1])} بكثافة ${num(o.screen[2], 2)}، وبطاقة الرسم: ${clean(o.gpu)}\n     ${clean(o.agent)}`,
  play: (o) => `${verdict(o.fps)}: ${num(o.fps, 1)} إطاراً في الثانية خلال ${num(o.seconds)} ث لعب. أبطأ 1%: ${num(o.worst, 1)} جزءاً من الألف. تأخر ${num(o.slow)} من ${num(o.frames)}. الجودة ${word(o.quality)}، والرسم ${num(o.size[0])}×${num(o.size[1])}، والصوت ${word(o.sound)}، والمستوى ${word(o.level)}`,
  error: (o) => `خطأ: ${clean(o.text)}`,
};

mkdirSync(work, { recursive: true });
const note = (text) => appendFileSync(join(work, 'phone.txt'), `${text}\n`);
function say(text) {
  console.log(text);
  note(text);
}

/** آخر رقم في عنوان الجوال يميزه إن جُرّب جهازان معاً. */
const from = (req) => `${new Date().toLocaleTimeString('en-GB')} [${req.socket.remoteAddress?.split('.').pop()}]`;

function report(req, res) {
  let text = '';
  req.setEncoding('utf8');
  req.on('data', (d) => (text += d).length > 20000 && req.destroy());
  req.on('end', () => {
    res.writeHead(204).end();
    try {
      const o = JSON.parse(text);
      say(`${from(req)} ${REPORTS[o.kind](o)}`);
    } catch {
      // ليس من اللعبة
    }
  });
}

// بعض الشبكات تعزل الأجهزة بعضها عن بعض، فلا يصل الجوال أبداً
const alone = setTimeout(() => console.log('لم يصل الجوال بعد. إن لم تفتح الصفحة عنده فشغّل فيه نقطة الاتصال، وصِل بها الحاسوب، ثم أعد تشغيل الأداة.'), 90000);

function answer(req, res) {
  const path = req.url.split('?')[0];
  if (req.method === 'POST' && path === '/report') return report(req, res);
  const body = req.method === 'GET' && files.get(path);
  if (!body) return res.writeHead(404).end();
  if (path === '/') {
    clearTimeout(alone);
    say(`${from(req)} فُتحت الصفحة`);
  }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? TYPES['.html'], 'content-length': body.length, 'cache-control': 'no-store' }).end(body);
}

/** الرمز المربع من مكتبة مرفقة مع npm، فلا يُثبَّت شيء. وإن لم توجد كفى العنوان. */
function square(url) {
  try {
    const npm = createRequire(join(dirname(process.execPath), 'node_modules', 'npm', 'package.json'));
    npm('qrcode-terminal').generate(url, { small: true }, (code) => console.log(code.replace(/^.+$/gm, (line) => `    \x1b[97;40m${line}\x1b[0m`)));
  } catch {
    // العنوان مطبوع فوق
  }
}

const home = Object.values(networkInterfaces())
  .flat()
  .filter((a) => a.family === 'IPv4' && !a.internal && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(a.address))
  .map((a) => a.address);
const hosts = process.argv[2] ? [process.argv[2]] : home;
if (!hosts.length) {
  console.log('هذا الجهاز ليس على شبكة محلية. صِله بالواي فاي ثم أعد تشغيل الأداة.');
  process.exit(1);
}
note(`\n=== ${new Date().toLocaleString('en-GB')}`);
for (const host of hosts) {
  const url = `http://${host}:${PORT}/`;
  createServer(answer)
    .on('error', (e) => {
      console.log(e.code === 'EADDRINUSE' ? 'الأداة تعمل في نافذة أخرى. أوقفها أولاً.' : `تعذر فتح ${url}: ${e.message}`);
      process.exit(1);
    })
    .listen(PORT, host, () => {
      console.log(`افتح هذا العنوان من الجوال، وهو على شبكة الحاسوب نفسها:\n\n    ${url}\n`);
      square(url);
      console.log('العب جولة كاملة، والنتائج تظهر هنا. وللإيقاف اضغط Ctrl+C.');
    });
}
