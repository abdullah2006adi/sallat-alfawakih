// فحص النصوص الشرعية: يمنع كتابة آية أو حديث أو اسم من أسماء الله أو ذكر على ثمرة تُرمى.
// الملف مستقل بلا أي استيراد، لأن نسخة JavaScript منه تُولَّد داخل PLATFORM_RULE.md لتُضاف إلى المنصة.

export interface SacredQuestion {
  text: string;
  correct: string[];
  wrong: string[];
  /** true: راجعه المعلم ووجد فيه نصاً شرعياً، فيُستبعد. false: راجعه وتأكد أن الألفاظ المشتركة فيه (كالعدل والسلام) ليست أسماء لله. */
  sacred?: boolean;
}
export type SacredKind = 'quran' | 'hadith' | 'name' | 'dhikr' | 'salawat' | 'manual';
export interface SacredHit {
  kind: SacredKind;
  why: string;
}
export interface SacredRejection {
  index: number;
  text: string;
  hits: (SacredHit & { answer: string; list: 'correct' | 'wrong' | 'question' })[];
}
export interface SacredReport<Q> {
  accepted: Q[];
  rejected: SacredRejection[];
}

// علامات التشكيل والضبط والتطويل والمحارف الخفية
const MARKS = /[\u0610-\u061A\u0640\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED\u08D3-\u08FF\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

/** إزالة التشكيل مع إبقاء الهمزات كما هي. */
function bare(s: string): string {
  return s.normalize('NFKC').replace(MARKS, '').replace(/\s+/g, ' ').trim();
}

/** إزالة التشكيل وتوحيد الهمزات والياء، وحذف الترقيم. */
export function plain(s: string): string {
  return bare(s)
    .replace(/[أإآٱٲٳ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/[ئىیے]/g, 'ي')
    .replace(/[کڪ]/g, 'ك')
    .replace(/ء/g, '')
    .replace(/[^\u0621-\u064A0-9]+/g, ' ')
    .trim();
}

// أسماء لا تكاد تُستعمل لغير الله: تُمنع أينما وردت في الإجابة
const NAMES_ONLY =
  'رحمن رحيم قدوس مهيمن جبار متكبر خالق خلاق باري غفار قهار قاهر وهاب رزاق رازق فتاح عليم سميع غفور شكور قيوم صمد محيي مميت مقتدر قدير متعالي متعال تواب رووف روف بديع منان رب'.split(' ');
// ألفاظ مشتركة: تُمنع إذا كانت هي الإجابة كلها، أو سبقتها «عبد» أو «يا». ويمكن للمعلم إجازتها بعد المراجعة
const NAMES_SHARED =
  ('ملك سلام مومن عزيز مصور قابض باسط خافض رافع معز مذل بصير حكم عدل لطيف خبير حليم عظيم علي كبير حفيظ مقيت حسيب جليل كريم رقيب مجيب واسع حكيم ودود مجيد باعث شهيد حق وكيل قوي متين ولي حميد محصي مبدي معيد حي واجد ماجد واحد احد قادر مقدم موخر اول اخر ظاهر باطن والي بر منتقم عفو مقسط جامع غني مغني معطي مانع ضار نافع نور هادي باقي وارث رشيد صبور ' +
    'قريب اعلي اكرم مولي نصير شافي حيي ستير ستار محيط').split(' ');

const PRE = '(?:[وف])?(?:[بك])?'; // حروف العطف والجر المتصلة
const onlyRe = new RegExp(`^${PRE}(?:ال|لل)(?:${NAMES_ONLY.join('|')})$`);
const anyRe = new RegExp(`^${PRE}(?:ال|لل)(?:${NAMES_ONLY.concat(NAMES_SHARED).join('|')})$`);
const abdRe = new RegExp(`^${PRE}ل?عبد(?:ال)(?:${NAMES_ONLY.concat(NAMES_SHARED).join('|')})$`);
const calledRe = new RegExp(`(?:^| )يا (?:ال)?(?:${NAMES_ONLY.concat(NAMES_SHARED).join('|')})(?: |$)`);

const w = (body: string) => new RegExp(`(?:^| )(?:${body})(?: |$)`); // عبارة بحدود كلمات كاملة

const NAME_PHRASES = w('ذ[ويا] الجلال|مالك الملك|ارحم الراحمين|احكم الحاكمين|احسن الخالقين|خير الرازقين|علام الغيوب|فاطر السماوات|فاطر السموات|رب العالمين|رب العزة|رب العرش|رب السماوات|رب السموات|رب الناس|رب الفلق');
const SALAWAT = w('علي(?:ه|هم|هما|ها) (?:افضل )?(?:الصلاة|السلام)|صل(?:ي|وا)? (?:و?سلم )?علي(?:ه)? (?:محمد|النبي|نبينا|سيدنا|الحبيب|اله).*|صلوات ربي.*|صلعم');
const DHIKR = [
  w('استغفر|نستغفر|سبحان|سبحانه|سبحانك|لبيك|حسبي|حسبنا|غفرانك|تباركت|و?تعالي'),
  w('[او]?(?:ا|ن)عوذ ب.*'),
  w('لا (?:حول|اله).*'),
  w('عز وجل|جل جلاله|جل وعلا|جل شانه|جل في علاه|تبارك وتعالي'),
  w('السلام عليكم.*|و?عليكم السلام.*'),
  w('حي علي (?:الصلاة|الفلاح)|قد قامت الصلاة|الصلاة خير من النوم'),
  w('ربنا|ربي|ربك|ربكم|و?ربنا ولك الحمد'),
  w('رب (?:اغفر|اشرح|زدني|ارحم|هب|اجعل|اوزعني|ارني|لا|اني|انزلني|ادخلني|انصرني|احكم|نجني|ابن|بما|اعني|يسر).*'),
  w('يا (?:رب|الهي|ارحم|ذا الجلال|مقلب القلوب).*'),
];
const HADITH = [
  w('(?:قال|قول|عن|سمعت) (?:رسول|النبي|نبينا).*'),
  w('(?:رواه|اخرجه|خرجه|رواية) (?:الامام )?(?:ال)?(?:بخاري|مسلم|ترمذي|نسايي|ابو داود|ابي داود|ابن ماجه|ابن ماجة|احمد|مالك|شيخان|دارمي|بيهقي|طبراني|حاكم|ابن حبان).*'),
  w('متفق عليه'),
  w('عن (?:ابي|ابن|انس|عايشة|عمر|عثمان|علي|جابر|معاذ|ام|عبادة|النعمان|حذيفة).* (?:قال|قالت|يقول|ان).*'),
];
// مطالع مشهورة تعين على الكشف، ولا تغني عن الخانة اليدوية sacred
const QURAN_KNOWN =
  'مالك يوم الدين|اياك نعبد|اهدنا الصراط|صراط الذين انعمت|انا اعطيناك الكوثر|الم نشرح لك|اقرا باسم|والعصر ان الانسان|لايلاف قريش|تبت يدا|اذا جا نصر|كتب عليكم الصيام|انما المومنون اخوة|وبالوالدين احسانا|فاستبقوا الخيرات|ان مع العسر يسرا|وتعاونوا علي البر|لا اكراه في الدين|كل نفس ذايقة|زدني علما|يا ايها الذين امنوا|يا ايها الناس|يا ايها النبي|لكم دينكم|واقيموا الصلاة|واتوا الزكاة|قل هو|ولا تقربوا الزن|خذ العفو|ادفع بالتي هي احسن|وقولوا للناس حسنا|لين شكرتم لازيدنكم|ادعوني استجب|واستعينوا بالصبر|فمن يعمل مثقال ذرة|ليس كمثله شي|لم يلد ولم يولد|كنتم خير امة|واعتصموا بحبل|ويل للمطففين|ويل لكل همزة|والضحي والليل|خذوا زينتكم'.split('|');
const HADITH_KNOWN =
  'انما الاعمال بالنيات|الدين النصيحة|الطهور شطر|لا يومن احدكم|من حسن اسلام المر|الحلال بين|لا ضرر ولا ضرار|المسلم اخو المسلم|المسلم من سلم|خيركم من تعلم|بني الاسلام علي خمس|الحيا شعبة|كلكم راع|تبسمك في وجه|الكلمة الطيبة صدقة|من غشنا|من غش فليس|من صام رمضان|يسروا ولا تعسروا|الراحمون يرحمهم|الدعا هو العبادة|اية المنافق ثلاث|من كان يومن|طلب العلم فريضة|انصر اخاك|لا يدخل الجنة|من سلك طريقا|اماطة الاذي عن الطريق|خير الناس انفعهم|سبعة يظلهم'.split('|');

/** يعيد سبب المنع إن كان في النص ما لا يصح رميه، وإلا فيعيد null. */
export function sacredReason(text: string, reviewed = false): SacredHit | null {
  const raw = String(text ?? '');
  // 1) علامات الرسم القرآني: الأقواس ﴿ ﴾، وعلامات الوقف، ورأس الآية، وهمزة الوصل
  if (/[\uFD3E\uFD3F\u06D6-\u06ED\u0671]/.test(raw)) return { kind: 'quran', why: 'فيه أقواس أو علامات قرآنية' };
  // 2) الرموز المركبة: ﷲ ﷺ ﷻ ﷽ وأخواتها
  if (/[\uFDFA\u0610\uFD40-\uFD4F]/.test(raw)) return { kind: 'salawat', why: 'فيه رمز الصلاة على النبي أو الترضي' };
  if (/[\uFDF2\uFDFB\uFDFD-\uFDFF\uFDCF]/.test(raw)) return { kind: 'name', why: 'فيه رمز لفظ الجلالة أو التعظيم' };

  const b = bare(raw);
  const p = plain(raw);
  if (!p) return null;
  const tokens = p.split(' ');

  // 3) آيات وأحاديث معروفة المطالع، قبل لفظ الجلالة ليكون السبب أدق
  if (/(?:^|\s)(?:قال|قوله|يقول)\s+(?:الله\s+)?(?:تعالى|سبحانه|عز وجل)/.test(b)) return { kind: 'quran', why: 'فيه «قال تعالى»' };
  const padded = ` ${p} `;
  if (QURAN_KNOWN.some((s) => padded.includes(` ${s}`))) return { kind: 'quran', why: 'يشبه آية معروفة' };
  if (HADITH_KNOWN.some((s) => padded.includes(` ${s}`))) return { kind: 'hadith', why: 'يشبه حديثاً معروفاً' };
  if (HADITH.some((r) => r.test(p))) return { kind: 'hadith', why: 'فيه صيغة رواية حديث' };
  // نص طويل بين علامتي تنصيص مزدوجتين يغلب أن يكون حديثاً أو أثراً
  const quoted = /[«“"]([^»”"]+)[»”"]/.exec(raw);
  if (quoted && plain(quoted[1]).split(' ').length >= 4) return { kind: 'hadith', why: 'فيه نص مقتبس بين علامتي تنصيص' };

  // 4) الصلاة على النبي، ثم لفظ الجلالة ولو داخل كلمة مركبة
  if (SALAWAT.test(p) || /صل[يى]? الله علي/.test(p) || /\(\s*ص\s*\)/.test(raw)) return { kind: 'salawat', why: 'فيه صيغة الصلاة على النبي' };
  if (tokens.some((t) => /الل[هة]$/.test(t) || /^[وف]?لله$/.test(t) || /اللهم$/.test(t))) return { kind: 'name', why: 'فيه لفظ الجلالة' };
  if (tokens.some((t) => new RegExp(`^${PRE}ل?(?:ال)?اله(?:نا|كم|ك|هم)?$`).test(t))) return { kind: 'name', why: 'فيه لفظ «إله»' };

  // 5) الأذكار والأدعية
  // «آمين» دعاء، و«أمين» صفة، فيُنظر هنا إلى النص قبل توحيد الهمزات
  if (/(?:^|\s)[آا]مين(?:\s|$)/.test(b)) return { kind: 'dhikr', why: 'فيه «آمين»' };
  if (DHIKR.some((r) => r.test(p))) return { kind: 'dhikr', why: 'فيه ذكر أو دعاء' };

  // 6) الأسماء الحسنى
  if (NAME_PHRASES.test(p) || tokens.some((t) => onlyRe.test(t))) return { kind: 'name', why: 'فيه اسم من أسماء الله الحسنى' };
  const abd = tokens.some((t, i) => abdRe.test(t) || (/^[وفبكل]*عبد$/.test(t) && i + 1 < tokens.length && anyRe.test(tokens[i + 1])));
  if (abd) return { kind: 'name', why: 'فيه اسم مضاف إلى اسم من أسماء الله، مثل «عبد الكريم»' };
  if (calledRe.test(p)) return { kind: 'name', why: 'فيه نداء باسم من أسماء الله' };
  if (!reviewed && tokens.every((t) => anyRe.test(t))) return { kind: 'name', why: 'لفظ مشترك قد يكون اسماً من أسماء الله الحسنى، ويحتاج مراجعة المعلم' };
  return null;
}

/** يفصل الأسئلة المناسبة عن غيرها. السؤال الذي في إحدى إجاباته نص شرعي يُستبعد كله، ولا تُحذف منه إجابة ولا يُغيَّر نصه. */
export function checkQuestions<Q extends SacredQuestion>(questions: Q[]): SacredReport<Q> {
  const accepted: Q[] = [];
  const rejected: SacredRejection[] = [];
  questions.forEach((q, index) => {
    const hits: SacredRejection['hits'] = [];
    if (q.sacred === true) hits.push({ kind: 'manual', why: 'علَّم المعلم هذا السؤال بأن فيه نصاً شرعياً', answer: '', list: 'question' });
    for (const list of ['correct', 'wrong'] as const) {
      for (const answer of q[list]) {
        const hit = sacredReason(answer, q.sacred === false);
        if (hit) hits.push({ ...hit, answer, list });
      }
    }
    if (hits.length) rejected.push({ index, text: q.text, hits });
    else accepted.push(q);
  });
  return { accepted, rejected };
}
