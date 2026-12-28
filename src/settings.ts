// خيارات اللاعب. تُحفظ في المتصفح إن سمح، والدرس المعزول لا يسمح فتبقى لهذه الجلسة.
import type { Level } from './config';

export interface Settings {
  sfx: number;
  ambience: number;
  rhythm: number;
  rhythmOn: boolean;
  quality: 'auto' | 0 | 1 | 2;
  calm: boolean;
  vibrate: boolean;
  seen: boolean; // شاهد الشرح
  level: Level;
}

const KEY = 'fruit-basket';
const base = (): Settings => ({
  sfx: 0.9,
  ambience: 0.7,
  rhythm: 0.6,
  rhythmOn: true,
  quality: 'auto',
  calm: matchMedia('(prefers-reduced-motion: reduce)').matches,
  vibrate: true,
  seen: false,
  level: 'medium',
});

export function loadSettings(): Settings {
  const s = base();
  try {
    const old: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (typeof old !== 'object' || !old) return s;
    for (const k of Object.keys(s) as (keyof Settings)[]) {
      const v = (old as Record<string, unknown>)[k];
      if (typeof v === typeof s[k] || (k === 'quality' && [0, 1, 2].includes(v as number))) (s as unknown as Record<string, unknown>)[k] = v;
    }
  } catch {
    // التخزين ممنوع أو تالف
  }
  return s;
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // إطار معزول: تبقى الخيارات في الذاكرة
  }
}
