// شاشة «تعديل الأسئلة»: بطاقة لكل سؤال، فيها نصه وبجانبه الإجابات الصحيحة وتحتها غير الصحيحة، وإدراج قائمة من إكسل.
import { parseLesson, type Draft } from '../core/questions';
import { ColumnsError, draftsFrom, readSheet, SheetError, splitCells, writeSheet } from '../core/sheet';
import { el, icon, ICON, type Child } from './dom';
import { questionsOf } from './text';

type Side = 'correct' | 'wrong';
const SIDES: Record<Side, { label: string; one: string; icon: keyof typeof ICON }> = {
  correct: { label: 'الإجابات الصحيحة', one: 'إجابة صحيحة', icon: 'check' },
  wrong: { label: 'الإجابات غير الصحيحة', one: 'إجابة غير صحيحة', icon: 'cross' },
};

export interface EditorActions {
  click: () => void;
  /** يحفظ الأسئلة. ويعود false إن لم يسمح المتصفح ببقائها بعد إغلاق الصفحة. */
  save: (list: Draft[]) => boolean;
  /** أسئلة اللعبة الأصلية. */
  original: () => Draft[];
  closed: () => void;
}

const empty = (q: Draft) => !q.text && !q.correct.length && !q.wrong.length;

/** جدول منسوخ: صفوف فيها أكثر من عمود. */
const isTable = (text: string) => text.includes('\t') && splitCells(text.trimEnd(), '\t').length > 1;

/** ما يمنع السؤال من اللعب. allow: لفظ مشترك يجيزه المعلم بعد مراجعته. */
export function problemOf(q: Draft): { message: string; sacred: boolean; allow: boolean } | null {
  const [bad] = parseLesson({ questions: [q] }).rejected;
  if (!bad) return null;
  if (bad.reason === 'invalid') return { message: bad.message, sacred: false, allow: false };
  const hit = bad.details?.[0];
  const allow = q.sacred !== true && parseLesson({ questions: [{ ...q, sacred: false }] }).rejected.length === 0;
  return { message: `لن يظهر هذا السؤال في اللعب: ${hit?.answer ? `«${hit.answer}» ` : ''}${hit?.why ?? ''}، ولا تُرمى النصوص الشرعية.`, sacred: true, allow };
}

/** بطاقة سؤال واحد. */
class Card {
  readonly root = el('li', { cls: 'card' });
  private readonly number = el('b', { cls: 'number' });
  readonly text = el('textarea', { rows: '2', placeholder: 'اكتب السؤال', 'aria-label': 'السؤال', enterkeyhint: 'next' });
  private readonly cells: Record<Side, HTMLElement> = { correct: el('div', { cls: 'cells' }), wrong: el('div', { cls: 'cells' }) };
  private readonly note = el('div', { cls: 'note', role: 'status', hidden: true });
  private strict = false; // ظهرت أخطاؤه بعد محاولة الحفظ
  private sacred?: boolean;

