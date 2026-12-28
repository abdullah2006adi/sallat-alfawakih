import { describe, expect, it } from 'vitest';
import { checkQuestions, plain, sacredReason } from '../src/core/sacred';
import { parseLesson, SAMPLE_LESSON } from '../src/core/questions';

/** يضيف حركة بعد كل حرف، ليثبت أن الفحص لا يتأثر بالتشكيل. */
const vowel = (s: string) => [...s].map((c) => (/[\u0621-\u064A]/.test(c) ? c + '\u064E' : c)).join('');

const BLOCKED: [string, string][] = [
  ['quran', '﴿إياك نعبد وإياك نستعين﴾'],
  ['quran', 'إياك نعبد وإياك نستعين'],
  ['quran', 'مالك يوم الدين'],
  ['quran', 'إنا أعطيناك الكوثر'],
  ['quran', 'وبالوالدين إحسانا'],
  ['quran', 'فاستبقوا الخيرات'],
  ['quran', 'كتب عليكم الصيام'],
  ['hadith', 'إنما الأعمال بالنيات'],
  ['hadith', 'الدين النصيحة'],
  ['hadith', 'الطهور شطر الإيمان'],
  ['hadith', 'رواه البخاري'],
  ['hadith', 'متفق عليه'],
  ['hadith', 'قال رسول الله'],
  ['hadith', '«تبسمك في وجه أخيك لك صدقة»'],
  ['name', 'الله'],
  ['name', 'عبدالله'],
  ['name', 'عبد الله'],
  ['name', 'بالله'],
  ['name', 'والله'],
  ['name', 'لله'],
  ['name', 'الإيمان بالله'],
  ['name', 'رسول الله'],
  ['name', 'الرحمن'],
  ['name', 'عبدالرحمن'],
  ['name', 'عبد الرحمن'],
  ['name', 'الرزاق'],
  ['name', 'الغفور'],
  ['name', 'عبد الكريم'],
  ['name', 'يا كريم'],
  ['name', 'اللهم'],
  ['name', 'العدل'],
  ['name', 'السلام'],
  ['name', 'الملك'],
  ['name', 'رب العالمين'],
  ['dhikr', 'سبحانك'],
  ['dhikr', 'لا حول ولا قوة'],
  ['dhikr', 'أستغفرك'.replace('ك', '')],
  ['dhikr', 'السلام عليكم'],
  ['dhikr', 'رب اغفر لي'],
  ['dhikr', 'ربنا آتنا في الدنيا حسنة'],
  ['dhikr', 'آمين'],
  ['dhikr', 'حي على الصلاة'],
  ['salawat', 'عليه السلام'],
  ['salawat', 'عليه الصلاة والسلام'],
  ['salawat', 'محمد ﷺ'],
  ['salawat', 'صلوات ربي وسلامه عليه'],
];

const ALLOWED = [
  ...SAMPLE_LESSON.questions.flatMap((q) => [...q.correct, ...q.wrong]),
  'الزكاة', 'التفاح', 'الصدق', 'الأمانة', 'بر الوالدين', 'الوضوء', 'التيمم', 'غسل اليدين', 'القرآن الكريم', 'اليوم الآخر',
  'الملائكة', 'الكتب', 'الرسل', 'القدر', 'الجنة', 'النار', 'اللهو', 'اللعب', 'الكذب', 'الغيبة', 'المسجد الحرام', 'مكة', 'المدينة',
  'أبو بكر الصديق', 'عمر بن الخطاب', 'عثمان بن عفان', 'خديجة', 'بلال بن رباح', 'صلاة الجمعة', 'صلاة العيد', 'السلام على الناس',
  'التسليم', 'تكبيرة الإحرام', 'الركوع', 'السجود', 'العمل الصالح', 'حليمة السعدية', 'الحديقة', 'شجرة', '12', 'ثلاث مرات', 'الأول من المحرم',
  'الهاتف', 'البيت', 'اللغة العربية', 'الربيع', 'التراب', 'المالكي', 'صلة الرحم', 'العبادة', 'العبد', 'جبريل', 'كلمة', 'هلال رمضان', 'طلال',
];

