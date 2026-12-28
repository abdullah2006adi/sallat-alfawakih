// حسابات الصوت التي لا تحتاج متصفحاً.

export interface LoopMeta {
  period: number; // طول الدورة بالثانية
  pad: number; // زيادة من الدورة نفسها قبلها وبعدها
  gain: number;
  rms: number; // قوة الحلقة بعد الكسب
}

/** تنويع عشوائي لا يساوي الذي قبله. */
export function pick(n: number, last = -1, r = Math.random()): number {
  if (n < 2) return 0;
  if (last < 0) return Math.floor(r * n);
  const i = Math.floor(r * (n - 1));
  return i >= last ? i + 1 : i;
}

/** حالة السلة: فارغة ثم نصف ثم ممتلئة. ثمرتان أو ثلاث تغطي القاع، فالانتقال الأول مبكر. */
export function stepOf(amount: number, steps: number): number {
  return Math.min(steps - 1, Math.floor(Math.sqrt(Math.min(1, Math.max(0, amount))) * steps));
}

/** موضع نبضة المزامنة بالثانية. المتصفحات تختلف في الصمت الذي تتركه في أول MP3، فيُقاس ولا يُفترض. */
export function markerAt(data: Float32Array, rate: number): number {
  const n = Math.min(data.length, Math.round(0.2 * rate));
  let max = 0;
  for (let i = 0; i < n; i++) max = Math.max(max, Math.abs(data[i]));
  let i = 0;
  while (i < n && Math.abs(data[i]) < max / 2) i++;
  return i / rate;
}

/** حدود التكرار والكسب. الملف البديل يُعرف باختلاف طوله، فيُكرَّر كله وتُضبط قوته على قوة الأصل. */
export function loopOf(data: Float32Array, rate: number, m: LoopMeta): { start: number; end: number; gain: number } {
  const length = data.length / rate;
  if (Math.abs(length - m.period - 2 * m.pad) < 0.2) return { start: m.pad, end: m.pad + m.period, gain: m.gain };
  let sum = 0;
  for (const v of data) sum += v * v;
  return { start: 0, end: length, gain: sum > 0 ? m.rms / Math.sqrt(sum / data.length) : 0 };
}

/** يمزج آخر الحلقة بما قبل أولها، وهما الصوت نفسه، فتتصل الموجة ولا يبقى فرق من ضوضاء الضغط. */
export function seal(data: Float32Array, start: number, end: number): void {
  const n = Math.min(start, 2048);
  for (let i = 0; i < n; i++) {
    const k = (i + 1) / n;
    data[end - n + i] = data[end - n + i] * (1 - k) + data[start - n + i] * k;
  }
}
