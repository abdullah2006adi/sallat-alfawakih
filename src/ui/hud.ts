// واجهة اللعب: خانة السؤال بلسانيها، والمحاولات والتقدم، والعد التنازلي، وما يظهر لحظة الالتقاط.
import { ROUND } from '../config';
import { clamp } from '../core/math';
import { el, icon, ICON } from './dom';
import { hudLayout, NO_INSETS, type HudLayout, type Insets } from './layout';
import { clock, fitQuestion, fontOf } from './text';

const NS = 'http://www.w3.org/2000/svg';
const line = (cls: string) => {
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('class', cls);
  return p;
};
const n = (x: number) => x.toFixed(2);

/** الشريط بطرفيه المدببين كما في الصورة المرجعية. in يقرّب الحد إلى الداخل للخط الرفيع الثاني. */
function barPath(x: number, y: number, w: number, h: number, one: number, inset = 0): string {
  const u = one;
  const mid = y + h / 2;
  const t = y + inset;
  const b = y + h - inset;
  const tip = inset * 1.45;
  const side = (s: 1 | -1) => {
    const ex = s === 1 ? x : x + w;
    const at = (dx: number) => n(ex + s * dx);
    return { c: at(0.4 * u + inset * 0.35), a: at(0.375 * u + inset * 0.35), q: at(0.345 * u + inset * 0.4), k: at(0.245 * u + inset * 0.7), m: at(0.1 * u + inset), p: at(tip) };
  };
  const l = side(1);
  const r = side(-1);
  const d1 = 0.055 * u;
  const d2 = 0.13 * u;
  const d3 = 0.36 * (h / 2 / 0.5);
  return [
    `M${l.c} ${n(t)}L${r.c} ${n(t)}L${r.a} ${n(t + d1)}Q${r.q} ${n(t + d2)} ${r.k} ${n(t + d2)}Q${r.m} ${n(y + d3 * 0.98)} ${r.p} ${n(mid)}`,
    `Q${r.m} ${n(y + h - d3 * 0.98)} ${r.k} ${n(b - d2)}Q${r.q} ${n(b - d2)} ${r.a} ${n(b - d1)}L${r.c} ${n(b)}L${l.c} ${n(b)}`,
    `L${l.a} ${n(b - d1)}Q${l.q} ${n(b - d2)} ${l.k} ${n(b - d2)}Q${l.m} ${n(y + h - d3 * 0.98)} ${l.p} ${n(mid)}`,
    `Q${l.m} ${n(y + d3 * 0.98)} ${l.k} ${n(t + d2)}Q${l.q} ${n(t + d2)} ${l.a} ${n(t + d1)}Z`,
  ].join('');
}

/** لسان تحت الشريط: ضلعه الخارجي قائم، والداخلي منحنٍ متسع إلى أعلى. s = 1 لسان اليسار. */
function tabPath(x: number, y: number, w: number, h: number, s: 1 | -1): string {
  const o = s === 1 ? x : x + w;
  const at = (dx: number) => n(o + s * dx);
  const r = h * 0.32;
  const f = h * 0.8; // اتساع المنحنى
  return `M${at(0)} ${n(y)}V${n(y + h - r)}Q${at(0)} ${n(y + h)} ${at(r)} ${n(y + h)}H${at(w - f - r * 0.6)}C${at(w - f * 0.62)} ${n(y + h)} ${at(w - f * 0.66)} ${n(y + h * 0.62)} ${at(w - f * 0.5)} ${n(y + h * 0.42)}Q${at(w - f * 0.26)} ${n(y)} ${at(w)} ${n(y)}`;
}

const star = (cx: number, cy: number, r: number, k = 0.28) =>
  `M${n(cx)} ${n(cy - r)}Q${n(cx + r * k * 0.5)} ${n(cy - r * k * 0.5)} ${n(cx + r)} ${n(cy)}Q${n(cx + r * k * 0.5)} ${n(cy + r * k * 0.5)} ${n(cx)} ${n(cy + r)}Q${n(cx - r * k * 0.5)} ${n(cy + r * k * 0.5)} ${n(cx - r)} ${n(cy)}Q${n(cx - r * k * 0.5)} ${n(cy - r * k * 0.5)} ${n(cx)} ${n(cy - r)}Z`;

