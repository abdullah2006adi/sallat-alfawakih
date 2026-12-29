// كل أرقام اللعبة في هذا الملف وحده. الوحدات: متر، وثانية، ودرجة.

export type Level = 'easy' | 'medium' | 'hard';

export interface LevelConfig {
  name: string;
  extraAttempts: number; // المحاولات لكل سؤال = عدد الإجابات الصحيحة + هذا الرقم
  throwInterval: number; // الفاصل بين الرميات
  flightTime: number; // زمن طيران الثمرة
  maxAirborne: number; // أقصى عدد في الهواء
  correctRatio: number; // نسبة الصحيح بين الثمار
  spread: number; // اتساع مواضع الوصول: 1 = كامل المدى
  secondsPerCorrect: number; // الوقت المحسوب لكل إجابة صحيحة
}

export const LEVELS: Record<Level, LevelConfig> = {
  easy: { name: 'سهل', extraAttempts: 3, throwInterval: 2.0, flightTime: 2.0, maxAirborne: 2, correctRatio: 0.5, spread: 0.45, secondsPerCorrect: 9 },
  medium: { name: 'متوسط', extraAttempts: 2, throwInterval: 1.5, flightTime: 1.7, maxAirborne: 2, correctRatio: 0.45, spread: 0.72, secondsPerCorrect: 7 },
  hard: { name: 'صعب', extraAttempts: 1, throwInterval: 1.1, flightTime: 1.4, maxAirborne: 3, correctRatio: 0.4, spread: 1, secondsPerCorrect: 5.5 },
};

export const ROUND = {
  readSecondsPerQuestion: 4, // وقت قراءة كل سؤال، يضاف إلى وقت الجولة
  firstThrowDelay: 1.5, // من ظهور السؤال إلى أول رمية
  reviewSeconds: 2, // وقفة نهاية السؤال، والمؤقت فيها متوقف
  lastSeconds: 10, // متى يبدأ نبض المؤقت
  outOf: 5,
  scoreStep: 0.5, // تُقرَّب الدرجة إلى أقرب نصف، كما في مثال الرسالة
  countdown: 3,
};

// الكاميرا مطابقة للصورة 02-scene-clean (انظر Docs/ART_DIRECTION.md)
export const CAMERA = {
  height: 1.12,
  pitchDeg: -5.86,
  fovDeg: 50, // زاوية الرؤية الرأسية عند 16:9
  refAspect: 16 / 9,
  wideAspect: 2.25, // بعد هذا الاتساع يزيد المشهد عرضاً بدل أن يضيق ارتفاعاً
  // التفات الكاميرا مع السلة. يُضيَّق ما دامت الخلفية صورة واحدة
  yawDeg: 3.2,
  lean: 0.05, // ميل الكاميرا جانباً بالمتر عند أقصى التفات
  pitchUpDeg: 1.6,
  pitchDownDeg: 0.6, // النظر إلى الأسفل يرفع الرجال نحو خانة السؤال، فيُكتفى منه بالقليل
  cropTop: 0.3, // نصيب الأعلى مما يُقتطع من الصورة على الشاشات العريضة
  followTime: 0.22,
};

export const BASKET = {
  restZ: -1.12, // موضع الراحة: عرض السلة فيه 31% من الصورة كما في المرجع
  extend: 0.45, // مسافة المد إلى الأمام
  rangeX: 0.8, // المدى يميناً ويساراً عند مستوى الالتقاط
  screenTop: 0.5, // أعلى موضع لمركز الفوهة من ارتفاع الشاشة
  screenBottom: 0.82, // أدنى موضع
  screenLowest: 0.86, // لا تهبط تحته على الشاشات العريضة حتى تبقى فوهتها ظاهرة
  mouthWidth: 0.6,
  mouthDepth: 0.48,
  touchScale: 1.1, // السلة أكبر بقليل على الجوال
  catchScale: 1.15, // توسيع منطقة الالتقاط عن الشكل المرئي
  rimScale: 1.38, // ما بين حد الالتقاط وهذا الحد يصطدم بالحافة ويرتد
  catchTiltDeg: 52, // ميل سطح الالتقاط المنطقي نحو الثمار القادمة
  bowlDepth: 0.2, // عمق حوض الالتقاط خلف الفوهة
  reachOut: 0.12, // زمن المد
  reachBack: 0.18, // زمن العودة
  catchReach: 0.6, // لا التقاط قبل بلوغ هذه النسبة من المد
  springOmega: 62, // نابض مخمّد حرج يستقر خلال 80 إلى 100 جزء من الألف
  magnet: 0.05, // أقصى جذب خفيف نحو المركز
  magnetTime: 0.32,
  maxTiltDeg: 12,
  pileLean: 0.42, // دفع الثمار المتجمعة نحو الجدار البعيد حتى يراها اللاعب
  pileMax: 20,
};

