// زمن التحميل على شبكات بطيئة، وصدق نسبة التحميل، ولقطة من شاشته.
// node tools/load-check.mjs [web|single] [ملف لقطة]
import { launch, sleep } from './cdp.mjs';
import { serve } from './serve.mjs';

const kind = process.argv[2] ?? 'web';
const server = await serve();
const NETS = { 'واي فاي 50 ميغابت': [50, 15], 'جوال 4G جيد 20 ميغابت': [20, 40], 'جوال ضعيف 5 ميغابت': [5, 90] };
for (const [name, [mbps, latency]] of Object.entries(NETS)) {
  const b = await launch();
  const p = await b.newPage();
  await p.size(844, 390, 2, true);
  await p.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: (mbps * 1e6) / 8, uploadThroughput: (mbps * 1e6) / 8 });
  const t = Date.now();
  await p.goto(`${server.url}/${kind}/#test`);
  const seen = [];
  let first = 0;
  let shot = false;
  for (;;) {
    const s = await p.eval(`({ p: document.querySelector('.loading p span')?.textContent ?? '', ready: Boolean(window.ready) })`).catch(() => ({}));
    if (s.p && !first) first = Date.now() - t;
    if (s.p && seen.at(-1)?.[1] !== s.p) seen.push([Date.now() - t, s.p]);
    if (process.argv[3] && !shot && mbps === 5 && parseInt(s.p) > 35) {
      shot = true;
      await p.shot(process.argv[3]);
    }
    if (s.ready) break;
    if (Date.now() - t > 120000) throw new Error('لم يكتمل التحميل');
    await sleep(40);
  }
  const total = Date.now() - t;
  const every = seen.filter((_, i) => i % Math.max(1, Math.ceil(seen.length / 8)) === 0).map(([ms, x]) => `${(ms / 1000).toFixed(1)}ث ${x}`);
  console.log(`${name}: ظهور شاشة التحميل ${(first / 1000).toFixed(1)} ث، والجاهزية للعب ${(total / 1000).toFixed(1)} ث\n   ${every.join(' ← ')}`);
  await b.close();
}
server.close();
process.exit(0);
