// قائمة الأسئلة في إكسل: قراءتها من ملف xlsx أو csv أو من خلايا منسوخة، وكتابة ملف يصلح نموذجاً.
import { strFromU8, strToU8, unzipSync, zipSync } from 'three/addons/libs/fflate.module.js';
import type { Draft } from './questions';
import { plain } from './sacred';

type Row = string[];
/** رسالتها عربية تُعرض كما هي. */
export class SheetError extends Error {}
/** أعمدة كثيرة بلا عناوين، فلا يُعرف أين تنتهي الإجابات الصحيحة. */
export class ColumnsError extends SheetError {
  constructor(readonly width: number) {
    super(`اكتب في الصف الأول عناوين الأعمدة: ${HEADINGS}. ويمكنك تنزيل النموذج وملؤه.`);
  }
}

const LIMIT = 10 * 1024 * 1024;
const HEADINGS = 'السؤال، والإجابات الصحيحة، والإجابات غير الصحيحة';

// ---------- قراءة ملف إكسل ----------

const unescape = (s: string) =>
  s
    .replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (all, hex?: string, dec?: string, name?: string) => {
      if (name) return { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[name.toLowerCase()] ?? all;
      const n = parseInt(hex ?? dec ?? '', hex ? 16 : 10);
      return n <= 0x10ffff ? String.fromCodePoint(n) : '';
    })
    .replace(/_x000D_/g, '');
const attr = (tag: string, name: string) => new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1] ?? '';
/** كل وسم بهذا الاسم: خصائصه ومحتواه. */
function* tags(xml: string, name: string): Generator<[attrs: string, body: string]> {
  for (const m of xml.matchAll(new RegExp(`<(?:\\w+:)?${name}(?=[\\s/>])([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`, 'g'))) yield [m[1], m[2] ?? ''];
}
/** نص الخلية، وقد يتجزأ بحسب تنسيقه. */
const textIn = (xml: string) => [...tags(xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't')].map(([, t]) => unescape(t)).join('');

function column(ref: string): number {
  let n = 0;
  for (const c of /^[A-Z]+/.exec(ref)?.[0] ?? '') n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

function sheetsOf(bytes: Uint8Array): Row[][] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/i.test(f.name) && f.originalSize < LIMIT * 5 });
  } catch {
    throw new SheetError('تعذرت قراءة الملف. احفظه من إكسل بصيغة xlsx، ثم أعد إدراجه.');
  }
  const read = (name: string) => (files[name] ? strFromU8(files[name]) : '');
  const links = new Map([...tags(read('xl/_rels/workbook.xml.rels'), 'Relationship')].map(([a]) => [attr(a, 'Id'), attr(a, 'Target').replace(/^\/?(?:xl\/)?/, 'xl/')]));
  let names = [...tags(read('xl/workbook.xml'), 'sheet')].map(([a]) => links.get(attr(a, 'id')) ?? '').filter((n) => files[n]);
  if (!names.length) names = Object.keys(files).filter((n) => n.includes('worksheets/')).sort();
  if (!names.length) throw new SheetError('هذا الملف ليس ملف إكسل صالحاً.');
  const shared = [...tags(read('xl/sharedStrings.xml'), 'si')].map(([, body]) => textIn(body));
  return names.map((name) => {
    const rows: Row[] = [];
    for (const [, body] of tags(read(name), 'row')) {
      const row: Row = [];
      for (const [a, cell] of tags(body, 'c')) {
        const type = attr(a, 't');
        const v = unescape([...tags(cell, 'v')][0]?.[1] ?? '');
        const at = column(attr(a, 'r'));
        row[at < 0 ? row.length : at] =
          type === 's' ? (shared[Number(v)] ?? '') : type === 'inlineStr' ? textIn(cell) : type === 'e' ? '' : type === 'b' ? (v === '1' ? 'صح' : 'خطأ') : type || !v || !Number.isFinite(Number(v)) ? v : String(Number(Number(v).toPrecision(15)));
      }
      rows.push(Array.from(row, (x) => x ?? ''));
    }
    return rows;
  });
}

// ---------- قراءة النص المفصول ----------

/** خلايا منسوخة من إكسل، أو ملف csv. */
export function splitCells(text: string, by?: string): Row[] {
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const first = s.slice(0, s.indexOf('\n') < 0 ? undefined : s.indexOf('\n'));
  const mark = by ?? (s.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',');
  const rows: Row[] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === mark || c === '\n') {
      rows[rows.length - 1].push(cell);
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows;
}

function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1256').decode(bytes); // csv من إكسل العربي القديم
  }
}

// ---------- من الصفوف إلى الأسئلة ----------

type Kind = 'text' | 'correct' | 'wrong';
function heading(cell: string): Kind | null {
  const p = plain(cell);
  const low = cell.trim().toLowerCase();
  if (!low || low.length > 32) return null;
  if (/غير (?:ال)?صحيح|خاطي|خطا|غلط/.test(p) || /wrong|incorrect|false/.test(low)) return 'wrong';
  if (/صحيح|صواب/.test(p) || /correct|right|true/.test(low)) return 'correct';
  return /^(?:نص )?(?:ال)?(?:سوال|اسيلة)/.test(p) || /^question/.test(low) ? 'text' : null;
}

