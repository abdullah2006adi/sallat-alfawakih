// قراءة أسئلة الدرس والتحقق من سلامتها، ثم تمريرها على فحص النصوص الشرعية.
import { LEVELS, ROUND, type Level } from '../config';
import { checkQuestions, plain, type SacredRejection } from './sacred';

export interface Question {
  id: number; // ترتيب السؤال في رسالة الدرس
  text: string;
  correct: string[];
  wrong: string[];
  sacred?: boolean;
}

/** سؤال كما يُكتب في شاشة التعديل أو في إكسل، قبل فحصه. */
export type Draft = Omit<Question, 'id'>;

export interface RejectedQuestion {
  index: number;
  text: string;
  reason: 'sacred' | 'invalid';
  message: string;
  details?: SacredRejection['hits'];
}

export interface LessonSet {
  questions: Question[];
  rejected: RejectedQuestion[];
  level: Level | null; // null: يختاره اللاعب
  seconds: number | null; // null: يُحسب تلقائياً
  error: string | null; // رسالة عربية تمنع البدء
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const tidy = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : typeof v === 'number' ? String(v) : '');

function answers(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of v) {
    const s = tidy(x);
    if (!s) continue;
    const key = plain(s) || s;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/** أسئلة الرسالة كما كُتبت، ولو كانت ناقصة. */
export function draftsOf(data: unknown): Draft[] {
  if (!isObj(data) || !Array.isArray(data.questions)) return [];
  return data.questions.filter(isObj).map((q) => ({
    text: typeof q.text === 'string' ? q.text.trim() : '',
    correct: answers(q.correct) ?? [],
    wrong: answers(q.wrong) ?? [],
    ...(typeof q.sacred === 'boolean' ? { sacred: q.sacred } : {}),
  }));
}

export function parseLesson(data: unknown): LessonSet {
  const out: LessonSet = { questions: [], rejected: [], level: null, seconds: null, error: null };
  if (!isObj(data)) return { ...out, error: 'لم تصل أسئلة صالحة من الدرس.' };
  if (typeof data.level === 'string' && data.level in LEVELS) out.level = data.level as Level;
  if (typeof data.seconds === 'number' && Number.isFinite(data.seconds) && data.seconds >= 10) out.seconds = Math.round(data.seconds);
  if (!Array.isArray(data.questions) || data.questions.length === 0) return { ...out, error: 'لا توجد أسئلة في هذا الهدف.' };

  const valid: Question[] = [];
  data.questions.forEach((raw: unknown, index: number) => {
    const bad = (message: string) => out.rejected.push({ index, text: isObj(raw) ? tidy(raw.text) : '', reason: 'invalid', message });
    if (!isObj(raw)) return bad('السؤال تالف.');
    // نص السؤال يُعرض كما ورد حرفياً، فلا يُهذَّب منه إلا المسافات في طرفيه
    const text = typeof raw.text === 'string' ? raw.text.trim() : '';
    if (!text) return bad('نص السؤال ناقص.');
    const correct = answers(raw.correct);
    const wrong = answers(raw.wrong);
    if (!correct || correct.length === 0) return bad('السؤال بلا إجابات صحيحة.');
    if (!wrong || wrong.length === 0) return bad('السؤال بلا إجابات خاطئة، فلا يصلح للتصنيف.');
    const keys = new Set(correct.map(plain));
    if (wrong.some((x) => keys.has(plain(x)))) return bad('إجابة واحدة مكتوبة مع الصحيح ومع الخاطئ.');
    valid.push({ id: index, text, correct, wrong, sacred: typeof raw.sacred === 'boolean' ? raw.sacred : undefined });
  });

  const { accepted, rejected } = checkQuestions(valid);
  out.questions = accepted;
  for (const r of rejected) {
    out.rejected.push({ index: valid[r.index].id, text: r.text, reason: 'sacred', message: 'في إجاباته نص شرعي لا يصح رميه، فيُعاد إلى المنصة لتستعمل له لعبة أخرى.', details: r.hits });
  }
  out.rejected.sort((a, b) => a.index - b.index);
  if (!out.questions.length) {
    out.error = out.rejected.some((r) => r.reason === 'sacred')
      ? 'أسئلة هذا الهدف فيها نصوص شرعية لا يصح رميها، فتناسبها لعبة أخرى.'
      : 'أسئلة هذا الهدف ناقصة أو تالفة.';
  }
  return out;
}

export function roundSeconds(questions: Question[], level: Level, override: number | null): number {
  if (override) return override;
  const total = questions.reduce((n, q) => n + q.correct.length, 0);
  return Math.round(questions.length * ROUND.readSecondsPerQuestion + total * LEVELS[level].secondsPerCorrect);
}

/** الدرجة من 5 مقربة إلى أقرب نصف كما في مثال الرسالة، ولا تبلغ 5 كاملة إلا بجمع كل الإجابات. */
export function scoreOf(collected: number, total: number): { score: number; exact: number } {
  if (total <= 0) return { score: 0, exact: 0 };
  const exact = (collected / total) * ROUND.outOf;
  let score = Math.round(exact / ROUND.scoreStep) * ROUND.scoreStep;
  if (collected < total) score = Math.min(score, ROUND.outOf - ROUND.scoreStep);
  if (collected > 0) score = Math.max(score, ROUND.scoreStep);
  return { score, exact: Math.round(exact * 100) / 100 };
}

// أسئلة الملف المرجعي، للتجربة فقط
export const SAMPLE_LESSON = {
  type: 'start',
  level: null,
  seconds: null,
  questions: [
    { text: 'أيٌّ مما يأتي من أركان الإسلام؟', correct: ['الشهادتان', 'الصلاة', 'الزكاة', 'الصيام', 'الحج'], wrong: ['السفر', 'التجارة', 'الرياضة', 'الزراعة'] },
    { text: 'أيٌّ مما يأتي من الصلوات الخمس المفروضة؟', correct: ['الفجر', 'الظهر', 'العصر', 'المغرب', 'العشاء'], wrong: ['الضحى', 'التراويح', 'الاستخارة'] },
    { text: 'أيٌّ مما يأتي من أعمال الحج؟', correct: ['الطواف', 'السعي', 'الوقوف بعرفة', 'رمي الجمرات'], wrong: ['الاعتكاف', 'صلاة التراويح', 'زكاة الفطر'] },
  ],
};
