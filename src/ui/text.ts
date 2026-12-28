// صياغة الأعداد والأوقات، وقياس النص ليتسع له مكانه.

/** المعدود بحسب العدد: سؤال واحد، وسؤالان، و3 أسئلة، و11 سؤالاً. */
export function countOf(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  const r = n % 100;
  return r >= 3 && r <= 10 ? `${n} ${few}` : `${n} ${many}`;
}
export const questionsOf = (n: number) => countOf(n, 'سؤال واحد', 'سؤالان', 'أسئلة', 'سؤالاً');
export const secondsOf = (n: number) => countOf(n, 'ثانية واحدة', 'ثانيتان', 'ثوانٍ', 'ثانية');

export function clock(seconds: number, pad = true): string {
  const s = Math.max(0, Math.ceil(seconds - 1e-9));
  const m = Math.floor(s / 60);
  return `${pad ? String(m).padStart(2, '0') : m}:${String(s % 60).padStart(2, '0')}`;
}

/** النص القرآني بعلاماته يحتاج خطاً يحملها كلها، وإلا تبدلت الحروف وسط الكلمة. */
export const isQuranic = (text: string) => /[\u06D6-\u06ED\uFD3E\uFD3F\u0670\u08D3-\u08FF]/.test(text);
export const fontOf = (text: string) => (isQuranic(text) ? 'Amiri, Cairo, serif' : 'Cairo, Amiri, sans-serif');

let ctx: CanvasRenderingContext2D | null = null;
/** عرض النص عند خط مقاسه 1. */
export function widthOf(text: string, weight = 800): number {
  ctx ??= document.createElement('canvas').getContext('2d')!;
  ctx.font = `${weight} 100px ${fontOf(text)}`;
  return ctx.measureText(text).width / 100;
}

/**
 * عدد أسطر السؤال ومقاس خطه. سطر واحد ما دام مقروءاً، ثم سطران فأكثر. لا يُقتطع منه شيء.
 * one ارتفاع الشريط ذي السطر الواحد، وinner العرض المتاح للنص.
 */
export function fitQuestion(text: string, inner: (lines: number) => number, one: number): { lines: number; size: number } {
  const w = widthOf(text);
  const longest = Math.max(...text.split(/\s+/).map((x) => widthOf(x)));
  let best = { lines: 4, size: 0 };
  for (let lines = 1; lines <= 4; lines++) {
    const room = inner(lines);
    // الأسطر لا تمتلئ كلها، فيُترك لها هامش
    const size = Math.min(lines === 1 ? one * 0.5 : one * 0.42, (room * lines * (lines === 1 ? 1 : 0.86)) / w, room / longest);
    best = { lines, size };
    if (size >= Math.max(lines === 1 ? 15 : 13, one * (lines === 1 ? 0.36 : 0.31))) return best;
  }
  return best;
}
