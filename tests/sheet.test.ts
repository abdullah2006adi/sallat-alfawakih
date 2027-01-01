// إدراج الأسئلة من إكسل وتنزيلها، وما يُقال عن السؤال الناقص أو غير الصالح للرمي.
import { strFromU8, strToU8, unzipSync, zipSync } from 'three/addons/libs/fflate.module.js';
import { describe, expect, it } from 'vitest';
import { draftsOf, parseLesson, SAMPLE_LESSON, type Draft } from '../src/core/questions';
import { ColumnsError, draftsFrom, readSheet, SheetError, splitCells, writeSheet } from '../src/core/sheet';
import { problemOf } from '../src/ui/editor';

const q = (text: string, correct: string[], wrong: string[]): Draft => ({ text, correct, wrong });
const two = [q('أيٌّ من الحواس؟', ['السمع', 'البصر'], ['المشي', 'النوم']), q('أيٌّ من الفصول؟', ['الصيف'], ['الليل'])];

/** ملف كما يكتبه إكسل: نصوص مشتركة وأرقام وصف عناوين مدموج. */
function excel(sheet: string, strings: string[]): Uint8Array {
  const x = (s: string) => strToU8(`<?xml version="1.0"?>${s}`);
  return zipSync({
    'xl/workbook.xml': x('<workbook xmlns:r="r"><sheets><sheet name="1" sheetId="1" r:id="rId3"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': x('<Relationships><Relationship Id="rId3" Target="worksheets/sheet7.xml"/></Relationships>'),
    'xl/sharedStrings.xml': x(`<sst>${strings.map((s) => `<si>${s}</si>`).join('')}</sst>`),
    'xl/worksheets/sheet7.xml': x(`<worksheet><sheetData>${sheet}</sheetData></worksheet>`),
  });
}

describe('إكسل', () => {
  it('ما يُنزَّل يُدرج كما هو', () => {
    const list = [...draftsOf(SAMPLE_LESSON), q('5 < 7 & "نعم"؟', ['أ، ب', '3.5'], ['<لا>', "'كلا'"])];
    expect(readSheet(writeSheet(list))).toEqual(list);
    expect(strFromU8(unzipSync(writeSheet([]))['xl/worksheets/sheet1.xml'])).toContain('إجابة غير صحيحة 5');
  });

  it('نصوص مشتركة مجزأة وأرقام وخلايا متروكة وعنوان مدموج', () => {
    const file = excel(
      '<row r="1"><c r="A1" t="s"><v>0</v></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" t="s"><v>2</v></c><c r="C3" s="4"/><c r="D3" t="s"><v>3</v></c></row>' +
        '<row r="4"><c r="A4" t="s"><v>4</v></c><c r="B4"><v>0.30000000000000004</v></c><c r="C4"><v>12</v></c><c r="D4" t="str"><f>A1</f><v>سبعة</v></c></row>',
      ['<t>قائمة الدرس</t>', '<t>السؤال</t>', '<t>الإجابات الصحيحة</t>', '<t>الإجابات غير الصحيحة</t>', '<r><t xml:space="preserve">أيّ </t></r><r><rPr><b/></rPr><t>عدد؟</t></r><rPh sb="0" eb="1"><t>x</t></rPh>'],
    );
    expect(readSheet(file)).toEqual([q('أيّ عدد؟', ['0.3', '12'], ['سبعة'])]);
  });

  it('كل الإجابات في خلية واحدة، أو في أعمدة', () => {
    expect(draftsFrom([['السؤال', 'الصحيحة', 'الخاطئة'], ['أيٌّ من الحواس؟', 'السمع، البصر', 'المشي\nالنوم'], ['أيٌّ من الفصول؟', 'الصيف', 'الليل']])).toEqual(two);
    expect(draftsFrom([['أيٌّ من الحواس؟', 'السمع، البصر', 'المشي، النوم']])).toEqual([two[0]]);
    expect(draftsFrom([['السؤال', 'صحيحة 1', 'صحيحة 2', 'خطأ 1', 'خطأ 2'], ['س؟', 'أحمر، فاتح', 'أزرق', 'كرسي', 'باب']])).toEqual([q('س؟', ['أحمر، فاتح', 'أزرق'], ['كرسي', 'باب'])]);
  });

  it('صف بلا سؤال يكمل ما فوقه', () => {
    expect(draftsFrom([['السؤال', 'الإجابة الصحيحة', 'الإجابة الخاطئة'], ['أيٌّ من الحواس؟', 'السمع', 'المشي'], ['', 'البصر', 'النوم'], ['', '', '']])).toEqual([two[0]]);
  });

  it('خلايا منسوخة وملفات نصية', () => {
    expect(draftsFrom(splitCells('أيٌّ من الحواس؟\t"السمع\nالبصر"\tالمشي، النوم\r\nأيٌّ من الفصول؟\tالصيف\tالليل\r\n'))).toEqual(two);
    expect(readSheet(strToU8('\uFEFFالسؤال;الصحيحة;الخاطئة\r\nس؟;نعم;لا\r\n'))).toEqual([q('س؟', ['نعم'], ['لا'])]);
    // «س,ص,ل» بترميز ويندوز العربي
    expect(readSheet(new Uint8Array([0xd3, 0x2c, 0xd5, 0x2c, 0xe1]))).toEqual([q('س', ['ص'], ['ل'])]);
  });

  it('أعمدة كثيرة بلا عناوين: يُسأل عن عدد الصحيح', () => {
    const rows = splitCells('أيٌّ من الحواس؟\tالسمع\tالبصر\tالمشي\tالنوم\r\nأيٌّ من الفصول؟\tالصيف\t\tالليل\t\r\n', '\t');
    expect(() => draftsFrom(rows)).toThrow(ColumnsError);
    expect(draftsFrom(rows, 2)).toEqual(two);
  });
  it('فاصلة في عمود واحد منسوخ لا تقسمه', () => {
    expect(draftsFrom(splitCells('ما الأصح, هذا أم ذاك؟', '\t'))).toEqual([q('ما الأصح, هذا أم ذاك؟', [], [])]);
  });

  it('رسالة مفهومة لكل ملف لا يُقرأ', () => {
    const why = (b: Uint8Array) => {
      try {
        readSheet(b);
      } catch (e) {
        expect(e).toBeInstanceOf(SheetError);
        return (e as Error).message;
      }
      return '';
    };
    expect(why(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toContain('xls');
    expect(why(new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]))).toContain('تعذرت');
    expect(why(zipSync({ 'word/document.xml': strToU8('<a/>') }))).toContain('ليس ملف إكسل');
    expect(why(strToU8(''))).toContain('لا توجد أسئلة');
    expect(why(strToU8('س,1,2,3,4'))).toContain('عناوين');
  });
});

describe('السؤال في شاشة التعديل', () => {
  it('النموذج الأصلي سليم كله', () => {
    for (const d of draftsOf(SAMPLE_LESSON)) expect(problemOf(d)).toBeNull();
    expect(parseLesson({ questions: draftsOf(SAMPLE_LESSON) }).questions).toHaveLength(3);
  });
  it('الناقص يُذكر سببه', () => {
    expect(problemOf(q('س؟', ['نعم'], []))).toMatchObject({ sacred: false, allow: false });
    expect(problemOf(q('', ['نعم'], ['لا']))?.message).toContain('نص السؤال');
  });
  it('النص الشرعي لا يُجاز، واللفظ المشترك يُجاز بعد المراجعة', () => {
    expect(problemOf(q('س؟', ['سبحان الله'], ['لا']))).toMatchObject({ sacred: true, allow: false });
    expect(problemOf(q('س؟', ['العدل'], ['الظلم']))).toMatchObject({ sacred: true, allow: true });
    expect(problemOf({ ...q('س؟', ['العدل'], ['الظلم']), sacred: false })).toBeNull();
  });
});
