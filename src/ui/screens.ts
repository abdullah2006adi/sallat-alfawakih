// الشاشات فوق المشهد الحي: التحميل، والبداية، والشرح، والإيقاف، والنتيجة، والإعدادات، والمصادر، وتدوير الجهاز.
import { LEVELS, type Level } from '../config';
import { roundSeconds, type Draft, type LessonSet } from '../core/questions';
import type { RoundResult } from '../core/sim';
import { CREDITS } from '../credits';
import type { Settings } from '../settings';
import { el, icon, ICON, type Child } from './dom';
import { Editor, type EditorActions } from './editor';
import { clock, fontOf, questionsOf } from './text';

export const LEVEL_IDS: Level[] = ['easy', 'medium', 'hard'];
const NOTE: Record<Level, string> = { easy: 'رميات متمهلة', medium: 'رميات أسرع', hard: 'رميات سريعة متباعدة' };

export interface Actions {
  start: (level: Level) => void;
  skipLesson: () => void; // تخطي الشرح
  resume: () => void;
  replay: () => void;
  quit: () => void;
  proceed: () => void;
  settings: (s: Settings) => void;
  click: () => void;
  editor: Omit<EditorActions, 'click'>;
}

export class Screens {
  readonly root = el('div', { cls: 'screens' });
  /** مكتوبة في index.html نفسه، فتظهر قبل وصول هذا البرنامج. */
  private readonly loading = document.getElementById('loading')!;
  private readonly start = this.make('start');
  private readonly guide = this.make('guide');
  private readonly paused = this.make('paused dim');
  private readonly result = this.make('result dim');
  private readonly options = this.make('options dim');
  private readonly credits = this.make('credits dim');
  private readonly turn = this.make('turn dim');
  private readonly error = this.make('error dim');
  private readonly bar = this.loading.querySelector<HTMLElement>('.track i')!;
  private readonly status = this.loading.querySelector('p')!;
  private readonly percent = this.status.querySelector('span')!;
  private readonly fallen = [...this.loading.querySelectorAll('.f')];
  private level: Level = 'medium';
  private readonly editor: Editor;

  constructor(private readonly on: Actions, private readonly settings: Settings) {
    this.editor = new Editor({ ...on.editor, click: on.click });
    this.root.append(this.editor.root);
    this.turn.append(el('div', { cls: 'box' }, icon('phone', 'icon spin'), el('h2', {}, 'أدر جهازك إلى الوضع العرضي'), el('p', {}, 'توقف الوقت، ويعود حين تعود الشاشة عرضية.')));
  }

  private make(cls: string): HTMLElement {
    const s = el('section', { cls: `screen ${cls}`, hidden: true });
    this.root.append(s);
    return s;
  }

  private title(): HTMLElement {
    return el('h1', { cls: 'title', 'data-text': 'سلة الفواكه' }, 'سلة الفواكه');
  }

  private button(label: string, name: keyof typeof ICON | null, run: () => void, cls = ''): HTMLElement {
    return el('button', { cls: `btn ${cls}`, type: 'button', onclick: () => (this.on.click(), run()) }, name && icon(name), el('span', {}, label));
  }

  private swap(s: HTMLElement, on: boolean) {
    s.hidden = !on;
    if (on) s.querySelectorAll<HTMLElement>('[data-scroll]').forEach(fadeEdges);
  }

  progress(f: number) {
    this.bar.style.transform = `scaleX(${f})`;
    this.percent.textContent = `${Math.round(f * 100)}%`;
    this.fallen.forEach((x, i) => x.classList.toggle('on', f >= (i + 0.6) / this.fallen.length));
  }

  /** وصل خط اللعبة، فيظهر اسمها به لا بخط الجهاز. */
  fontReady() {
    this.loading.classList.add('font');
  }

  private closeLoading() {
    const s = this.loading;
    if (s.hidden || s.classList.contains('gone')) return;
    s.classList.add('gone');
    setTimeout(() => (s.hidden = true), 520);
  }

  /** اكتمل التحميل، ولم تصل أسئلة الدرس بعد. */
  waiting() {
    this.status.textContent = 'بانتظار أسئلة الدرس';
  }

