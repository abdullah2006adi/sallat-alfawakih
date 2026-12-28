import { describe, expect, it } from 'vitest';
import { fromPlatform, trusted } from '../src/bridge/bridge';
import { parseLesson } from '../src/core/questions';

describe('مصدر الرسائل', () => {
  it('لا يُقبل إلا من النافذة الأم', () => {
    expect(trusted('https://abdullah2006adi.github.io', false)).toBe(false);
    expect(trusted('null', false)).toBe(false);
  });
  it('النطاق المسجل مقبول، وما يشبهه مرفوض', () => {
    expect(trusted('https://abdullah2006adi.github.io', true)).toBe(true);
    for (const bad of ['https://abdullah2006adi.github.io.example.com', 'http://abdullah2006adi.github.io', 'https://example.com', 'http://localhost.example.com', 'http://localhost:80a', '']) {
      expect(trusted(bad, true), bad).toBe(false);
    }
  });
  it('التجربة المحلية مقبولة على أي منفذ', () => {
    expect(trusted('http://localhost:5199', true)).toBe(true);
    expect(trusted('http://127.0.0.1:8080', true)).toBe(true);
  });
  it('الدرس المعزول مقبول ما دام هو النافذة الأم، ويمكن منعه', () => {
    expect(trusted('null', true)).toBe(true);
    expect(trusted('null', true, [], false)).toBe(false);
  });
});

describe('صيغة ألعاب المنصة', () => {
  const cfg = { bins: ['من أركان الإسلام', 'ليس من أركان الإسلام'], items: [{ t: 'الصلاة', b: 0 }, { t: 'الزكاة', b: 0 }, { t: 'السفر', b: 1 }], good: 0 };
  it('سلة الصواب المحددة تصير سؤالاً واحداً', () => {
    const set = parseLesson(fromPlatform(cfg));
    expect(set.error).toBeNull();
    expect(set.questions).toHaveLength(1);
    expect(set.questions[0]).toMatchObject({ text: 'من أركان الإسلام', correct: ['الصلاة', 'الزكاة'], wrong: ['السفر'] });
  });
  it('بلا سلة صواب: سؤال لكل تصنيف', () => {
    const { good, ...rest } = cfg;
    void good;
    expect(parseLesson(fromPlatform(rest)).questions.map((q) => q.correct)).toEqual([['الصلاة', 'الزكاة'], ['السفر']]);
  });
  it('الصيغة الناقصة لا تُسقط اللعبة', () => {
    for (const x of [{}, { bins: [] }, { bins: [1], items: [null, 3, { b: 0 }] }, { bins: ['س'], items: [{ t: 5, b: 0 }] }]) expect(parseLesson(fromPlatform(x)).error).toBeTruthy();
  });
});