  constructor(q: Draft, private readonly on: { remove: () => void; next: () => void; changed: () => void; rows: (text: string) => boolean }) {
    this.text.value = q.text;
    this.sacred = q.sacred;
    this.text.addEventListener('input', () => this.changed());
    this.text.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      this.boxes('correct')[0].focus();
    });
    this.text.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (text.includes('\t') && on.rows(text)) e.preventDefault();
    });
    for (const side of ['correct', 'wrong'] as const) {
      for (const a of q[side]) this.add(side, a);
      this.add(side);
    }
    const group = (side: Side) =>
      el('div', { cls: `side ${side}`, role: 'group', 'aria-label': SIDES[side].label }, el('div', { cls: 'label' }, icon(SIDES[side].icon, 'mini'), SIDES[side].label), this.cells[side]);
    this.root.append(
      el('div', { cls: 'ask' }, el('div', { cls: 'label' }, 'السؤال ', this.number, el('button', { cls: 'drop', type: 'button', 'aria-label': 'حذف السؤال', title: 'حذف السؤال', html: ICON.trash, onclick: on.remove })), this.text),
      el('div', { cls: 'sides' }, group('correct'), group('wrong')),
      this.note,
    );
    this.judge();
  }

  set index(i: number) {
    this.number.textContent = String(i + 1);
  }

  private boxes(side: Side) {
    return [...this.cells[side].children] as HTMLInputElement[];
  }

  private add(side: Side, value = '', after?: HTMLElement): HTMLInputElement {
    const box = el('input', { type: 'text', 'aria-label': SIDES[side].one, placeholder: '+', enterkeyhint: 'next', autocomplete: 'off' });
    box.value = value;
    const fit = () => (box.size = Math.max(5, Math.min(26, box.value.length)));
    fit();
    box.addEventListener('input', () => {
      fit();
      this.sacred = this.sacred === true ? true : undefined; // الإجازة لما رآه المعلم وحده
      if (this.boxes(side).at(-1)!.value.trim()) this.add(side);
      this.changed();
    });
    box.addEventListener('keydown', (e) => {
      if (e.isComposing) return;
      const list = this.boxes(side);
      const i = list.indexOf(box);
      if (e.key === 'Enter') {
        e.preventDefault();
        if (box.value.trim() && list[i + 1]) list[i + 1].focus();
        else if (side === 'correct') this.boxes('wrong')[0].focus();
        else this.on.next();
      } else if (e.key === 'Backspace' && !box.value && i > 0) {
        e.preventDefault();
        list[i - 1].focus();
        if (i < list.length - 1) box.remove();
      }
    });
    // خلايا أو أسطر منسوخة: لكل إجابة خانة
    box.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text/plain') ?? '';
      if (isTable(text) && this.on.rows(text)) return e.preventDefault();
      const parts = text.split(/[\t\r\n]+/).map((x) => x.trim()).filter(Boolean);
      if (parts.length < 2) return;
      e.preventDefault();
      let at = box;
      if (!box.value.trim()) (box.value = parts.shift()!), fit();
      for (const p of parts) at = this.add(side, p, at);
      if (this.boxes(side).at(-1)!.value.trim()) this.add(side);
      this.sacred = this.sacred === true ? true : undefined;
      this.boxes(side).at(-1)!.focus();
      this.changed();
    });
    if (after) after.after(box);
    else this.cells[side].append(box);
    return box;
  }

  get value(): Draft {
    const list = (side: Side) => this.boxes(side).map((b) => b.value.trim()).filter(Boolean);
    return { text: this.text.value.trim(), correct: list('correct'), wrong: list('wrong'), ...(this.sacred === undefined ? {} : { sacred: this.sacred }) };
  }

  private changed() {
    this.judge();
    this.on.changed();
  }

  /** النص الشرعي يُنبَّه عليه فوراً، والناقص بعد محاولة الحفظ. ويعود true إن كان السؤال ناقصاً. */
  judge(strict = this.strict): boolean {
    this.strict = strict;
    const q = this.value;
    const p = empty(q) ? null : problemOf(q);
    const show = p !== null && (p.sacred || strict);
    this.note.hidden = !show;
    this.root.classList.toggle('bad', show && !p.sacred);
    this.note.replaceChildren(
      ...(show ? [el('span', {}, p.message), p.allow ? el('button', { type: 'button', onclick: () => ((this.sacred = false), this.changed()) }, 'راجعته، وليس المقصود به اسماً لله') : ''] : []),
    );
    return p !== null && !p.sacred;
  }
}

export class Editor {
  readonly root = el('section', { cls: 'screen editor dim', hidden: true });
  private cards: Card[] = [];
  private readonly list = el('ol', { cls: 'cards' });
  private readonly count = el('span', { cls: 'count' });
  private readonly strip = el('div', { cls: 'strip', role: 'status', hidden: true });
  private readonly scroll = el('div', { cls: 'scroll', 'data-scroll': true });
  private readonly file = el('input', { type: 'file', accept: '.xlsx,.xlsm,.xls,.csv,.tsv,.txt', hidden: true });
  private dirty = false;