  get open(): boolean {
    return this.editing || [this.options, this.credits].some((s) => !s.hidden);
  }

  get editing(): boolean {
    return this.editor.visible;
  }

  hideAll() {
    this.closeLoading();
    for (const s of [this.start, this.guide, this.paused, this.result, this.options, this.credits, this.error, this.editor.root]) s.hidden = true;
  }

  /** edit: الأسئلة المعروضة في شاشة التعديل. وداخل الدرس لا تُعدَّل، فلا يظهر زرها. */
  showStart(set: LessonSet, last: Level, edit: (() => Draft[]) | null) {
    this.hideAll();
    this.level = set.level ?? last;
    const go = this.button('ابدأ اللعب', 'play', () => this.on.start(this.level), 'main');
    const cards = LEVEL_IDS.map((id) => {
      const card = el(
        'button',
        { cls: 'level', type: 'button', role: 'radio', 'aria-checked': String(id === this.level), onclick: () => pick(id) },
        el('b', {}, LEVELS[id].name),
        el('small', {}, NOTE[id]),
      );
      return card;
    });
    const info = el('p', { cls: 'info' });
    const pick = (id: Level) => {
      this.level = id;
      this.on.click();
      cards.forEach((c, i) => c.setAttribute('aria-checked', String(LEVEL_IDS[i] === id)));
      tell();
    };
    const tell = () => {
      const s = roundSeconds(set.questions, this.level, set.seconds);
      info.replaceChildren(`${questionsOf(set.questions.length)} في `, el('b', { dir: 'ltr' }, clock(s, false)), ' دقيقة');
    };
    tell();
    const parts: Child[] = [
      el('div', { cls: 'box' }, this.title(), el('p', { cls: 'lead' }, 'التقط الإجابات الصحيحة بسلتك، ودع الخاطئة تمرّ')),
      el('div', { cls: 'box foot' },
        el('div', { cls: 'row' }, set.level ? null : el('div', { cls: 'levels', role: 'radiogroup', 'aria-label': 'المستوى' }, ...cards), go),
        info,
      ),
      edit && el('div', { cls: 'corner edit' }, this.button('تعديل الأسئلة', 'pencil', () => this.editor.show(edit()))),
      el('div', { cls: 'corner' },
        el('button', { cls: 'round-btn', type: 'button', 'aria-label': 'الإعدادات', html: ICON.gear, onclick: () => (this.on.click(), this.showSettings()) }),
        el('button', { cls: 'round-btn', type: 'button', 'aria-label': 'المصادر', html: ICON.book, onclick: () => (this.on.click(), this.showCredits()) }),
      ),
    ];
    this.start.replaceChildren(...parts.filter((x): x is Node => x instanceof Node));
    this.swap(this.start, true);
  }

  /** خطوة من الشرح التفاعلي. done نسبة إنجازها. */
  showGuide(name: 'mouse' | 'finger' | 'basket', text: string, step: number, steps: number) {
    this.guide.replaceChildren(
      el('div', { cls: 'tip' },
        icon(name, `icon ${name === 'basket' ? '' : `act-${step}`}`),
        el('p', {}, text),
        el('div', { cls: 'dots' }, ...Array.from({ length: steps }, (_, i) => el('i', { cls: i < step ? 'done' : i === step ? 'now' : '' }))),
      ),
      this.button('تخطي الشرح', null, () => this.on.skipLesson(), 'ghost skip'),
    );
    this.swap(this.guide, true);
  }

  guideDone() {
    const tip = this.guide.querySelector('.tip');
    tip?.classList.add('ok');
    tip?.querySelector('.icon')?.replaceWith(icon('check', 'icon'));
  }

  /** focus: زر المتابعة محدد، فيكفي مفتاح الإدخال. */
  showPause(guide = false, focus = false) {
    const go = this.button('متابعة', 'play', this.on.resume, 'main');
    this.paused.replaceChildren(
      el('div', { cls: 'panel small' },
        el('h2', {}, 'توقفت اللعبة'),
        go,
        guide ? this.button('تخطي الشرح', 'next', this.on.skipLesson) : this.button('إعادة الجولة', 'again', this.on.replay),
        this.button('الإعدادات', 'gear', () => this.showSettings()),
        !guide && this.button('إنهاء الجولة', 'stop', this.on.quit, 'ghost'),
      ),
    );
    this.swap(this.paused, true);
    if (focus && document.hasFocus()) go.focus({ preventScroll: true });
  }

