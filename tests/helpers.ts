// أدوات مشتركة بين ملفات الاختبار.
import type { Level } from '../src/config';
import { parseLesson, SAMPLE_LESSON } from '../src/core/questions';
import { Sim } from '../src/core/sim';
import { View } from '../src/core/view';
import { hudLayout, hudRects, NO_INSETS, type Insets } from '../src/ui/layout';

export const QUESTIONS = parseLesson(SAMPLE_LESSON).questions;
export const TOTAL = 14;
export const LEVEL_IDS: Level[] = ['easy', 'medium', 'hard'];

const NOTCH: Insets = { t: 0, r: 59, b: 21, l: 59 };
interface Screen {
  width: number;
  height: number;
  touch: boolean;
  safe?: Insets;
}

export const SCREENS: Record<string, Screen> = {
  'حاسوب 1920×1080': { width: 1920, height: 1080, touch: false },
  'حاسوب 1366×768': { width: 1366, height: 768, touch: false },
  'حاسوب 1440×900': { width: 1440, height: 900, touch: false },
  'شاشة عريضة 2560×1080': { width: 2560, height: 1080, touch: false },
  'آيفون SE': { width: 667, height: 375, touch: true },
  'آيفون 15': { width: 852, height: 393, touch: true, safe: NOTCH },
  'آيفون 15 برو ماكس': { width: 932, height: 430, touch: true, safe: NOTCH },
  'آيفون بشريط المتصفح': { width: 734, height: 331, touch: true },
  'أندرويد 20:9': { width: 915, height: 412, touch: true },
  'أندرويد 16:9': { width: 640, height: 360, touch: true },
  'آيباد 4:3': { width: 1024, height: 768, touch: true },
  'آيباد برو 11': { width: 1194, height: 834, touch: true },
  'إطار داخل الدرس': { width: 780, height: 440, touch: true },
};

/** منظر الشاشة بخانة السؤال الفعلية كما تحسبها الواجهة. */
export function viewOf(name: string, lines = 1): View {
  const s = SCREENS[name];
  return new View({ ...s, ...hudRects(hudLayout(s.width, s.height, lines, s.safe ?? NO_INSETS), s.width, s.height) });
}
export const desk = () => viewOf('حاسوب 1920×1080');
export const phone = () => viewOf('آيفون 15');
export const game = (level: Level, seed: number, view = desk(), seconds?: number) => new Sim({ questions: QUESTIONS, level, view, seed, seconds });