export class Hud {
  readonly root = el('div', { cls: 'hud', hidden: true });
  layout: HudLayout = hudLayout(16, 9);
  private readonly head = el('div', { cls: 'head' });
  private readonly glass = el('canvas', { cls: 'glass' });
  private readonly frame = document.createElementNS(NS, 'svg');
  private readonly clip = line('');
  private readonly shape = { bar: line('gold lit'), inner: line('gold thin'), tabL: line('gold'), tabR: line('gold'), orn: line('orn'), shine: line('shine') };
  private readonly glints = [0, 1].map(() => document.createElementNS(NS, 'ellipse'));
  private readonly text = el('p', { cls: 'q', dir: 'rtl', role: 'status' });
  private readonly pointsNum = el('b', { cls: 'num' }, '0');
  private readonly points = el('div', { cls: 'tab points' }, el('span', { cls: 'word' }, 'النقاط'), this.pointsNum);
  private readonly timeText = el('b', { cls: 'num', dir: 'ltr' }, '00:00');
  private readonly time = el('div', { cls: 'tab time' }, this.timeText, icon('watch'));
  private readonly tries = el('div', { cls: 'tries' });
  private readonly progress = el('div', { cls: 'progress' });
  readonly pause = el('button', { cls: 'round-btn', type: 'button', 'aria-label': 'إيقاف مؤقت', html: ICON.pause });
  private readonly vignette = el('div', { cls: 'vignette' });
  private readonly big = el('div', { cls: 'big' });
  private readonly card = el('div', { cls: 'review', hidden: true });
  private readonly pops: HTMLElement[] = [];
  private popAt = 0;
  private w = 1;
  private h = 1;
  private shownTime = '';
  private size = 20;
  private image: CanvasImageSource | null = null;
  calm = false;

  constructor() {
    this.pause.append(el('kbd', { cls: 'key', dir: 'ltr' }, 'Esc'));
    this.frame.setAttribute('class', 'frame');
    const defs = document.createElementNS(NS, 'defs');
    defs.innerHTML = '<linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d8c193"/><stop offset=".5" stop-color="#a88d5c"/><stop offset="1" stop-color="#c7ad7b"/></linearGradient><linearGradient id="lit"><stop offset="0" stop-color="#b1965f"/><stop offset=".34" stop-color="#b79c68"/><stop offset=".5" stop-color="#fff0c6"/><stop offset=".66" stop-color="#b79c68"/><stop offset="1" stop-color="#b1965f"/></linearGradient><radialGradient id="glint"><stop offset="0" stop-color="#ffe6a8" stop-opacity=".62"/><stop offset=".45" stop-color="#ffd98c" stop-opacity=".2"/><stop offset="1" stop-color="#ffd98c" stop-opacity="0"/></radialGradient><clipPath id="hudclip"></clipPath>';
    defs.querySelector('clipPath')!.append(this.clip);
    this.frame.append(defs, this.shape.tabL, this.shape.tabR, this.shape.bar, this.shape.inner, this.shape.orn, ...this.glints, this.shape.shine);
    for (const g of this.glints) g.setAttribute('fill', 'url(#glint)');
    this.head.append(this.glass, this.frame, this.text, this.tries, this.progress, this.points, this.time);
    for (let i = 0; i < 6; i++) this.pops.push(el('div', { cls: 'pop' }));
    this.root.append(this.vignette, this.head, this.pause, this.card, this.big, ...this.pops);
  }

  /** صورة الخلفية نفسها، يُؤخذ منها لون الزجاج الضبابي خلف الشريط بلا كلفة في كل إطار. */
  setImage(img: CanvasImageSource) {
    this.image = img;
  }

