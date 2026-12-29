// يبني صفحة الاستماع dev/sounds.html ملفاً واحداً يُفتح بالنقر المزدوج: work/sounds.html
//   node tools/audio/listen.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { build } from 'vite';

const out = await build({
  configFile: false, root: process.cwd(), base: './', logLevel: 'warn', publicDir: false,
  build: { target: ['es2022', 'safari16', 'chrome107'], write: false, assetsInlineLimit: () => true, modulePreload: false, chunkSizeWarningLimit: 20000, reportCompressedSize: false, rolldownOptions: { input: 'dev/sounds.html' } },
});
const files = (Array.isArray(out) ? out : [out]).flatMap((o) => o.output);
const chunks = files.filter((f) => f.type === 'chunk');
if (chunks.length !== 1) throw new Error(`المتوقع ملف برمجي واحد، والناتج ${chunks.length}`);
const page = String(files.find((f) => f.fileName.endsWith('.html')).source);
const link = /<script type="module"[^>]*src="[^"]+"[^>]*><\/script>\s*/;
if (!link.test(page)) throw new Error('لم يوجد رابط البرنامج في الصفحة');
const html = page.replace(link, '').replace('</body>', () => `<script type="module">${chunks[0].code.replace(/<\/script/gi, '<\\/script')}</script>\n  </body>`);
mkdirSync('work', { recursive: true });
writeFileSync('work/sounds.html', html);
console.log(`work/sounds.html ${(html.length / 1024 / 1024).toFixed(2)} م.ب`);