describe('فحص النصوص الشرعية', () => {
  for (const [kind, s] of BLOCKED) {
    it(`يمنع: ${s}`, () => {
      expect(sacredReason(s)?.kind).toBe(kind);
      expect(sacredReason(vowel(s)), 'مع التشكيل').not.toBeNull();
      expect(sacredReason(plain(s) === s ? s : s.replace(/[أإآ]/g, 'ا')), 'بلا همزات').not.toBeNull();
    });
  }
  for (const s of ALLOWED) {
    it(`يسمح: ${s}`, () => {
      expect(sacredReason(s)).toBeNull();
      expect(sacredReason(vowel(s))).toBeNull();
    });
  }

  it('الألفاظ المشتركة يجيزها المعلم بعد المراجعة، ولا يجيز بها غيرها', () => {
    expect(sacredReason('العدل', true)).toBeNull();
    expect(sacredReason('السلام', true)).toBeNull();
    expect(sacredReason('الرحمن', true)).not.toBeNull();
    expect(sacredReason('عبدالله', true)).not.toBeNull();
  });

  it('يستبعد السؤال كله ولا يغيّر نصه ولا إجاباته', () => {
    const q1 = { text: 'من أركان الإيمان؟', correct: ['الإيمان بالله', 'الإيمان بالملائكة'], wrong: ['السفر'] };
    const q2 = { text: 'من أركان الإسلام؟', correct: ['الصلاة'], wrong: ['السفر'] };
    const q3 = { text: 'سؤال راجعه المعلم', correct: ['كلمة'], wrong: ['أخرى'], sacred: true };
    const copy = JSON.stringify([q1, q2, q3]);
    const r = checkQuestions([q1, q2, q3]);
    expect(JSON.stringify([q1, q2, q3])).toBe(copy);
    expect(r.accepted).toEqual([q2]);
    expect(r.rejected.map((x) => x.index)).toEqual([0, 2]);
    expect(r.rejected[0].hits[0].answer).toBe('الإيمان بالله');
    expect(r.rejected[1].hits[0].kind).toBe('manual');
  });

  it('النص الشرعي في السؤال نفسه مسموح، لأنه لا يُرمى', () => {
    const r = checkQuestions([{ text: 'أكمل ما يناسب معنى ﴿وأقيموا الصلاة﴾', correct: ['الركوع'], wrong: ['السفر'] }]);
    expect(r.accepted).toHaveLength(1);
  });
});

describe('قراءة رسالة الدرس', () => {
  it('الأسئلة السليمة', () => {
    const r = parseLesson(SAMPLE_LESSON);
    expect(r.error).toBeNull();
    expect(r.questions).toHaveLength(3);
    expect(r.rejected).toHaveLength(0);
  });
  it('بيانات فارغة أو تالفة تعطي رسالة ولا تنهار', () => {
    for (const bad of [null, undefined, 5, 'x', [], {}, { questions: null }, { questions: [] }, { questions: 'x' }]) {
      const r = parseLesson(bad);
      expect(r.error, JSON.stringify(bad)).toBeTruthy();
      expect(r.questions).toHaveLength(0);
    }
  });
  it('السؤال الناقص يُستبعد وحده', () => {
    const r = parseLesson({
      level: 'خطأ',
      seconds: -4,
      questions: [null, 7, {}, { text: 'س' }, { text: 'س', correct: [], wrong: ['ا'] }, { text: 'س', correct: ['ا'] }, { text: 'س', correct: ['ا', 'ب'], wrong: ['أ'] }, SAMPLE_LESSON.questions[0]],
    });
    expect(r.error).toBeNull();
    expect(r.level).toBeNull();
    expect(r.seconds).toBeNull();
    expect(r.questions).toHaveLength(1);
    expect(r.questions[0].id).toBe(7);
    expect(r.rejected.map((x) => x.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
  it('الإجابة المكررة تُحسب مرة واحدة', () => {
    const r = parseLesson({ questions: [{ text: 'س', correct: ['الصلاة', 'الصَّلاة', ' الصلاة '], wrong: ['السفر', 'السفر'] }] });
    expect(r.questions[0].correct).toEqual(['الصلاة']);
    expect(r.questions[0].wrong).toEqual(['السفر']);
  });
  it('إذا كانت كل الأسئلة غير مناسبة فلا تبدأ اللعبة', () => {
    const r = parseLesson({ questions: [{ text: 'س', correct: ['عبدالله'], wrong: ['زيد'] }] });
    expect(r.questions).toHaveLength(0);
    expect(r.error).toContain('نصوص شرعية');
    expect(r.rejected[0].reason).toBe('sacred');
  });
  it('نص السؤال يبقى كما ورد حرفياً', () => {
    const text = 'قال تعالى: ﴿وَأَقِيمُوا  الصَّلَاةَ﴾ ما المقصود؟';
    const r = parseLesson({ questions: [{ text, correct: ['الركوع'], wrong: ['السفر'] }] });
    expect(r.questions[0].text).toBe(text);
  });
});