  constructor(private readonly on: EditorActions) {
    const plus = el('button', { cls: 'plus', type: 'button', 'aria-label': 'إضافة سؤال جديد', title: 'إضافة سؤال جديد', html: ICON.plus, onclick: () => (on.click(), this.append()) });
    this.file.addEventListener('change', () => {
      const f = this.file.files?.[0];
      if (f) void this.open(f);
      this.file.value = ''; // ليُختار الملف نفسه مرة أخرى بعد تعديله
    });
    this.scroll.append(this.list);
    // اللصق في أي موضع من الشاشة، لا في خانة بعينها
    document.addEventListener('paste', (e) => {
      if (!this.visible || e.defaultPrevented || (e.target as Element).closest?.('input, textarea')) return;
      if (this.paste(e.clipboardData?.getData('text/plain') ?? '')) e.preventDefault();
    });
    this.root.append(
      el('div', { cls: 'panel' },
        el('header', {},
          el('h2', {}, 'تعديل الأسئلة'),
          this.count,
          el('div', { cls: 'tools' },
            this.button('لصق من إكسل', 'paste', () => this.ask(), 'main'),
            this.button('إدراج ملف إكسل', 'sheet', () => this.file.click()),
            this.button('تنزيل نموذج', 'download', () => this.download()),
            this.button('الأسئلة الأصلية', 'again', () => this.fill(this.on.original(), true)),
          ),
        ),
        this.strip,
        this.scroll,
        el('footer', {}, plus, this.button('حفظ', 'check', () => this.save(), 'main'), this.button('رجوع', 'next', () => this.leave(), 'ghost')),
        this.file,
      ),
    );
  }

