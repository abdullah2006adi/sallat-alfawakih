// رسم الكلمات العربية بالمتصفح نفسه، فيصل الحروف وتتجه من اليمين بلا مكتبة.
// الخامة لا تحمل لوناً: الأحمر جسم الحرف، والأخضر الحرف مع حدّه. اللون يأتي من الثمرة، فتكفي خامة واحدة للكلمة.
import * as THREE from 'three';

const W = 512;
const H = 256;
const FONT = '900 {}px Cairo, Amiri';
/** نسبتا عرض منطقة الكتابة إلى ارتفاعها: للثمار المستديرة، وللعريضة والبطاقات. */
export const ASPECT = [1.7, 2.05] as const;
export type LabelClass = 0 | 1;

const font = (size: number) => FONT.replace('{}', size.toFixed(2));

/** يقسم الإجابة الطويلة سطرين متقاربي الطول. */
function split(ctx: CanvasRenderingContext2D, text: string): string[] | null {
  const words = text.split(' ');
  if (words.length < 2) return null;
  let best: string[] | null = null;
  let width = Infinity;
  for (let i = 1; i < words.length; i++) {
    const pair = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
    const w = Math.max(...pair.map((x) => ctx.measureText(x).width));
    if (w < width) {
      width = w;
      best = pair;
    }
  }
  return best;
}

/** أكبر خط يتسع له المربع، بسطر أو سطرين. */
function fit(ctx: CanvasRenderingContext2D, text: string, w: number, h: number): { lines: string[]; size: number } {
  const at = (lines: string[], lineH: number) => {
    const wide = Math.max(...lines.map((x) => ctx.measureText(x).width)) / 100;
    return { lines, size: Math.min(w / (wide + 0.2), h / (lineH * lines.length)) };
  };
  ctx.font = font(100);
  const one = at([text], 1.36);
  const pair = split(ctx, text);
  if (!pair) return one;
  const two = at(pair, 1.08);
  return two.size > one.size * 1.12 ? two : one;
}

const sheets: CanvasRenderingContext2D[] = [];

/** يرسم الكلمة ويعيد قناتيها وحدهما، فرفعهما أسرع من رفع اللوحة كلها. */
function draw(text: string, cls: LabelClass): { rg: Uint8Array<ArrayBuffer>; w: number } {
  const w = Math.round(H * ASPECT[cls]);
  if (!sheets[cls]) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = H;
    sheets[cls] = c.getContext('2d', { alpha: false, willReadFrequently: true })!;
  }
  const ctx = sheets[cls];
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, H);
  const f = fit(ctx, text, w, H);
  ctx.font = font(f.size);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.direction = 'rtl';
  ctx.lineJoin = 'round';
  const step = f.size * 1.08;
  const each = (paint: (line: string, y: number) => void) =>
    // منتصف الحرف العربي أعلى قليلاً من منتصف السطر الطباعي
    f.lines.forEach((line, i) => paint(line, H / 2 + (i - (f.lines.length - 1) / 2) * step + f.size * 0.25));
  // حد واحد هنا، أما الهالة الخفيفة حوله فتُؤخذ في برنامج الثمرة من الخامة المصغرة: رسمها هنا كان أبطأ أربع مرات
  ctx.strokeStyle = '#0f0';
  ctx.lineWidth = f.size * 0.17;
  each((line, y) => ctx.strokeText(line, w / 2, y));
  ctx.fillStyle = '#ff0';
  each((line, y) => ctx.fillText(line, w / 2, y));
  const rgba = new Uint32Array(ctx.getImageData(0, 0, w, H).data.buffer);
  const rg = new Uint16Array(rgba.length);
  for (let i = 0; i < rgba.length; i++) rg[i] = rgba[i]; // النصف الأدنى من كل بكسل هو الأحمر والأخضر
  return { rg: new Uint8Array(rg.buffer), w };
}

/** لون الحد: من لون الثمرة نفسها بعد تعتيمه، لا أسود صريح. */
export function edgeColor(hex: string): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  return c.setHSL(hsl.h, Math.min(0.75, hsl.s), 0.1, THREE.SRGBColorSpace);
}

const KEEP = 44; // كلمات سؤالين بشكليها، وكل خامة نحو ثلث ميجابايت
const GAP = 5; // إطارات بين كلمة وأخرى عند التحضير

/** خامات الكلمات: تُحضَّر متفرقةً وقت قراءة السؤال، فلا يتعثر الرمي ولا تمتلئ الذاكرة. */
export class Labels {
  private readonly cache = new Map<string, THREE.DataTexture>();
  private queue: [string, LabelClass][] = [];
  private wait = 0;
  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  word(text: string, cls: LabelClass): THREE.Texture {
    const key = `${cls}|${text}`;
    const old = this.cache.get(key);
    if (old) {
      // آخر ما استُعمل ينتقل إلى آخر القائمة، فيُحذف الأقدم أولاً
      this.cache.delete(key);
      this.cache.set(key, old);
      return old;
    }
    if (this.cache.size >= KEEP) {
      const [oldest, t] = this.cache.entries().next().value!;
      t.dispose();
      this.cache.delete(oldest);
    }
    const { rg, w } = draw(text, cls);
    const t = new THREE.DataTexture(rg, w, H, THREE.RGFormat);
    t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    this.renderer.initTexture(t); // تُرفع إلى البطاقة الآن لا لحظة الرمي
    this.cache.set(key, t);
    return t;
  }

  /** يطلب تحضير كلمات السؤال الحالي ثم الذي يليه. */
  prepare(words: string[]) {
    this.queue = words.flatMap((w): [string, LabelClass][] => [[w, 0], [w, 1]]).filter(([w, c]) => !this.cache.has(`${c}|${w}`));
  }

  pump() {
    if (!this.queue.length || this.wait-- > 0) return;
    this.wait = GAP;
    this.word(...this.queue.shift()!);
  }
}

/** بطاقة كريمية بحد خشبي وخط ذهبي رفيع، للموز والعنب والأناناس. */
export function tagTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const plate = (inset: number, radius: number) => {
    const p = new Path2D();
    p.roundRect(inset, inset, W - 2 * inset, H - 2 * inset, radius);
    return p;
  };
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#fdf0d2');
  g.addColorStop(1, '#ecd5a4');
  ctx.fillStyle = g;
  ctx.fill(plate(5, 52));
  // ألياف خفيفة حتى لا تبدو لوحاً أملس
  ctx.save();
  ctx.clip(plate(5, 52));
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 170; i++) {
    const x = (i * 197.3) % W;
    const y = (i * 83.7) % H;
    const l = 14 + ((i * 37) % 46);
    ctx.strokeStyle = i % 3 ? 'rgba(140,96,40,0.07)' : 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + l, y + ((i * 11) % 7) - 3);
    ctx.stroke();
  }
  ctx.restore();
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#74481c';
  ctx.stroke(plate(9, 48));
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#c2934a';
  ctx.stroke(plate(22, 37));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** تحميل الخطين قبل رسم أي كلمة، وإلا رُسمت بخط آخر. */
export async function loadFonts(cairo: ArrayBuffer, amiri: ArrayBuffer) {
  const faces = [new FontFace('Cairo', cairo, { weight: '400 1000' }), new FontFace('Amiri', amiri, { weight: '400 1000' })];
  for (const f of faces) document.fonts.add(await f.load());
  await Promise.all([document.fonts.load('900 40px Cairo', 'الصلاة'), document.fonts.load('700 40px Amiri', '﴿﴾')]);
}
