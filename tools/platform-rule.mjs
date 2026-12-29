// يولّد PLATFORM_RULE.md: نص القاعدة، ومعه نسخة JavaScript من src/core/sacred.ts جاهزة للإضافة إلى المنصة.
// يُعاد تشغيله بعد كل تعديل في الدالة: node tools/platform-rule.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** يزيل الأنواع، ثم الفراغ الذي تتركه مكانها. */
export function toJs(ts) {
  // التصريحات التي لا يبقى منها شيء تُحذف بأسطرها أولاً
  const bare = ts.replace(/^export (?:interface \w+(?:<[^>]*>)? \{[\s\S]*?^\}|type [^;]+;)\n/gm, '');
  return stripTypeScriptTypes(bare)
    .split('\n')
    .map((line) => {
      const indent = /^ */.exec(line)[0];
      let out = '';
      let quote = '';
      // الفراغ الزائد يُحذف خارج النصوص وحدها
      for (const c of line.slice(indent.length)) {
        if (quote) {
          if (c === quote) quote = '';
        } else if (/['"`]/.test(c)) quote = c;
        else if (c === ' ' && out.endsWith(' ')) continue;
        else if (/[),;\]]/.test(c)) out = out.replace(/ +$/, '');
        out += c;
      }
      return (indent + out).trimEnd();
    })
    .join('\n')
    .replace(/(function \w+) \(/g, '$1(')
    .replace(/^\/\/ الملف مستقل.*\n/m, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export const source = () => readFileSync(join(root, 'src', 'core', 'sacred.ts'), 'utf8').replace(/\r/g, '');

const rule = (code) => `# قاعدة المنصة: النصوص الشرعية لا تُرمى ولا تُلتقط

ملف جاهز للإضافة إلى المنصة لاحقاً. لم يُعدَّل شيء في المنصة نفسها.

## القاعدة

> كل لعبة تتحرك فيها الإجابات أو تُرمى أو تُلتقط أو تسقط أو تُمحى، لا يُكتب على شيء متحرك فيها: آية أو جزء منها، أو حديث أو جزء منه، أو لفظ الجلالة أو اسم من أسماء الله الحسنى ولو داخل كلمة مركبة مثل «عبدالله» و«بالله»، أو ذكر أو دعاء، أو صيغة الصلاة على النبي ﷺ.
>
> السؤال الذي في إحدى إجاباته شيء من ذلك، صحيحةً كانت أو خاطئة، غير مناسب لهذه الألعاب **كله**. لا تُحذف منه الإجابة وحدها، ولا يُغيَّر نصها، بل يُعطى لعبة ثابتة لا رمي فيها، كالاختيار من متعدد.
>
> خانة السؤال الثابتة يجوز أن تعرض الآية أو الحديث، لأنها لا تُرمى، ويُعرض النص كما ورد بلا تعديل ولا اقتطاع.

## متى تُستعمل

قبل اختيار نوع اللعبة لكل سؤال، لا بعد بدئها:

\`\`\`js
const { accepted, rejected } = checkQuestions(questions);
// accepted: الأسئلة المناسبة لألعاب الرمي والسقوط
// rejected: [{ index, text, hits: [{ kind, why, answer, list }] }]، ولها لعبة ثابتة
\`\`\`

صيغة السؤال:

\`\`\`js
{ text: 'أيٌّ مما يأتي من أركان الإسلام؟', correct: ['الصلاة', 'الزكاة'], wrong: ['السفر'], sacred: undefined }
\`\`\`

## خانة المعلم \`sacred\`

الفحص الآلي يعرف الأقواس القرآنية ﴿ ﴾ وعلامات الوقف، ولفظ الجلالة، والأسماء الحسنى، وصيغ الذكر والدعاء والرواية، ومطالع مشهورة من الآيات والأحاديث. **ولا يعرف كل آية أو حديث**، فكلمات من آية بلا أقواس قد تمر عليه. لذلك تبقى مراجعة المعلم لازمة:

| القيمة | المعنى |
|---|---|
| \`true\` | راجعه المعلم ووجد فيه نصاً شرعياً، فيُستبعد مهما قال الفحص |
| \`false\` | راجعه المعلم وتأكد أن الألفاظ المشتركة فيه، مثل «العدل» و«السلام» و«الملك»، ليست أسماء لله. ولا تُجيز هذه القيمة لفظ الجلالة ولا الأسماء الخاصة ولا الآيات |
| غير مذكورة | لم يراجعه أحد، فيُحتاط: اللفظ المشترك وحده يُمنع |

## الأنواع التي يعيدها الفحص

| \`kind\` | المعنى |
|---|---|
| \`quran\` | آية أو جزء منها |
| \`hadith\` | حديث أو صيغة رواية |
| \`name\` | لفظ الجلالة أو اسم من الأسماء الحسنى |
| \`dhikr\` | ذكر أو دعاء |
| \`salawat\` | صيغة الصلاة على النبي ﷺ |
| \`manual\` | علَّمه المعلم بنفسه |

## الدالة

ملف مستقل بلا أي اعتماد على غيره. انسخه كما هو. وإن كانت الصفحة لا تستعمل \`<script type="module">\`، فاحذف كلمة \`export\` من أوله.

\`\`\`js
${code}
\`\`\`

---

هذا الملف مولَّد من \`src/core/sacred.ts\` بالأمر \`node tools/platform-rule.mjs\`، فيُعدَّل الأصل ثم يُعاد توليده. واختبار \`tests/platform-rule.test.ts\` يتأكد أن النسختين متطابقتان في الحكم.
`;

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const code = toJs(source());
  writeFileSync(join(root, 'PLATFORM_RULE.md'), rule(code));
  console.log(`PLATFORM_RULE.md: ${code.split('\n').length} سطراً من JavaScript`);
}
