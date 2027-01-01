// الإدخال: فأرة ولمس ومفتاح المسافة. يعطي موضعاً مطلوباً للسلة على مستوى الالتقاط، وهل المد مطلوب.
// والفأرة ممسوكة داخل اللعبة ما دام اللعب جارياً: لا سهم لها، ولا تخرج من النافذة.
import { CONTROL } from './config';
import { lerp } from './core/math';
import { HiddenPointer } from './core/pointer';
import { MouseLock } from './mouse-lock';
import type { Stage } from './render/stage';

export class Input {
  /** نوع آخر مؤشر استعمله اللاعب، فيناسبه الشرح. */
  kind: 'mouse' | 'touch';
  private sx = 0.5;
  private sy = 0.8;
  private finger: number | null = null;
  private readonly fingers = new Map<number, { x: number; y: number }>();
  private buttons = new Set<string>();
  private moved = false;
  private readonly lock: MouseLock;
  private readonly hidden = new HiddenPointer();
  private playing = false;
  private byFinger = false; // آخر ضغطة في الصفحة كلها بإصبع أو قلم
  private waitUntil = 0;
  private lit: HTMLElement | null = null; // زر بلغته الفأرة وهي ممسوكة
  private last: { x: number; y: number } | null = null;
  private readonly told = { arrow: 0, move: 0 };
  /** تُستدعى عند أول لمسة أو ضغطة، لفتح الصوت. */
  onGesture: (() => void) | null = null;
  /** أفلت المتصفح الفأرة واللعب جارٍ: ضغط اللاعب Esc، أو انتقل إلى نافذة أخرى. */
  onLost: (() => void) | null = null;

