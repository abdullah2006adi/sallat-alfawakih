// الإدخال: فأرة ولمس ومفتاح المسافة. يعطي موضعاً مطلوباً للسلة على مستوى الالتقاط، وهل المد مطلوب.
import { CONTROL } from './config';
import { lerp } from './core/math';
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
  /** تُستدعى عند أول لمسة أو ضغطة، لفتح الصوت. */
  onGesture: (() => void) | null = null;

  constructor(private readonly root: HTMLElement, surface: HTMLElement, private readonly stage: Stage) {
    this.kind = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
    const on = <K extends keyof DocumentEventMap>(t: EventTarget, name: K, f: (e: DocumentEventMap[K]) => void) => t.addEventListener(name, f as EventListener, { passive: false });
    on(surface, 'pointerdown', this.down);
    on(document, 'pointermove', this.move);
    on(document, 'pointerup', this.up);
    on(document, 'pointercancel', this.up);
    on(root, 'contextmenu', (e) => e.preventDefault());
    on(root, 'selectstart', (e) => e.preventDefault());
    on(root, 'dragstart', (e) => e.preventDefault());
    on(document, 'touchmove', this.block);
    for (const g of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(g, (e) => e.preventDefault(), { passive: false });
    on(document, 'keydown', (e) => {
      if (e.code !== 'Space' || (e.target as HTMLElement).closest?.('button, input, select, a, [role=slider]')) return;
      e.preventDefault();
      this.buttons.add('space');
      this.onGesture?.();
    });
    on(document, 'keyup', (e) => {
      if (e.code === 'Space') this.buttons.delete('space');
    });
    addEventListener('blur', this.release);
  }

  /** يمنع التمرير والتكبير والسحب للتحديث، ويترك اللوحات القابلة للتمرير. */
  private readonly block = (e: TouchEvent) => {
    if (e.touches.length > 1 || !(e.target as HTMLElement).closest?.('[data-scroll]')) if (e.cancelable) e.preventDefault();
  };

  private at(e: PointerEvent) {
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
    if (e.button === 0 || e.button === 2) {
      e.preventDefault();
      this.buttons.add(`mouse${e.button}`);
    }
    this.at(e);
  };

  private readonly move = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      if (this.fingers.has(e.pointerId)) this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (e.pointerId === this.finger) this.at(e);
      return;
    }
    this.kind = 'mouse';
    this.at(e);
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
      const r = this.root.getBoundingClientRect();
      this.sx = (p.x - r.left) / Math.max(1, r.width);
      this.sy = (p.y - r.top) / Math.max(1, r.height);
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
    if (!this.moved) return false;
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
