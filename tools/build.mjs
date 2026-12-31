// يبني نسختي النشر:
//   release/web     ملفات منفصلة، تُرفع على خادم
//   release/single  ملف index.html واحد فيه كل شيء، يعمل بفتحه مباشرة
// وينسخ الأولى إلى play، وهو المجلد الذي يفتحه رابط GitHub Pages من فرع main.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const release = join(root, 'release');
const LIMIT = 15 * 1024 * 1024; // حد القسم 18 من المواصفات
const target = ['es2022', 'safari16', 'chrome107'];
// سطر النقل إلى play للصفحة المصدرية وحدها، فلو بقي في المبنية لدارت على نفسها
const sourceOnly = { name: 'source-only', transformIndexHtml: { order: 'pre', handler: (page) => {
  const cut = page.replace(/\s*<script data-source-only>.*?<\/script>/, '');
  if (cut === page) throw new Error('لم يوجد سطر النقل في index.html');
  return cut;
} } };
const base = { root, base: './', logLevel: 'warn', configFile: false, plugins: [sourceOnly] };

rmSync(release, { recursive: true, force: true });
await build({ ...base, build: { target, assetsInlineLimit: 0, modulePreload: false, chunkSizeWarningLimit: 2000, outDir: join(release, 'web') } });

// الملف الواحد لا يصحبه ملف آخر، فأيقونته الصغيرة تُكتب فيه وتُحذف الكبيرتان وبطاقة التثبيت
const inlineIcon = { name: 'inline-icon', transformIndexHtml: { order: 'pre', handler: (page) => {
  const cut = page.replace(/\s*<link rel="(?:icon"[^>]*icon-192|apple-touch-icon"[^>]*icon-180|manifest"[^>]*manifest)\.(?:png|webmanifest)" \/>/g, '')
    .replace('/icon-64.png', () => `data:image/png;base64,${readFileSync(join(root, 'public', 'icon-64.png')).toString('base64')}`);
  if (/icon-\d+\.png|webmanifest/.test(cut) || !cut.includes('data:image/png')) throw new Error('لم تدخل الأيقونة في الملف الواحد');
  return cut;
} } };
const out = await build({ ...base, plugins: [...base.plugins, inlineIcon], publicDir: false, build: { target, write: false, assetsInlineLimit: () => true, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 20000, reportCompressedSize: false } });
const files = (Array.isArray(out) ? out : [out]).flatMap((o) => o.output);
const chunks = files.filter((f) => f.type === 'chunk');
if (chunks.length !== 1) throw new Error(`المتوقع ملف برمجي واحد، والناتج ${chunks.length}`);
const text = (f) => (typeof f.source === 'string' ? f.source : Buffer.from(f.source).toString('utf8'));
const css = files.filter((f) => f.fileName.endsWith('.css')).map(text).join('\n');
let html = text(files.find((f) => f.fileName.endsWith('.html')));
const once = (pattern, make) => {
  if (!pattern.test(html)) throw new Error(`لم يوجد في الصفحة: ${pattern}`);
  html = html.replace(pattern, make); // دالة لا نص، فلا تُفسَّر علامة $ في البرنامج
};
once(/<link[^>]+rel="stylesheet"[^>]*>/, () => `<style>${css}</style>`);
once(/<script type="module"[^>]*src="[^"]+"[^>]*><\/script>\s*/, () => '');
once(/<\/body>/, () => `<script type="module">${chunks[0].code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')}</script>\n  </body>`);
once(/<head>/, () => `<head>\n    <!--\n${readFileSync(join(root, 'public', 'licenses.txt'), 'utf8').replace(/--/g, '—').trim()}\n    -->`);
if (/(src|href)="\.\/assets/.test(html)) throw new Error('بقي في الملف الواحد رابط إلى ملف خارجي');
mkdirSync(join(release, 'single'), { recursive: true });
writeFileSync(join(release, 'single', 'index.html'), html);

rmSync(join(root, 'play'), { recursive: true, force: true });
cpSync(join(release, 'web'), join(root, 'play'), { recursive: true });

const list = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(join(dir, e.name)) : [join(dir, e.name)]));
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} م.ب`;
for (const name of ['web', 'single']) {
  const all = list(join(release, name));
  const size = all.reduce((n, f) => n + statSync(f).size, 0);
  console.log(`release/${name}: ${mb(size)} في ${all.length} ملف`);
  if (name === 'web') for (const f of all.sort((a, b) => statSync(b).size - statSync(a).size).slice(0, 14)) console.log(`  ${mb(statSync(f).size).padStart(10)}  ${relative(join(release, name), f)}`);
  if (size > LIMIT) throw new Error(`release/${name} يتجاوز 15 م.ب`);
}
