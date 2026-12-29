// مواضع عناصر الواجهة بالبكسل. حساب مجرد تستعمله الواجهة، ويستعمله مدير الرمي ليُبقي الثمار بعيدة عنها.
import { clamp } from '../core/math';
import type { Rect } from '../core/view';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Insets {
  t: number;
  r: number;
  b: number;
  l: number;
}
export interface HudLayout {
  bar: Box;
  points: Box; // اللسان الأيمن
  time: Box; // اللسان الأيسر
  pause: Box;
  ends: number; // عرض كل طرف من طرفي الشريط: المحاولات فوق النقاط، والتقدم فوق الوقت
  font: number; // خط السؤال
  tabFont: number;
  small: number;
}

export const NO_INSETS: Insets = { t: 0, r: 0, b: 0, l: 0 };

export function hudLayout(w: number, h: number, lines = 1, safe: Insets = NO_INSETS): HudLayout {
  const one = Math.max(36, h * 0.1);
  const barH = lines > 1 ? one * 1.45 : one;
  const top = Math.max(safe.t + 4, clamp((h - 420) * 0.093, 5, 0.057 * h));
  const pauseSize = clamp(h * 0.075, 40, 64);
  const side = Math.max(safe.l, safe.r, 6) + pauseSize + 8;
  const barW = Math.min(w - side * 2, w * (w / h < 1.6 ? 0.86 : 0.735));
  const bar = { x: (w - barW) / 2, y: top, w: barW, h: barH };
  const tabH = Math.max(24, h * 0.059);
  const tabW = clamp(Math.max(w * 0.112, tabH * 3.2), 96, 240);
  const inset = Math.max(16, w * 0.021);
  return {
    bar,
    points: { x: bar.x + bar.w - inset - tabW, y: bar.y + bar.h, w: tabW, h: tabH },
    time: { x: bar.x + inset, y: bar.y + bar.h, w: tabW, h: tabH },
    pause: { x: Math.max(safe.l, 6), y: Math.max(safe.t + 4, bar.y + (one - pauseSize) / 2), w: pauseSize, h: pauseSize },
    ends: clamp(barW * 0.125, 76, 210), // أقله يتسع لعبارة «السؤال 2 من 3» على أصغر هاتف
    font: lines > 1 ? one * 0.43 : one * 0.5,
    tabFont: Math.min(tabH * 0.58, (tabW - tabH) / 4.2), // يتسع اللسان لكلمة «النقاط» ورقمين
    small: Math.max(10.5, one * 0.22),
  };
}

/** المستطيلات التي لا يجوز أن تمر الثمار خلفها، بنسب الشاشة. */
export function hudRects(l: HudLayout, w: number, h: number): { bar: Rect; tabs: Rect[] } {
  const rect = (b: Box): Rect => ({ l: b.x / w, t: b.y / h, r: (b.x + b.w) / w, b: (b.y + b.h) / h });
  return { bar: { ...rect(l.bar), t: 0 }, tabs: [rect(l.points), rect(l.time)] };
}
