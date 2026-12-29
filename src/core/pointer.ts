// المؤشر الخفي: الفأرة ممسوكة داخل اللعبة، فلا يصل منها موضع، بل مقدار حركتها وحده.
// منه موضع يقود السلة ويقف عند آخر مداها، فتستجيب فور رجوع اليد. وما زاد من الدفع يُحفظ، فيبلغ به اللاعب أزرار الأطراف.
import { clamp } from './math';
import type { Rect } from './view';

const FADE = 4; // الرجوع يمحو الدفع الزائد أسرع مما جمعه
// حدث واحد يقفز بهذا القدر من ضلع النافذة عكس اتجاه اليد خلل معروف في بعض المتصفحات، لا حركة لاعب
const JUMP = 0.3;
const STEADY = 0.005; // حركة اليد التي يُعرف منها اتجاهها
const GAP = 80; // بعد هذا الزمن قد تكون اليد غيّرت اتجاهها

class Axis {
  at = 0.5;
  over = 0; // ما دُفع وراء الحد

  move(d: number, lo: number, hi: number) {
    const s = d < 0 ? -1 : 1;
    const [near, far, edge] = s > 0 ? [lo, hi, 1] : [-hi, -lo, 0];
    const here = s * this.at;
    const next = Math.max(here, near) + Math.abs(d); // الرجوع يبدأ من الحد نفسه
    const stop = Math.min(next, Math.max(here, far));
    const push = s * this.over;
    this.at = s * stop;
    this.over = s * (push < 0 ? Math.min(0, push + Math.abs(d) * FADE) : Math.min(push + next - stop, edge - stop));
  }
}

/** كل المواضع بنسب النافذة. */
export class HiddenPointer {
  private readonly ax = new Axis();
  private readonly ay = new Axis();
  private vx = 0;
  private vy = 0;
  private seen = 0;

  get x(): number {
    return this.ax.at;
  }
  get y(): number {
    return this.ay.at;
  }

  /** موضع اليد على النافذة كلها، ومنه يُعرف الزر الذي بلغته. */
  get hand(): { x: number; y: number } {
    return { x: clamp(this.ax.at + this.ax.over, 0, 1), y: clamp(this.ay.at + this.ay.over, 0, 1) };
  }

  place(x: number, y: number, box: Rect) {
    this.ax.at = clamp(x, box.l, box.r);
    this.ay.at = clamp(y, box.t, box.b);
    this.ax.over = this.ay.over = this.vx = this.vy = 0;
  }

  /** box ما يحرك السلة من النافذة، وms وقت الحدث. */
  move(dx: number, dy: number, box: Rect, ms: number) {
    if (ms - this.seen > GAP) this.vx = this.vy = 0;
    this.seen = ms;
    if (Math.hypot(dx, dy) > JUMP && Math.hypot(this.vx, this.vy) > STEADY && dx * this.vx + dy * this.vy < 0) return;
    this.vx = (this.vx + dx) / 2;
    this.vy = (this.vy + dy) / 2;
    this.ax.move(dx, box.l, box.r);
    this.ay.move(dy, box.t, box.b);
  }
}
