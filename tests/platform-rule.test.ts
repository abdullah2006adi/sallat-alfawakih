import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as game from '../src/core/sacred';

// النسخة المكتوبة في الملف المسلَّم للمنصة، تُقرأ منه وتُشغَّل كما هي
const md = readFileSync(new URL('../PLATFORM_RULE.md', import.meta.url), 'utf8').replace(/\r/g, '');
const code = /## الدالة[\s\S]*?```js\n([\s\S]*?)\n```/.exec(md)?.[1] ?? '';
const platform = (await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)) as typeof game;

const SAMPLES = [
  '﴿إياك نعبد﴾', 'مالك يوم الدين', 'إنما الأعمال بالنيات', 'رواه مسلم', 'الله', 'عَبْدُ اللَّهِ', 'بالله', 'الرحمن', 'عبد الكريم', 'العدل', 'سبحان الله', 'أستغفر', 'آمين', 'أمين',
  'محمد ﷺ', 'عليه السلام', 'رب اغفر لي', 'الصلاة', 'الزكاة', 'السفر', 'صلة الرحم', 'الملائكة', 'اللهو', 'القرآن الكريم', '12', '',
];

describe('نسخة المنصة من دالة الفحص', () => {
  it('جافاسكربت خالص بلا أنواع ولا استيراد', () => {
    expect(code).toContain('export function checkQuestions(');
    expect(code).not.toMatch(/^import |\binterface\b|: string\b|: boolean\b| as const/m);
  });
  it('تحكم كما تحكم اللعبة', () => {
    for (const s of SAMPLES) {
      expect(platform.sacredReason(s), s).toEqual(game.sacredReason(s));
      expect(platform.sacredReason(s, true), s).toEqual(game.sacredReason(s, true));
      expect(platform.plain(s)).toBe(game.plain(s));
    }
    const set = SAMPLES.map((s, i) => ({ text: `سؤال ${i}`, correct: [s || 'كلمة'], wrong: ['السفر'], sacred: i % 9 === 0 ? true : undefined }));
    expect(platform.checkQuestions(set)).toEqual(game.checkQuestions(set));
  });
});
