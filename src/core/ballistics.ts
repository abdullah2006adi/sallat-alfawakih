// رياضيات الرمية: قوس منخفض يصل إلى نقطة محددة في زمن محدد.
import { FRUIT } from '../config';
import { smooth, type V3 } from './math';
import type { View } from './view';

export interface Arc {
  start: V3;
  target: V3;
  T: number;
  h: number; // ارتفاع القوس عن الخط الواصل بين البداية والهدف
  g: number;
  v0: V3;
}

export function makeArc(start: V3, target: V3, T: number, h: number): Arc {
  const g = (8 * h) / (T * T);
  return {
    start,
    target,
    T,
    h,
    g,
    v0: { x: (target.x - start.x) / T, y: (target.y - start.y) / T + (g * T) / 2, z: (target.z - start.z) / T },
  };
}

export function arcAt(a: Arc, t: number, out: V3 = { x: 0, y: 0, z: 0 }): V3 {
  out.x = a.start.x + a.v0.x * t;
  out.y = a.start.y + a.v0.y * t - (a.g * t * t) / 2;
  out.z = a.start.z + a.v0.z * t;
  return out;
}

export function arcVelocity(a: Arc, t: number): V3 {
  return { x: a.v0.x, y: a.v0.y - a.g * t, z: a.v0.z };
}

/** حجم الثمرة أثناء الطيران نسبةً إلى حجمها الكامل. */
export function growth(t: number, T: number): number {
  const from = 0.62; // كبرت بعضَ الكبر أثناء التلويح قبل الانطلاق
  return from + (1 - from) * smooth(t / (FRUIT.growUntil * T));
}

/** تحقق آلي: الثمرة وكلمتها ظاهرتان طوال الطيران، مع أقصى التفات للكاميرا في كل اتجاه. */
export function arcVisible(view: View, a: Arc, radius: number, samples = 22): boolean {
  const p: V3 = { x: 0, y: 0, z: 0 };
  const yaws = [0, view.yawMax, -view.yawMax];
  const pitches = [0, view.pitchUp, -view.pitchDown];
  for (let i = 0; i <= samples; i++) {
    const t = (a.T * i) / samples;
    arcAt(a, t, p);
    const r = radius * growth(t, a.T);
    for (const yaw of yaws) for (const pitch of pitches) if (!view.discVisible(p, r, yaw, pitch)) return false;
  }
  return true;
}

const pa: V3 = { x: 0, y: 0, z: 0 };
const pb: V3 = { x: 0, y: 0, z: 0 };

/** كم ثانية تُخفي إحدى الثمرتين كلمةَ الأخرى أثناء طيرانهما معاً. الكلمة تشغل وسط الثمرة. */
export function wordHidden(view: View, a: Arc, ra: number, ta0: number, b: Arc, rb: number, tb0: number): number {
  const from = Math.max(ta0, tb0);
  const to = Math.min(ta0 + a.T, tb0 + b.T);
  const step = 0.06;
  let hidden = 0;
  for (let t = from; t <= to; t += step) {
    const qa = view.project(arcAt(a, t - ta0, pa));
    const qb = view.project(arcAt(b, t - tb0, pb));
    const sa = ra * growth(t - ta0, a.T) * qa.perMeter;
    const sb = rb * growth(t - tb0, b.T) * qb.perMeter;
    const [near, far] = qa.depth < qb.depth ? [sa, sb] : [sb, sa];
    const dx = ((qa.x - qb.x) * view.aspect) / (near + far * 0.72);
    const dy = (qa.y - qb.y) / (near + far * 0.4);
    if (dx * dx + dy * dy < 1) hidden += step;
  }
  return hidden;
}
