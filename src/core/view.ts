// وصف الشاشة والكاميرا للمنطق: يُستعمل لضبط مدى السلة وللتحقق من بقاء كل ثمرة ظاهرة.
import { BASKET, CAMERA, CONTROL, FRUIT } from '../config';
import { clamp, rad, type V3 } from './math';

/** مستطيل بنسب الشاشة: 0 يسار/أعلى، و1 يمين/أسفل. */
export interface Rect {
  l: number;
  t: number;
  r: number;
  b: number;
}
export interface Projected {
  x: number;
  y: number;
  depth: number;
  perMeter: number; // كم يساوي المتر عند هذا العمق من ارتفاع الشاشة
}

export interface LayoutInput {
  width: number;
  height: number;
  touch: boolean;
  bar?: Rect; // خانة السؤال
  tabs?: Rect[]; // لسانا النقاط والوقت، وصف المحاولات
  yawDeg?: number;
}

const TAN_V_REF = Math.tan(rad(CAMERA.fovDeg / 2));
export const TAN_H_REF = TAN_V_REF * CAMERA.refAspect;

export class View {
  readonly aspect: number;
  readonly touch: boolean;
  readonly tanV: number;
  readonly tanH: number;
  readonly shift: number; // إزاحة العدسة رأسياً على الشاشات العريضة
  readonly fovDeg: number;
  readonly pitch = rad(CAMERA.pitchDeg);
  readonly yawMax: number;
  readonly pitchUp: number;
  readonly pitchDown: number;
  readonly catchZ = BASKET.restZ - BASKET.extend;
  readonly xMax: number;
  readonly yTop: number;
  readonly yBottom: number;
  readonly mouthA: number; // نصف عرض الفوهة
  readonly mouthB: number; // نصف عمقها
  readonly dMin: number;
  readonly dMax: number;
  readonly bar: Rect;
  readonly tabs: Rect[];

  constructor(o: LayoutInput) {
    this.aspect = o.width / Math.max(1, o.height);
    this.touch = o.touch;
    // الشاشات الأعرض من 16:9 تحتفظ بالاتساع الأفقي نفسه، والأضيق (الآيباد) تحتفظ بالارتفاع نفسه
    this.tanV = this.aspect >= CAMERA.refAspect ? TAN_H_REF / Math.min(this.aspect, CAMERA.wideAspect) : TAN_V_REF;
    this.tanH = this.tanV * this.aspect;
    // ما يُقتطع من الصورة على الشاشات العريضة يؤخذ أكثره من العشب في الأسفل، لا من رؤوس الرجال
    this.shift = (TAN_V_REF - this.tanV) * (1 - 2 * CAMERA.cropTop);
    this.fovDeg = (2 * Math.atan(this.tanV) * 180) / Math.PI;
    this.yawMax = rad(o.yawDeg ?? CAMERA.yawDeg);
    this.pitchUp = rad(CAMERA.pitchUpDeg);
    this.pitchDown = rad(CAMERA.pitchDownDeg);
    const k = o.touch ? BASKET.touchScale : 1;
    this.mouthA = (BASKET.mouthWidth / 2) * k;
    this.mouthB = (BASKET.mouthDepth / 2) * k;
    this.xMax = Math.min(BASKET.rangeX, -this.catchZ * this.tanH - this.mouthA * 0.95);
    // نسب المدى مأخوذة من إطار 16:9، فتُحوَّل إلى الجزء الظاهر منه
    const shown = this.tanV / TAN_V_REF;
    const onScreen = (sy: number) => (sy - (1 - shown) * CAMERA.cropTop) / shown;
    this.yTop = this.rayY(onScreen(BASKET.screenTop), this.catchZ);
    this.yBottom = this.rayY(Math.min(BASKET.screenLowest, onScreen(BASKET.screenBottom)), this.catchZ);
    this.dMin = o.touch ? FRUIT.touchDiameterMin : FRUIT.diameterMin;
    this.dMax = o.touch ? FRUIT.touchDiameterMax : FRUIT.diameterMax;
    this.bar = o.bar ?? { l: 0.13, t: 0, r: 0.87, b: 0.155 };
    this.tabs = o.tabs ?? [
      { l: 0.155, t: 0.155, r: 0.265, b: 0.215 },
      { l: 0.735, t: 0.155, r: 0.845, b: 0.215 },
    ];
  }

  /** ارتفاع النقطة الواقعة عند نسبة sy من الشاشة على المستوى z، والكاميرا في وضعها الأساسي. */
  rayY(sy: number, z: number, pitchAdd = 0): number {
    const p = this.pitch + pitchAdd;
    const v = (1 - 2 * sy) * this.tanV + this.shift;
    const dy = Math.cos(p) * v + Math.sin(p);
    const dz = Math.sin(p) * v - Math.cos(p);
    return CAMERA.height + (dy * z) / dz;
  }

