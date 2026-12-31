// خادم محلي بسيط لتجربة نسخ النشر، بترويسات GitHub Pages نفسها. لا يُسمع إلا من هذا الجهاز.
// node tools/serve.mjs [منفذ]   ثم http://127.0.0.1:<منفذ>/web/  أو  /single/  أو  /dev/platform.html
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.png': 'image/png', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

/** hold(المسار) لفحص الأعطال: 'silent' لا يرسل شيئاً أبداً، و'half' يرسل نصف الملف ثم يصمت. */
export function serve(port = 0, hold = () => '') {
  const server = createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    const base = path.startsWith('/dev/') ? root : join(root, 'release');
    const file = normalize(join(base, path));
    try {
      if (!file.startsWith(base + sep)) throw new Error('خارج المجلد');
      const { size } = statSync(file);
      const how = hold(path);
      if (how === 'silent') return;
      // الدرس المعزول نطاقه null، فلا تصله الملفات إلا بهذه الترويسة. GitHub Pages يرسلها دائماً
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': size, 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
      if (how === 'half') createReadStream(file, { end: size >> 1 }).pipe(res, { end: false });
      else createReadStream(file).pipe(res);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done({ url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log((await serve(Number(process.argv[2] ?? 5210))).url);