  /** basket: أين تُطلب السلة الآن على مستوى الالتقاط. منه تبدأ الفأرة حين تُمسك، فلا تقفز السلة. */
  constructor(private readonly root: HTMLElement, surface: HTMLElement, private readonly stage: Stage, private readonly basket: () => { x: number; y: number }) {
    this.kind = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
    const on = <K extends keyof DocumentEventMap>(t: EventTarget, name: K, f: (e: DocumentEventMap[K]) => void) => t.addEventListener(name, f as EventListener, { passive: false });
    document.addEventListener('pointerdown', (e) => (this.byFinger = e.pointerType !== 'mouse'), true);
    on(surface, 'pointerdown', this.down);
    on(document, 'pointermove', this.move);
    on(document, 'pointerup', this.up);
    on(document, 'pointercancel', this.up);
    // خانات الكتابة يُحدَّد نصها ويُلصق فيها
    const typing = (e: Event) => e.target instanceof Element && e.target.closest('input, textarea') !== null;
    on(root, 'contextmenu', (e) => typing(e) || e.preventDefault());
    on(root, 'selectstart', (e) => typing(e) || e.preventDefault());
    on(root, 'dragstart', (e) => e.preventDefault());
    on(document, 'touchmove', this.block);
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });
    on(document, 'keydown', (e) => {
      if (e.code !== 'Space' || (e.target as HTMLElement).closest?.('button, input, textarea, select, a, [role=slider]')) return;
      e.preventDefault();
      this.buttons.add('space');
      this.onGesture?.();
    });
    on(document, 'keyup', (e) => {
      if (e.code === 'Space') this.buttons.delete('space');
    });
    addEventListener('blur', this.release);
    this.lock = new MouseLock(surface);
    this.lock.onHeld = () => this.grip();
    this.lock.onLost = () => this.onLost?.();
  }

  // ---------- إمساك الفأرة ----------

  /** الفأرة ممسوكة الآن داخل اللعبة. */
  get locked(): boolean {
    return this.lock.held;
  }

  /** هل تُمسك الفأرة في هذا الجهاز وهذه الصفحة؟ */
  get grips(): boolean {
    return this.kind === 'mouse' && this.lock.able;
  }

  /** أفلتها المتصفح قبل لحظة، فمفتاح Esc الواصل الآن هو نفسه الذي أفلتها. */
  get justLost(): boolean {
    return performance.now() - this.lock.lostAt < 300;
  }

  /** تُستدعى من الزر الذي يبدأ اللعب أو يعود إليه، فالمتصفح لا يأذن بإمساك الفأرة إلا مع ضغطة. */
  grab() {
    if (this.kind !== 'mouse' || this.byFinger) return;
    this.waitUntil = performance.now() + 300;
    this.lock.ask();
  }

  /** تُستدعى كل إطار: تُترك الفأرة حالما يقف اللعب، أو ينتقل اللاعب إلى اللمس. */
  keep(playing: boolean) {
    this.playing = playing && this.kind === 'mouse';
    if (!this.playing) this.lock.free();
    // الزر المضاء قد يختفي أو يُستبدل والفأرة ساكنة، كخطوة الشرح التالية
    if (this.lit) this.light(this.lock.held ? this.under() : null);
  }

  private grip() {
    const { view, yaw, pitchAdd } = this.stage;
    const p = view.project({ ...this.basket(), z: view.catchZ }, yaw, pitchAdd);
    this.hidden.place(p.x, p.y, view.pointerBox(yaw, pitchAdd));
    this.follow();
  }

  private follow() {
    this.sx = this.hidden.x;
    this.sy = this.hidden.y;
    this.moved = true;
  }

  /** حركة الفأرة وهي ممسوكة. */
  private push(e: PointerEvent) {
    const r = this.root.getBoundingClientRect();
    const { arrow, move } = this.told;
    const unit = arrow > 60 ? move / arrow : 1;
    this.hidden.move(e.movementX / unit / Math.max(1, r.width), e.movementY / unit / Math.max(1, r.height), this.stage.view.pointerBox(this.stage.yaw, this.stage.pitchAdd), e.timeStamp);
    this.follow();
    this.light(this.under());
  }

  /** الأزرار لا تصلها أحداث الفأرة الممسوكة، فيُعرف الزر الذي بلغته من موضعها الخفي، ويُضاء ويُضغط من هنا. */
  private under(): HTMLElement | null {
    const r = this.root.getBoundingClientRect();
    const { x, y } = this.hidden.hand;
    return document.elementFromPoint(r.left + x * (r.width - 1), r.top + y * (r.height - 1))?.closest('button') ?? null;
  }

  private light(b: HTMLElement | null) {
    if (b === this.lit) return;
    this.lit?.classList.remove('hot');
    b?.classList.add('hot');
    this.lit = b;
  }

  /** بعض المتصفحات تحسب movementX بنقاط الشاشة لا ببكسلات الصفحة، فتُعرف النسبة من حركة السهم وهو طليق. */
  private gauge(e: PointerEvent) {
    const p = this.last;
    this.last = { x: e.clientX, y: e.clientY };
    if (!p) return;
    const arrow = Math.abs(e.clientX - p.x) + Math.abs(e.clientY - p.y);
    const move = Math.abs(e.movementX) + Math.abs(e.movementY);
    if (!(move > arrow / 3 && move < arrow * 6)) return; // عاد السهم من خارج النافذة
    this.told.arrow = this.told.arrow * 0.98 + arrow;
    this.told.move = this.told.move * 0.98 + move;
  }

  // ---------- الأحداث ----------

  /** يمنع التمرير والتكبير والسحب للتحديث، ويترك اللوحات القابلة للتمرير. */
  private readonly block = (e: TouchEvent) => {
    if (e.touches.length > 1 || !(e.target as HTMLElement).closest?.('[data-scroll]')) if (e.cancelable) e.preventDefault();
  };

  private at(e: { clientX: number; clientY: number }) {
    const r = this.root.getBoundingClientRect();
    this.sx = (e.clientX - r.left) / Math.max(1, r.width);
    this.sy = (e.clientY - r.top) / Math.max(1, r.height);
    this.moved = true;
  }

  private readonly down = (e: PointerEvent) => {
    this.onGesture?.();
    if (e.pointerType === 'touch') {
      e.preventDefault();
      this.kind = 'touch';
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.finger !== null) return; // الإصبع الأول وحده يقود
      this.finger = e.pointerId;
      this.at(e);
      return;
    }
    this.kind = 'mouse';
    if (e.button === 0 || e.button === 2) e.preventDefault();
    if (this.lock.held) {
      const b = e.button === 0 && this.under();
      if (b) return b.click();
    } else {
      this.at(e);
      if (this.playing && !this.byFinger && e.isTrusted) this.lock.ask(); // لم يأذن المتصفح أول مرة، وهذه ضغطة جديدة
    }
    if (e.button === 0 || e.button === 2) this.buttons.add(`mouse${e.button}`);
  };

  private readonly move = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (e.pointerId === this.finger) this.at(e);
      return;
    }
    this.kind = 'mouse';
    if (this.lock.held) {
      this.last = null;
      this.push(e);
    } else {
      this.gauge(e);
      this.at(e);
    }
    // زر تُرك خارج النافذة لا يصل حدثه
    if (!(e.buttons & 1)) this.buttons.delete('mouse0');
    if (!(e.buttons & 2)) this.buttons.delete('mouse2');
  };

  private readonly up = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      this.fingers.delete(e.pointerId);
      if (e.pointerId !== this.finger) return;
      this.finger = null;
      const next = this.fingers.entries().next();
      if (next.done) return;
      // من يلعب بإبهاميه يرفع أحدهما والآخر على الشاشة، فتنتقل القيادة إليه
      const [id, p] = next.value;
      this.finger = id;
      this.at({ clientX: p.x, clientY: p.y });
      return;
    }
    this.buttons.delete(`mouse${e.button}`);
  };

  readonly release = () => {
    this.finger = null;
    this.fingers.clear();
    this.buttons.clear();
  };

  get held(): boolean {
    return this.finger !== null || this.buttons.size > 0;
  }

  /** الموضع المطلوب على مستوى الالتقاط. يُحسب كل إطار لأن الكاميرا تلتفت. */
  target(out: { x: number; y: number }): boolean {
    // بين ضغطة الزر وإمساك الفأرة لحظة يكون السهم فيها على الزر، فلا تُسحب السلة إليه
    if (!this.moved || (this.lock.asking && performance.now() < this.waitUntil)) return false;
    const { view, yaw, pitchAdd } = this.stage;
    if (this.kind === 'touch') {
      // السلة فوق الإصبع: أسفل الشاشة يقابل أدنى موضع لها، فلا يغطي الإبهام فوهتها ولا الكلمات
      out.x = view.pointerToPlane(this.sx, 0.7, yaw, pitchAdd).x;
      out.y = lerp(view.yTop, view.yBottom, (this.sy - CONTROL.touchTop) / (CONTROL.touchBottom - CONTROL.touchTop));
      return true;
    }
    const p = view.pointerToPlane(this.sx, this.sy, yaw, pitchAdd);
    out.x = p.x;
    out.y = p.y;
    return true;
  }
}
