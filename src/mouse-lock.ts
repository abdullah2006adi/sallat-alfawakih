// إمساك الفأرة داخل اللعبة (Pointer Lock): المتصفح نفسه يمسك المؤشر، فلا يخرج إلى شاشة مجاورة، ولا تقف الحركة عند حافة النافذة.
// لا يأذن به إلا مع ضغطة من اللاعب، ويفلته وحده إن ضغط اللاعب Esc أو انتقل إلى نافذة أخرى.

const AGAIN = 420; // بين محاولة وأخرى
const TRIES = 4; // يرفض Chrome إعادة الإمساك ثانية وربعاً بعد Esc، فتكفي هذه المحاولات لتجاوزها

export class MouseLock {
  /** أُمسكت: ما يصل من الآن مقدار حركة لا موضع. */
  onHeld: (() => void) | null = null;
  /** أُفلتت ولم تطلب اللعبة ذلك. */
  onLost: (() => void) | null = null;
  lostAt = -Infinity;
  asking = false;
  private wanted = false;
  private leaving = false;
  private promised = false;
  private denied = false; // لا إمساك في هذه الصفحة أبداً
  private proven = false;
  private failed = 0;
  private left = 0;
  private timer = 0;
  private was = false;

  constructor(private readonly target: HTMLElement) {
    document.addEventListener('pointerlockchange', () => this.changed());
    // المتصفحات القديمة لا تعيد وعداً، ولا تُعلم بالرفض إلا بهذا الحدث
    document.addEventListener('pointerlockerror', () => this.promised || this.refused());
  }

  get held(): boolean {
    return document.pointerLockElement === this.target;
  }

  /** هل يُنتظر أن يأذن المتصفح؟ أجهزة اللمس لا تعرفه، وإطار الدرس قد يمنعه. */
  get able(): boolean {
    return !this.denied && typeof this.target.requestPointerLock === 'function';
  }

  ask() {
    this.wanted = true;
    if (this.held || this.asking || !this.able) return;
    clearTimeout(this.timer);
    this.left = TRIES;
    this.request();
  }

  free() {
    this.wanted = false;
    if (!this.held || this.leaving) return;
    this.leaving = true;
    document.exitPointerLock();
  }

  private request() {
    this.asking = true;
    this.promised = false;
    try {
      const answer = this.target.requestPointerLock() as Promise<void> | undefined;
      if (typeof answer?.then !== 'function') return;
      this.promised = true;
      answer.then(undefined, (e) => this.refused(e));
    } catch (e) {
      this.refused(e);
    }
  }

  private refused(why?: unknown) {
    if (!this.asking) return;
    this.asking = false;
    if (/sandbox/i.test(String((why as Error | undefined)?.message))) this.denied = true;
    else if (--this.left > 0 && this.wanted && navigator.userActivation?.isActive !== false) this.timer = window.setTimeout(() => this.wanted && !this.held && !this.asking && this.request(), AGAIN);
    else if (!this.proven && ++this.failed >= 3) this.denied = true;
  }

  private changed() {
    const { held } = this;
    this.asking = this.leaving = false;
    if (held === this.was) return; // أُمسكت وأُفلتت قبل وصول الحدث
    this.was = held;
    if (held) {
      this.proven = true;
      // توقفت اللعبة قبل أن يأذن المتصفح
      if (this.wanted) this.onHeld?.();
      else this.free();
    } else if (this.wanted) {
      this.wanted = false;
      this.lostAt = performance.now();
      this.onLost?.();
    }
  }
}
