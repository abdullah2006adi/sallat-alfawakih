// السلة المنطقية: موضع فوري الاستجابة، ومدّ، وفحص التقاط مستمر بين الخطوات.
import { BASKET, CAMERA } from '../config';
import { clamp, rad, smooth, Spring, type V3 } from './math';
import type { View } from './view';

export type Crossing = 'none' | 'catch' | 'rim' | 'pass';

const tau = rad(BASKET.catchTiltDeg);
// ناظم سطح الالتقاط متجه إلى الأعلى ونحو الشخصيات
const N = { y: Math.cos(tau), z: -Math.sin(tau) };
const V = { y: Math.sin(tau), z: Math.cos(tau) };

export class Basket {
  readonly sx: Spring;
  readonly sy: Spring;
  reach = 0; // 0 راحة، و1 ممدودة تماماً
  /** مركز الفوهة الآن وفي الخطوة السابقة. */
  readonly pos: V3 = { x: 0, y: 0, z: 0 };
  readonly prev: V3 = { x: 0, y: 0, z: 0 };

  constructor(private view: View) {
    const y = view.rayY(0.79, view.catchZ);
    this.sx = new Spring(0, BASKET.springOmega);
    this.sy = new Spring(y, BASKET.springOmega);
    this.place(this.pos);
    Object.assign(this.prev, this.pos);
  }

  setView(v: View) {
    this.view = v;
  }

  get ready() {
    return this.reach >= BASKET.catchReach;
  }

  step(targetX: number, targetY: number, held: boolean, dt: number) {
    Object.assign(this.prev, this.pos);
    const lim = this.view.limit(targetX, targetY);
    this.sx.step(lim.x, dt);
    this.sy.step(lim.y, dt);
    this.reach = clamp(this.reach + (held ? dt / BASKET.reachOut : -dt / BASKET.reachBack), 0, 1);
    this.place(this.pos);
  }

  /** المد يتقدم على شعاع النظر نفسه، فتبقى السلة تحت المؤشر ولا تقفز على الشاشة. */
  private place(out: V3) {
    const z = BASKET.restZ - BASKET.extend * smooth(this.reach);
    const k = z / this.view.catchZ;
    out.x = this.sx.x * k;
    out.y = CAMERA.height + (this.sy.x - CAMERA.height) * k;
    out.z = z;
  }

  /** نصيب النقطة من بيضاوي الالتقاط: 1 على حده تماماً. */
  private ellipse(dx: number, dv: number): number {
    const a = this.view.mouthA * BASKET.catchScale;
    const b = this.view.mouthB * BASKET.catchScale;
    return (dx * dx) / (a * a) + (dv * dv) / (b * b);
  }

  /**
   * فحص العبور بين خطوتين، بحركة الثمرة نسبةً إلى السلة، فلا تفوته ثمرة سريعة ولا سلة سريعة.
   * يشمل أيضاً ثمرة صارت داخل الحوض لحظة اكتمال المد.
   */
  test(p0: V3, p1: V3): Crossing {
    const q0 = { x: p0.x - this.prev.x, y: p0.y - this.prev.y, z: p0.z - this.prev.z };
    const q1 = { x: p1.x - this.pos.x, y: p1.y - this.pos.y, z: p1.z - this.pos.z };
    const d0 = q0.y * N.y + q0.z * N.z;
    const d1 = q1.y * N.y + q1.z * N.z;
    if (d1 > 0) return 'none';
    if (d1 < -BASKET.bowlDepth && d0 < -BASKET.bowlDepth) return 'pass';
    const s = d0 > 0 ? d0 / (d0 - d1) : 1;
    const x = q0.x + (q1.x - q0.x) * s;
    const y = q0.y + (q1.y - q0.y) * s;
    const z = q0.z + (q1.z - q0.z) * s;
    const e = this.ellipse(x, y * V.y + z * V.z);
    if (!this.ready) return 'none';
    if (e <= 1) return 'catch';
    const rim = BASKET.rimScale / BASKET.catchScale;
    // الحافة تصدّ الثمرة لحظة عبورها فقط، لا بعد أن تجاوزتها
    return d0 > 0 && e <= rim * rim ? 'rim' : 'none';
  }

  /** جذب خفيف نحو المركز قرب الوصول، ولا يعمل إلا والسلة ممدودة. */
  magnet(p: V3, timeLeft: number, out: { x: number; y: number }): void {
    out.x = 0;
    out.y = 0;
    if (!this.ready || timeLeft > BASKET.magnetTime || timeLeft < 0) return;
    const dx = this.pos.x - p.x;
    const dy = this.pos.y - p.y;
    const near = 1 - clamp(Math.hypot(dx / this.view.mouthA, dy / this.view.mouthB) - 0.55, 0, 1);
    if (near <= 0) return;
    const k = near * (1 - timeLeft / BASKET.magnetTime);
    const len = Math.hypot(dx, dy) || 1;
    const pull = Math.min(BASKET.magnet, len) * k;
    out.x = (dx / len) * pull;
    out.y = (dy / len) * pull;
  }
}