  private button(label: string, name: keyof typeof ICON | null, run: () => void, cls = ''): HTMLElement {
    return el('button', { cls: `btn ${cls}`, type: 'button', onclick: () => (this.on.click(), run()) }, name && icon(name), el('span', {}, label));
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  show(list: Draft[]) {
    this.fill(list, false);
    this.root.hidden = false;
    this.scroll.scrollTop = 0;
  }

  private close() {
    this.root.hidden = true;
    this.on.closed();
  }

  /** رجوع بلا حفظ. وما عُدِّل يُسأل عنه أولاً. */
  leave() {
    if (!this.dirty) return this.close();
    this.say('لم تُحفظ التعديلات.', this.button('حفظ', 'check', () => this.save(), 'main'), this.button('تجاهلها', 'cross', () => this.close()));
  }

  private say(text: string, ...actions: Child[]) {
    this.strip.hidden = !text;
    this.strip.replaceChildren(el('span', {}, text), ...actions.filter((a): a is Node => a instanceof Node));
  }

  private fill(list: Draft[], dirty: boolean) {
    this.say('');
    this.dirty = dirty;
    this.cards = [];
    this.list.replaceChildren();
    for (const q of list.length ? list : [{ text: '', correct: [], wrong: [] }]) this.card(q);
    this.number();
  }

  private card(q: Draft, after?: Card): Card {
    const card: Card = new Card(q, {
      remove: () => {
        this.on.click();
        this.cards.splice(this.cards.indexOf(card), 1);
        card.root.remove();
        if (!this.cards.length) this.card({ text: '', correct: [], wrong: [] });
        this.changed();
      },
      next: () => {
        const i = this.cards.indexOf(card);
        if (this.cards[i + 1]) this.cards[i + 1].text.focus();
        else this.append();
      },
      changed: () => this.changed(),
      rows: (text) => this.paste(text),
    });
    this.cards.splice(after ? this.cards.indexOf(after) + 1 : this.cards.length, 0, card);
    this.list.append(card.root);
    return card;
  }

  private append() {
    const last = this.cards.at(-1);
    const card = last && empty(last.value) ? last : this.card({ text: '', correct: [], wrong: [] });
    this.number();
    card.text.focus({ preventScroll: true });
    this.scroll.scrollTop = this.scroll.scrollHeight;
  }

  private changed() {
    this.dirty = true;
    this.number();
  }

  private number() {
    this.cards.forEach((c, i) => (c.index = i));
    const n = this.drafts.length;
    this.count.textContent = n ? questionsOf(n) : '';
  }

  private get drafts(): Draft[] {
    return this.cards.map((c) => c.value).filter((q) => !empty(q));
  }

  private save() {
    const bad = this.cards.filter((c) => c.judge(true));
    if (bad.length) {
      bad[0].root.scrollIntoView({ block: 'center' });
      return this.say(bad.length === 1 ? 'سؤال واحد ناقص، وسببه مكتوب تحته.' : `عدد الأسئلة الناقصة: ${bad.length}، وسبب كل منها مكتوب تحته.`);
    }
    const list = this.drafts;
    if (!list.length) return this.say('اكتب سؤالاً واحداً على الأقل.');
    if (parseLesson({ questions: list }).error) return this.say('في إجابات كل الأسئلة نصوص شرعية لا تُرمى. أضف سؤالاً واحداً على الأقل يصلح للعب.');
    const kept = this.on.save(list);
    this.dirty = false;
    if (kept) this.close();
    else this.say('متصفحك لا يسمح بالحفظ، فتبقى الأسئلة إلى أن تُغلق الصفحة.', this.button('حسناً', 'check', () => this.close(), 'main'));
  }

  // ---------- إكسل ----------

  private async open(f: File) {
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await f.arrayBuffer());
    } catch {
      return this.say('تعذرت قراءة الملف.');
    }
    this.load((right) => readSheet(bytes, right));
  }

  /** خانة كبيرة تُلصق فيها الخلايا. */
  private ask() {
    const box = el('textarea', { rows: '3', placeholder: 'الصق هنا', 'aria-label': 'خلايا منسوخة من إكسل' });
    // لا يُنتظر زر: ما إن تصل الخلايا حتى تُقرأ
    box.addEventListener('input', (e) => {
      if ((e as InputEvent).inputType === 'insertFromPaste' || box.value.includes('\t')) this.paste(box.value);
    });
    this.say('حدّد الخلايا في إكسل وانسخها (Ctrl+C)، ثم الصقها هنا (Ctrl+V). ترتيب الأعمدة: السؤال، ثم الإجابات الصحيحة، ثم غير الصحيحة.', this.button('إلغاء', 'cross', () => this.say('')), box);
    box.focus();
  }

  /** خلايا منسوخة من إكسل. */
  private paste(text: string): boolean {
    return text.trim() !== '' && this.load((right) => draftsFrom(splitCells(text, '\t'), right));
  }

  private load(read: (right?: number) => Draft[], right?: number): boolean {
    try {
      const list = read(right);
      if (!list.length) return false;
      this.offer(list);
    } catch (e) {
      if (e instanceof ColumnsError) {
        const most = Math.min(e.width - 2, 10);
        this.say('كم عموداً للإجابات الصحيحة بعد عمود السؤال؟', ...Array.from({ length: most }, (_, i) => this.button(String(i + 1), null, () => this.load(read, i + 1))), this.button('إلغاء', 'cross', () => this.say('')));
      } else {
        if (!(e instanceof SheetError)) console.error(e);
        this.say(e instanceof SheetError ? e.message : 'تعذرت قراءة الأسئلة.');
      }
    }
    return true;
  }

  private offer(list: Draft[]) {
    const now = this.drafts;
    if (!now.length) return this.take(list);
    this.say(`في القائمة ${questionsOf(list.length)}.`,
      this.button('استبدال الأسئلة الحالية', 'again', () => this.take(list), 'main'),
      this.button('إضافتها إليها', 'plus', () => this.take([...now, ...list])),
      this.button('إلغاء', 'cross', () => this.say('')),
    );
  }

  private take(list: Draft[]) {
    this.fill(list, true);
    const bad = this.cards.filter((c) => c.judge(true)).length;
    this.say(bad ? `أُدرجت القائمة، وفيها أسئلة ناقصة عددها ${bad}. أكملها ثم احفظ.` : 'أُدرجت القائمة. راجعها ثم اضغط «حفظ».');
  }

  private download() {
    const url = URL.createObjectURL(new Blob([writeSheet(this.drafts) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    el('a', { href: url, download: 'أسئلة سلة الفواكه.xlsx' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