  hidePause() {
    this.paused.hidden = true;
    this.options.hidden = true;
  }

  showResult(r: RoundResult, embedded: boolean) {
    this.hideAll();
    const [head, sub] = r.completed ? ['أحسنت!', 'جمعت الإجابات الصحيحة كلها'] : r.endReason === 'time' ? ['انتهى الوقت', 'وما بقي في الهواء لا يُحتسب'] : r.score >= 4 ? ['أحسنت!', 'اقتربت من جمعها كلها'] : ['انتهت الجولة', 'راجع ما فاتك، ثم أعد المحاولة'];
    const fruits = Array.from({ length: r.outOf }, (_, i) => {
      const f = Math.max(0, Math.min(1, r.score - i));
      return el('span', { cls: 'fruit', style: `--f:${f * 100}%` });
    });
    const review = r.review.map((q) => {
      const chips = (list: string[], cls: string, name: keyof typeof ICON, label: string): Child =>
        list.length > 0 && el('div', { cls: `chips ${cls}` }, el('span', { cls: 'label' }, icon(name, 'mini'), label), ...[...new Set(list)].map((x) => el('span', { cls: 'chip' }, x)));
      return el('li', {},
        el('p', { style: `font-family:${fontOf(q.text)}` }, q.text),
        q.missing.length === 0 && q.wrongCaught.length === 0 ? el('div', { cls: 'chips fine' }, el('span', { cls: 'label' }, icon('check', 'mini'), 'أتقنته بلا خطأ')) : null,
        chips(q.missing, 'left', 'basket', 'لم تجمعها:'),
        chips(q.wrongCaught, 'bad', 'cross', 'التقطتها وهي خاطئة:'),
      );
    });
    this.result.replaceChildren(
      el('div', { cls: 'panel wide' },
        el('div', { cls: 'score' },
          el('h2', {}, head),
          el('p', { cls: 'sub' }, sub),
          el('div', { cls: 'grade' }, el('b', { dir: 'ltr' }, String(r.score)), el('span', {}, `من ${r.outOf}`)),
          el('div', { cls: 'fruits', dir: 'rtl', 'aria-hidden': 'true' }, ...fruits),
          el('dl', {},
            el('div', {}, el('dt', {}, 'الصحيح'), el('dd', {}, `${r.collected} من ${r.total}`)),
            el('div', {}, el('dt', {}, 'الوقت'), el('dd', { dir: 'ltr' }, clock(r.secondsUsed, false))),
            el('div', {}, el('dt', {}, 'المستوى'), el('dd', {}, LEVELS[r.level].name)),
          ),
          el('div', { cls: 'row' }, this.button('إعادة اللعب', 'again', this.on.replay, embedded ? '' : 'main'), embedded && this.button('تابع الدرس', 'next', this.on.proceed, 'main')),
        ),
        el('ol', { cls: 'list', 'data-scroll': true }, ...review),
      ),
    );
    this.swap(this.result, true);
  }