/** right: عدد أعمدة الإجابات الصحيحة بعد عمود السؤال، حين لا عناوين. */
export function draftsFrom(rows: Row[], right = 0): Draft[] {
  const width = Math.max(0, ...rows.map((r) => r.reduce((n, c, i) => (c.trim() ? i + 1 : n), 0)));
  if (!width) return [];
  // صف العناوين قد يسبقه عنوان للقائمة كلها
  const top = rows.slice(0, 10).findIndex((r) => {
    const k = new Set(r.map(heading));
    return k.has('text') && (k.has('correct') || k.has('wrong'));
  });
  const kinds: (Kind | null)[] = [];
  if (top >= 0) {
    // عنوان يمتد فوق أعمدة عدة يُكتب في أولها وحده
    let last: Kind | null = null;
    for (let i = 0; i < width; i++) {
      const cell = rows[top][i] ?? '';
      if (cell.trim()) last = heading(cell);
      kinds.push(last === 'text' && !cell.trim() ? null : last);
    }
  } else if (right) for (let i = 0; i < width; i++) kinds.push(i === 0 ? 'text' : i <= right ? 'correct' : 'wrong');
  else if (width <= 3) kinds.push('text', 'correct', 'wrong');
  else throw new ColumnsError(width);

  const data = rows.slice(top + 1);
  const used = (k: Kind) => kinds.filter((x, i) => x === k && data.some((r) => r[i]?.trim())).length;
  // إن كان للإجابات عمود واحد فقد تُكتب فيه كلها مفصولة بفواصل
  const cut = { correct: used('correct') < 2, wrong: used('wrong') < 2 };
  const parts = (cell: string, k: 'correct' | 'wrong') =>
    cell
      .split(cut[k] ? /[\n|،؛;]|,(?!\d)/ : /[\n|]/)
      .map((x) => x.replace(/^\s*[-•*]\s+/, '').replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  const out: Draft[] = [];
  for (const row of data) {
    const text = kinds.flatMap((k, i) => (k === 'text' ? [(row[i] ?? '').replace(/\s+/g, ' ').trim()] : [])).filter(Boolean).join(' ');
    const list = (k: 'correct' | 'wrong') => kinds.flatMap((x, i) => (x === k ? parts(row[i] ?? '', k) : []));
    const correct = list('correct');
    const wrong = list('wrong');
    if (!text && !correct.length && !wrong.length) continue;
    // صف بلا سؤال يكمل إجابات السؤال الذي فوقه
    const above = out.at(-1);
    if (!text && above) above.correct.push(...correct), above.wrong.push(...wrong);
    else out.push({ text, correct, wrong });
  }
  return out;
}

export function readSheet(bytes: Uint8Array, right = 0): Draft[] {
  if (bytes.length > LIMIT) throw new SheetError('الملف أكبر من 10 ميجابايت.');
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new SheetError('هذا ملف قديم (xls) أو محمي بكلمة مرور. احفظه من إكسل بصيغة xlsx، ثم أعد إدراجه.');
  const sheets = bytes[0] === 0x50 && bytes[1] === 0x4b ? sheetsOf(bytes) : [splitCells(decode(bytes))];
  let problem: unknown;
  for (const rows of sheets) {
    try {
      const list = draftsFrom(rows, right);
      if (list.length) return list;
    } catch (e) {
      problem ??= e;
    }
  }
  throw problem ?? new SheetError('لا توجد أسئلة في هذا الملف.');
}

// ---------- كتابة الملف ----------

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function letter(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** ملف إكسل فيه هذه الأسئلة، لكل إجابة خلية. */
export function writeSheet(list: Draft[]): Uint8Array {
  const most = (k: 'correct' | 'wrong') => Math.max(5, ...list.map((q) => q[k].length));
  const [right, wrong] = [most('correct'), most('wrong')];
  const fill = (a: string[], n: number) => Array.from({ length: n }, (_, i) => a[i] ?? '');
  const rows = [
    ['السؤال', ...fill([], right).map((_, i) => `إجابة صحيحة ${i + 1}`), ...fill([], wrong).map((_, i) => `إجابة غير صحيحة ${i + 1}`)],
    ...list.map((q) => [q.text, ...fill(q.correct, right), ...fill(q.wrong, wrong)]),
  ];
  const style = (r: number, c: number) => (r > 0 ? 0 : c === 0 ? 1 : c <= right ? 2 : 3);
  const cells = rows.map((row, r) => `<row r="${r + 1}">${row.map((v, c) => (v ? `<c r="${letter(c)}${r + 1}" s="${style(r, c)}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>` : '')).join('')}</row>`).join('');
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pack = 'http://schemas.openxmlformats.org/package/2006';
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const color = (c: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`;
  const xf = (font: number, fillId: number) => `<xf numFmtId="0" fontId="${font}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1"/>`;
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="الأسئلة" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="12"/><name val="Arial"/></font><font><b/><sz val="12"/><name val="Arial"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${color('F3DDA8')}${color('D5E8B8')}${color('F4CDBB')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4">${xf(0, 0)}${xf(1, 2)}${xf(1, 3)}${xf(1, 4)}</cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${main}"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="46" customWidth="1"/><col min="2" max="${1 + right + wrong}" width="19" customWidth="1"/></cols><sheetData>${cells}</sheetData></worksheet>`,
  };
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, xml]) => [name, strToU8(head + xml)])));
}