// ثقل الثمرة في اليدين. للشكل والصوت وحدهما، ولا أثر له في موضع الالتقاط. كل زوج: لأخف ثمرة، ثم لأثقلها
export const WEIGHT = {
  sink: [0.016, 0.046], // أقصى هبوط للسلة بالمتر
  omega: [16.5, 12], // سرعة النابض: الحمل الثقيل أبطأ
  damp: 0.5,
  leanDeg: [2.5, 6.5], // ميلها إلى جهة الثمرة حين تقع على الطرف
  wrist: 0.9, // انثناء المعصمين إلى الأمام: راديان لكل متر هبوط
  back: 0.3, // تراجعها نحو اللاعب، نسبةً إلى الهبوط
  flex: [0.008, 0.026], // انضغاط الخوص
  hop: [0.1, 0.34], // قفزة ما فيها من ثمار، متر/ثانية
  drop: [1.15, 1.75], // أقل سرعة تنزل بها الثمرة من الفوهة إلى القاع، متر/ثانية
  calm: 0.4, // نصيب الحركة كلها عند من طلب تقليل الحركة
};

export const CONTROL = {
  // مدى الإصبع الرأسي على الشاشة المقابل لمدى السلة، فتبقى فوهتها فوق الإبهام
  touchTop: 0.6,
  touchBottom: 0.97,
  mousePast: 1.1, // تجاوز الفأرة الممسوكة لمدى السلة. الزيادة فيه تبطئ استجابة السلة حين ترجع اليد عن الطرف
};

export const FRUIT = {
  diameterMin: 0.28,
  diameterMax: 0.36,
  touchDiameterMin: 0.38,
  touchDiameterMax: 0.48,
  handScale: 0.42, // حجمها في اليد نسبةً إلى حجم الطيران
  growUntil: 0.3, // تكتمل عند هذه النسبة من الطيران
  arcMin: 0.2,
  arcMax: 0.4,
  arcFlat: 0.1, // عند الضرورة فقط: شاشة صغيرة وسؤال من سطرين
  wobbleDeg: 12,
  fadeOut: 0.36, // زمن تلاشي الثمرة الفائتة
};

export const THROW = {
  lead: 2.35, // من اختيار الثمرة إلى انطلاقها
  grab: 1.3, // لمس الثمرة قبل الانطلاق بهذا الزمن
  reveal: 0.45, // ظهور الكلمة قبل الانطلاق
  shout: 0.09, // صيحة الجهد قبل الانطلاق، وتبلغ شدتها قبيل خروج الثمرة من اليد
  jitter: 0.1, // تفاوت التوقيت حتى لا يبدو الرمي آلياً
  humanSpeed: 1.25, // سرعة نقل معقولة للسلة بين إجابتين صحيحتين (متر/ثانية)
  maxRun: 3, // أقصى تتابع للصحيح أو للخاطئ
  balance: 0.55, // مدى التزام كل سؤال بنسبة الصحيح: 0 عشوائي تماماً، و1 منتظم تماماً
};

export interface SlotConfig {
  source: 'tree' | 'ground';
  x: number;
  y: number; // مركز الثمرة المعلقة. ما على الأرض يستقر على سطحها
  z: number;
}

export interface ThrowerConfig {
  id: 'youth' | 'farmer' | 'elder';
  x: number;
  z: number;
  height: number;
  release: { x: number; y: number; z: number }; // نقطة انطلاق الثمرة نسبةً إلى موضع القدمين
  slots: SlotConfig[]; // مواضع الثمار الحية القريبة منه، نسبةً إلى موضع القدمين
}

// مواضع الرجال مأخوذة من الصورة 02-scene-clean
export const THROWERS: ThrowerConfig[] = [
  {
    id: 'youth', x: -1.87, z: -6.6, height: 1.7, release: { x: 0.03, y: 1.46, z: 0.76 },
    slots: [
      { source: 'tree', x: -0.16, y: 1.94, z: 0.22 },
      { source: 'tree', x: -0.5, y: 1.72, z: 0.16 },
      { source: 'tree', x: -0.4, y: 1.96, z: 0.04 },
    ],
  },
  {
    id: 'farmer', x: 0.02, z: -6.3, height: 1.76, release: { x: -0.24, y: 1.66, z: 0.76 },
    slots: [
      { source: 'tree', x: -0.32, y: 2.0, z: 0.2 },
      { source: 'tree', x: -0.62, y: 1.84, z: 0.1 },
      { source: 'ground', x: -0.4, y: 0, z: 0.36 },
      { source: 'ground', x: 0.36, y: 0, z: 0.46 },
    ],
  },
  {
    id: 'elder', x: 1.76, z: -6.5, height: 1.72, release: { x: -0.26, y: 1.57, z: 0.74 },
    slots: [
      { source: 'tree', x: -0.34, y: 1.88, z: 0.22 },
      { source: 'ground', x: -0.46, y: 0, z: 0.3 },
      { source: 'ground', x: -0.12, y: 0, z: 0.52 },
      { source: 'ground', x: 0.27, y: 0, z: 0.42 },
    ],
  },
];

export const STEP = 1 / 120; // الخطوة الزمنية الثابتة للمنطق

// النطاقات المسموح لها بإرسال الأسئلة. راجع src/bridge/bridge.ts لمعنى "null"
export const BRIDGE = {
  origins: ['https://abdullah2006adi.github.io', 'http://localhost', 'http://127.0.0.1'],
  // المنصة تعرض الدرس في إطار معزول (sandbox) فيكون نطاقه "null"، والتحقق حينها من النافذة الأم نفسها
  allowSandboxedParent: true,
  initTimeout: 4000, // انتظار أسئلة الدرس بعد اكتمال التحميل، ثم تُستعمل أسئلة الصفحة
};