  showSettings() {
    const s = this.settings;
    const send = () => this.on.settings(s);
    const slider = (label: string, key: 'sfx' | 'ambience' | 'rhythm') => {
      const input = el('input', { type: 'range', min: '0', max: '100', 'aria-label': label, oninput: () => ((s[key] = Number(input.value) / 100), fill(), send()) });
      input.value = String(Math.round(s[key] * 100));
      const fill = () => input.style.setProperty('--v', `${input.value}%`);
      fill();
      return el('label', { cls: 'line' }, el('span', {}, label), input);
    };
    const toggle = (label: string, key: 'rhythmOn' | 'calm' | 'vibrate') => {
      const b = el('button', { cls: 'switch', type: 'button', role: 'switch', 'aria-checked': String(s[key]), 'aria-label': label, onclick: () => ((s[key] = !s[key]), b.setAttribute('aria-checked', String(s[key])), this.on.click(), send()) }, el('i'));
      return el('div', { cls: 'line' }, el('span', {}, label), b);
    };
    const names: [Settings['quality'], string][] = [['auto', 'تلقائية'], [0, 'خفيفة'], [1, 'متوسطة'], [2, 'عالية']];
    const quality = names.map(([v, label]) => el('button', { type: 'button', role: 'radio', 'aria-checked': String(s.quality === v), onclick: () => ((s.quality = v), quality.forEach((b, i) => b.setAttribute('aria-checked', String(names[i][0] === v))), this.on.click(), send()) }, label));
    this.options.replaceChildren(
      el('div', { cls: 'panel' },
        el('h2', {}, 'الإعدادات'),
        el('div', { cls: 'lines', 'data-scroll': true },
          slider('المؤثرات', 'sfx'),
          slider('أصوات البستان', 'ambience'),
          slider('الإيقاع', 'rhythm'),
          toggle('تشغيل الإيقاع', 'rhythmOn'),
          el('div', { cls: 'line' }, el('span', {}, 'جودة الرسوم'), el('div', { cls: 'pick', role: 'radiogroup', 'aria-label': 'جودة الرسوم' }, ...quality)),
          toggle('تقليل الحركة', 'calm'),
          'vibrate' in navigator && toggle('اهتزاز الجوال', 'vibrate'),
        ),
        this.button('تم', 'check', () => this.swap(this.options, false), 'main'),
      ),
    );
    this.swap(this.options, true);
  }

  showCredits() {
    this.credits.replaceChildren(
      el('div', { cls: 'panel' },
        el('h2', {}, 'المصادر'),
        el(
          'div',
          { cls: 'lines works', 'data-scroll': true },
          ...CREDITS.map((g) =>
            el(
              'div',
              {},
              el('h3', {}, g.title),
              ...g.items.map((c) =>
                el(
                  'p',
                  {},
                  el('bdi', {}, c.name),
                  c.by && ' — ',
                  c.by && el('bdi', {}, c.by),
                  c.license && el('small', {}, el('bdi', { dir: 'ltr' }, c.license)),
                  c.from && el('small', { cls: 'from' }, 'من أعمال ', ...c.from.flatMap((n, k) => [k > 0 && '، ', el('bdi', {}, n)])),
                ),
              ),
              g.link && el('small', { cls: 'from' }, 'نص الرخصة: ', el('bdi', {}, g.link)),
            ),
          ),
        ),
        this.button('رجوع', 'next', () => this.swap(this.credits, false), 'main'),
      ),
    );
    this.swap(this.credits, true);
  }

  /** يغلق اللوحة العليا إن وُجدت، لمفتاح Esc. */
  back(): boolean {
    if (this.editing) return this.editor.leave(), true;
    for (const s of [this.options, this.credits]) {
      if (s.hidden) continue;
      s.hidden = true;
      return true;
    }
    return false;
  }

  showRotate(on: boolean) {
    this.swap(this.turn, on);
  }

  /** retry: قد يزول السبب بإعادة فتح الصفحة، كانقطاع الشبكة. */
  showError(title: string, text: string, embedded: boolean, retry = false) {
    this.hideAll();
    this.error.replaceChildren(
      el('div', { cls: 'panel small' },
        el('h2', {}, title),
        el('p', {}, text),
        retry && this.button('إعادة المحاولة', 'again', () => location.reload(), 'main'),
        embedded && this.button('تابع الدرس', 'next', this.on.proceed, retry ? '' : 'main'),
      ),
    );
    this.swap(this.error, true);
  }
}

/** يتلاشى طرف القائمة ما دام وراءه مزيد، فيعرف اللاعب أنها تُمرَّر. */
function fadeEdges(list: HTMLElement) {
  const look = () => {
    list.classList.toggle('more-up', list.scrollTop > 4);
    list.classList.toggle('more-down', list.scrollTop + list.clientHeight < list.scrollHeight - 4);
  };
  list.addEventListener('scroll', look, { passive: true });
  new ResizeObserver(look).observe(list);
}