  /** عدد الأسطر الذي يكفي أطول أسئلة الجولة، فلا يتغير ارتفاع الشريط بين سؤال وآخر. */
  linesFor(texts: string[], w: number, h: number, safe: Insets): number {
    return Math.max(1, ...texts.map((t) => this.fit(t, w, h, safe).lines));
  }

  private fit(text: string, w: number, h: number, safe: Insets) {
    const l = hudLayout(w, h, 1, safe);
    const inner = () => l.bar.w - 2 * l.ends - l.bar.h * 0.85; // هامش يفصل السؤال عن المحاولات والتقدم
    return fitQuestion(text, inner, l.bar.h);
  }

  resize(w: number, h: number, lines: number, safe: Insets = NO_INSETS): HudLayout {
    this.w = w;
    this.h = h;
    const l = (this.layout = hudLayout(w, h, lines, safe));
    const one = l.bar.h / (1 + 0.45 * (lines - 1));
    const { bar, points, time } = l;
    this.frame.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const d = barPath(bar.x, bar.y, bar.w, bar.h, one);
    const tabL = tabPath(time.x, time.y - 1, time.w, time.h, 1);
    const tabR = tabPath(points.x, points.y - 1, points.w, points.h, -1);
    this.clip.setAttribute('d', `${d}${tabL}Z${tabR}Z`);
    this.shape.bar.setAttribute('d', d);
    this.shape.shine.setAttribute('d', d);
    this.shape.inner.setAttribute('d', barPath(bar.x, bar.y, bar.w, bar.h, one, Math.max(3, one * 0.07)));
    this.shape.tabL.setAttribute('d', tabL);
    this.shape.tabR.setAttribute('d', tabR);
    const my = bar.y + bar.h / 2;
    const ox = one * 0.2;
    this.shape.orn.setAttribute('d', [bar.x + ox, bar.x + bar.w - ox].map((x) => star(x, my, one * 0.05, 0.6) + star(x, my, one * 0.115, 0.6)).join(''));
    this.glints.forEach((g, i) => {
      for (const [k, v] of Object.entries({ cx: bar.x + bar.w / 2, cy: bar.y + i * bar.h, rx: bar.w * 0.1, ry: one * 0.13 })) g.setAttribute(k, n(v));
    });
    this.frame.style.setProperty('--line', `${Math.max(1.2, one * 0.026)}px`);

    this.paintGlass();
    const put = (e: HTMLElement, x: number, y: number, bw: number, bh: number, font: number) => Object.assign(e.style, { left: `${x}px`, top: `${y}px`, width: `${bw}px`, height: `${bh}px`, fontSize: `${font}px` });
    const f = time.h * 0.8;
    put(this.time, time.x, time.y, time.w - f * 0.6, time.h, l.tabFont);
    put(this.points, points.x + f * 0.6, points.y, points.w - f * 0.6, points.h, l.tabFont);
    const pad = one * 0.44;
    put(this.tries, bar.x + bar.w - l.ends - pad * 0.5, bar.y, l.ends - pad * 0.5, bar.h, l.small);
    put(this.progress, bar.x + pad, bar.y, l.ends - pad * 0.5, bar.h, l.small);
    put(this.text, bar.x + l.ends, bar.y, bar.w - 2 * l.ends, bar.h, this.size);
    put(this.pause, l.pause.x, l.pause.y, l.pause.w, l.pause.h, l.pause.h);
    this.pause.style.setProperty('--x', `${l.pause.x}px`);
    this.pause.style.setProperty('--y', `${l.pause.y}px`);
    this.root.style.setProperty('--u', String(clamp(Math.min(w / 844, h / 390), 0.8, 2.2)));
    return l;
  }

  private paintGlass() {
    const c = this.glass;
    Object.assign(c.style, { left: '0', top: '0', width: `${this.w}px`, height: `${this.h * 0.4}px` });
    c.width = 160;
    c.height = Math.max(8, Math.round((160 * this.h * 0.4) / this.w));
    const x = c.getContext('2d')!;
    if (this.image) {
      const im = this.image as { width: number; height: number };
      x.drawImage(this.image, 0, im.height * 0.04, im.width, im.height * 0.4, 0, 0, c.width, c.height);
    }
    x.fillStyle = 'rgba(15,19,12,0.8)';
    x.fillRect(0, 0, c.width, c.height);
  }

