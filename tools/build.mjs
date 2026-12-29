// يبني نسختي النشر:
//   release/web     ملفات منفصلة، تُرفع على خادم
//   release/single  ملف index.html واحد فيه كل شيء، يعمل بفتحه مباشرة
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const release = join(root, 'release');
const LIMIT = 15 * 1024 * 1024; // حد القسم 18 من المواصفات
const target = ['es2022', 'safari16', 'chrome107'];
const base = { root, base: './', logLevel: 'warn', configFile: false };

rmSync(release, { recursive: true, force: true });
await build({ ...base, build: { target, assetsInlineLimit: 0, modulePreload: false, chunkSizeWarningLimit: 2000, outDir: join(release, 'web') } });

const out = await build({ ...base, publicDir: false, build: { target, write: false, assetsInlineLimit: () => true, cssCodeSplit: false, modulePreload: false, chunkSizeWarningLimit: 20000, reportCompressedSize: false } });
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

const list = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(join(dir, e.name)) : [join(dir, e.name)]));
const mb = (n) => `${(n / 1024 / 1024).toFixed(2)} م.ب`;
for (const name of ['web', 'single']) {
  const all = list(join(release, name));
  const size = all.reduce((n, f) => n + statSync(f).size, 0);
  console.log(`release/${name}: ${mb(size)} في ${all.length} ملف`);
  if (name === 'web') for (const f of all.sort((a, b) => statSync(b).size - statSync(a).size).slice(0, 14)) console.log(`  ${mb(statSync(f).size).padStart(10)}  ${relative(join(release, name), f)}`);
  if (size > LIMIT) throw new Error(`release/${name} يتجاوز 15 م.ب`);
}