  /** يحوّل موضع المؤشر إلى نقطة على مستوى الالتقاط، مع مراعاة التفات الكاميرا الحالي. */
  pointerToPlane(sx: number, sy: number, yaw = 0, pitchAdd = 0): { x: number; y: number } {
    const p = this.pitch + pitchAdd;
    const h = (2 * sx - 1) * this.tanH;
    const v = (1 - 2 * sy) * this.tanV + this.shift;
    const y1 = Math.cos(p) * v + Math.sin(p);
    const z1 = Math.sin(p) * v - Math.cos(p);
    const dx = Math.cos(yaw) * h - Math.sin(yaw) * z1; // yaw الموجب التفات إلى اليمين
    const dz = Math.sin(yaw) * h + Math.cos(yaw) * z1;
    const t = this.catchZ / dz;
    return { x: this.camX(yaw) + dx * t, y: CAMERA.height + y1 * t };
  }

  /** ما يحرك السلة من الشاشة بنسبها. الفأرة الممسوكة لا سهم لها، فيقف موضعها الخفي عند هذه الحدود. */
  pointerBox(yaw = 0, pitchAdd = 0): Rect {
    const mid = (this.yTop + this.yBottom) / 2;
    const half = ((this.yTop - this.yBottom) / 2) * CONTROL.mousePast;
    const side = this.xMax * CONTROL.mousePast;
    const at = (x: number, y: number) => this.project({ x, y, z: this.catchZ }, yaw, pitchAdd);
    return { l: clamp(at(-side, mid).x, 0, 1), t: clamp(at(0, mid + half).y, 0, 1), r: clamp(at(side, mid).x, 0, 1), b: clamp(at(0, mid - half).y, 0, 1) };
  }

  /** ميل الكاميرا جانباً مع التفاتها، فيظهر عمق المشهد. */
  camX(yaw: number): number {
    return this.yawMax > 0 ? (CAMERA.lean * yaw) / this.yawMax : 0;
  }

  project(p: V3, yaw = 0, pitchAdd = 0): Projected {
    const ph = this.pitch + pitchAdd;
    const dx = p.x - this.camX(yaw);
    const dy = p.y - CAMERA.height;
    const dz = p.z;
    const x1 = Math.cos(yaw) * dx + Math.sin(yaw) * dz;
    const z1 = -Math.sin(yaw) * dx + Math.cos(yaw) * dz;
    const y2 = Math.cos(ph) * dy + Math.sin(ph) * z1;
    const z2 = -Math.sin(ph) * dy + Math.cos(ph) * z1;
    const depth = Math.max(0.05, -z2);
    return {
      x: 0.5 + x1 / (depth * this.tanH) / 2,
      y: 0.5 - (y2 / depth - this.shift) / this.tanV / 2,
      depth,
      perMeter: 1 / (2 * depth * this.tanV),
    };
  }

  /** حد ناعم: حركة كاملة في الداخل، ثم تخف تدريجياً عند الحواف. */
  soften(u: number): number {
    const a = Math.abs(u);
    const knee = 0.78;
    if (a <= knee) return u;
    const over = a - knee;
    const room = 1 - knee;
    return Math.sign(u) * (knee + room * (1 - Math.exp(-over / room)));
  }

  limit(x: number, y: number): { x: number; y: number } {
    const mid = (this.yTop + this.yBottom) / 2;
    const half = (this.yTop - this.yBottom) / 2;
    return { x: this.soften(x / this.xMax) * this.xMax, y: mid + this.soften((y - mid) / half) * half };
  }

  /** هل قرص الثمرة ظاهر كله تقريباً، خارج خانة السؤال ولسانيها؟ */
  discVisible(p: V3, radius: number, yaw = 0, pitchAdd = 0): boolean {
    const s = this.project(p, yaw, pitchAdd);
    const ry = radius * s.perMeter;
    const rx = ry / this.aspect;
    if (s.x - rx * 0.92 < 0 || s.x + rx * 0.92 > 1 || s.y + ry * 0.75 > 1 || s.y - ry < 0) return false;
    return !this.hits(this.bar, s.x, s.y, rx, ry) && !this.tabs.some((r) => this.hits(r, s.x, s.y, rx, ry));
  }

  private hits(r: Rect, x: number, y: number, rx: number, ry: number): boolean {
    // أقرب نقطة من المستطيل إلى مركز القرص، بمقياس القرص نفسه
    const nx = (clamp(x, r.l, r.r) - x) / rx;
    const ny = (clamp(y, r.t, r.b) - y) / ry;
    return nx * nx + ny * ny < 0.94;
  }
}