  /** يعرض المؤثرات مرة بشفافية لا تُرى أثناء شاشة التحميل، فلا يتعثر المتصفح عند أول ظهور لها في اللعب. */
  async warm() {
    this.root.hidden = false;
    this.root.style.opacity = '0.004';
    this.wrong(this.w / 2, this.h / 2);
    this.gain(this.w / 2, this.h / 2, 0);
    this.countdown('3');
    this.review(['ـ']);
    await new Promise((r) => setTimeout(r, 260));
    this.review([]);
    await new Promise((r) => setTimeout(r, 160));
    for (const e of [this.vignette, this.big, this.card, ...this.pops]) e.getAnimations().forEach((a) => a.cancel());
    this.card.hidden = true;
    this.root.hidden = true;
    this.root.style.opacity = '';
  }

  show(on: boolean) {
    this.root.hidden = !on;
    if (on) this.card.hidden = true;
  }

  /** سؤال جديد: ينفتح الشريط ويمر عليه لمعان، ويظهر النص من اليمين. */
  question(text: string, index: number, total: number, need: number, attempts: number, safe: Insets) {
    this.card.hidden = true;
    this.size = this.fit(text, this.w, this.h, safe).size;
    this.text.textContent = text;
    this.text.style.fontFamily = fontOf(text);
    this.text.style.fontSize = `${this.size}px`;
    this.setProgress(index, total, 0, need);
    this.setTries(attempts, attempts);
    if (this.calm) {
      this.text.animate([{ opacity: 0 }, { opacity: 1 }], 350);
      return;
    }
    this.head.animate([{ transform: 'scale(.86,.7)', opacity: 0.4 }, { transform: 'scale(1.045,1.06)', opacity: 1, offset: 0.55 }, { transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.2,.8,.3,1)' });
    this.text.animate([{ opacity: 0, clipPath: 'inset(-20% 0 -20% 100%)' }, { opacity: 1, clipPath: 'inset(-20% 0 -20% -2%)' }], { duration: 620, delay: 130, easing: 'ease-out', fill: 'backwards' });
    this.shape.shine.animate([{ opacity: 0 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], 900);
  }

  setProgress(index: number, total: number, got: number, need: number) {
    this.progress.replaceChildren(
      el('span', {}, total > 1 ? `السؤال ${index + 1} من ${total}` : 'سؤال واحد'),
      el('span', { cls: 'got' }, icon('check', 'mini'), el('b', { dir: 'ltr' }, `${got}/${need}`)),
    );
  }

  setTries(left: number, total: number) {
    if (this.tries.childElementCount !== total || left === total) {
      const perRow = total > 5 ? Math.ceil(total / 2) : total;
      const icons = Array.from({ length: total }, () => icon('basket', 'try'));
      const rows: HTMLElement[] = [];
      for (let i = 0; i < total; i += perRow) rows.push(el('div', {}, ...icons.slice(i, i + perRow)));
      this.tries.replaceChildren(...rows);
      this.tries.dataset.rows = String(rows.length);
    }
    this.tries.setAttribute('aria-label', `المحاولات المتبقية: ${left}`);
    const all = [...this.tries.querySelectorAll('.try')];
    all.forEach((e, i) => {
      const gone = i >= left;
      if (gone && !e.classList.contains('gone') && !this.calm) e.animate([{ transform: 'none' }, { transform: 'translateY(-18%) scale(1.35)', offset: 0.3 }, { transform: 'translateY(40%) scale(.7)' }], 420);
      e.classList.toggle('gone', gone);
    });
  }

  setPoints(points: number) {
    this.pointsNum.textContent = String(points);
  }

  setTime(left: number) {
    const s = clock(left);
    if (s === this.shownTime) return;
    this.shownTime = s;
    this.timeText.textContent = s;
    this.time.classList.toggle('last', left <= ROUND.lastSeconds);
  }

  /** نبضة لكل ثانية من العشر الأخيرة. */
  beat() {
    this.time.animate([{ transform: 'none' }, { transform: `scale(${this.calm ? 1.04 : 1.16})`, offset: 0.25 }, { transform: 'none' }], 420);
  }

  private pop(cls: string, html: string, x: number, y: number): HTMLElement {
    const p = this.pops[this.popAt++ % this.pops.length];
    p.className = `pop ${cls}`;
    p.innerHTML = html;
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.getAnimations().forEach((a) => a.cancel());
    return p;
  }

  /** «+1» تصعد من السلة إلى خانة النقاط. */
  gain(x: number, y: number, points: number) {
    const p = this.pop('plus', '+1', x, y);
    const b = this.layout.points;
    const dx = b.x + b.w * 0.5 - x;
    const dy = b.y + b.h * 0.5 - y;
    const a = p.animate(
      [
        { transform: 'translate(-50%,-50%) scale(.4)', opacity: 0 },
        { transform: 'translate(-50%,-90%) scale(1.15)', opacity: 1, offset: 0.2 },
        { transform: 'translate(-50%,-110%) scale(1)', opacity: 1, offset: 0.42 },
        { transform: `translate(calc(-50% + ${dx * 0.7}px), calc(-60% + ${dy * 0.86}px)) scale(.8)`, opacity: 1, offset: 0.82 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.5)`, opacity: 0 },
      ],
      { duration: 780, easing: 'ease-in-out' },
    );
    a.onfinish = () => {
      this.setPoints(points);
      this.points.animate([{ transform: 'none' }, { transform: 'scale(1.18)', offset: 0.3 }, { transform: 'none' }], 320);
    };
  }

  /** الخطأ: علامة عند السلة ومسحة خافتة على الأطراف. لا «−1» لأن النقاط لا تُحذف. */
  wrong(x: number, y: number) {
    this.pop('miss', ICON.cross, x, y).animate(
      [
        { transform: 'translate(-50%,-50%) scale(.5)', opacity: 0 },
        { transform: 'translate(-50%,-80%) scale(1.1)', opacity: 1, offset: 0.25 },
        { transform: 'translate(-50%,-90%) scale(1)', opacity: 1, offset: 0.6 },
        { transform: 'translate(-50%,-110%) scale(.9)', opacity: 0 },
      ],
      { duration: 640, fill: 'forwards' },
    );
    this.vignette.animate([{ opacity: 0 }, { opacity: 0.85, offset: 0.2 }, { opacity: 0 }], 520);
  }

  countdown(value: string) {
    this.big.textContent = value;
    this.big.animate(
      [
        { transform: 'translate(-50%,-50%) scale(1.7)', opacity: 0 },
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.25 },
        { transform: 'translate(-50%,-50%) scale(.96)', opacity: 1, offset: 0.7 },
        { transform: 'translate(-50%,-50%) scale(.8)', opacity: 0 },
      ],
      { duration: value.length > 1 ? 700 : 940, fill: 'forwards' },
    );
  }

  /** وقفة نهاية السؤال: ما فات من الصحيح، أو علامة الإتقان. */
  review(missing: string[]) {
    const done = missing.length === 0;
    this.card.className = `review ${done ? 'full' : ''}`;
    this.card.replaceChildren(
      el('h2', {}, icon(done ? 'check' : 'basket', 'icon'), done ? 'أحسنت! أتقنت السؤال' : 'بقي من الصحيح'),
      ...(done ? [] : [el('div', { cls: 'chips' }, ...missing.map((m) => el('span', { cls: 'chip' }, m)))]),
    );
    this.card.hidden = false;
    this.card.animate([{ transform: 'translate(-50%,-44%) scale(.9)', opacity: 0 }, { transform: 'translate(-50%,-50%)', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
  }
}
