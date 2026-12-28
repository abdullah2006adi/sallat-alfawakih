// متصفح Chrome بلا نافذة، بملف تعريف مؤقت خاص به، يُقاد عبر بروتوكول التصحيح. لا علاقة له بمتصفح المستخدم.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(existsSync);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch(extra = []) {
  const dir = mkdtempSync(join(tmpdir(), 'fb-chrome-'));
  const proc = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars',
    '--use-angle=d3d11', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...extra, 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = join(dir, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const [port] = readFileSync(portFile, 'utf8').split('\n');
  const close = async () => {
    try {
      const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      const ws = new WebSocket(webSocketDebuggerUrl);
      await new Promise((r) => (ws.onopen = r));
      ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    } catch {
      proc.kill();
    }
    await sleep(600);
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {}
  };
  return { newPage: () => openPage(port), close };
}

async function openPage(port) {
  const t = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  let id = 0;
  const wait = new Map();
  const logs = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id) {
      const [ok, bad] = wait.get(m.id) ?? [];
      wait.delete(m.id);
      m.error ? bad?.(new Error(m.error.message)) : ok?.(m.result);
    } else if (m.method === 'Runtime.consoleAPICalled') logs.push(`[${m.params.type}] ${m.params.args.map((a) => a.value ?? a.description ?? '').join(' ')}`);
    else if (m.method === 'Runtime.exceptionThrown') logs.push(`[exception] ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
    else if (m.method === 'Log.entryAdded') logs.push(`[${m.params.entry.level}] ${m.params.entry.text} ${m.params.entry.url ?? ''}`);
  };
  const send = (method, params = {}) => new Promise((r, j) => (wait.set(++id, [r, j]), ws.send(JSON.stringify({ id, method, params }))));
  for (const d of ['Page', 'Runtime', 'Log', 'Network']) await send(`${d}.enable`);
  const page = {
    send,
    logs,
    async size(width, height, dpr = 1, mobile = false) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile });
      await send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
    },
    goto: (url) => send('Page.navigate', { url }),
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async until(expression, ms = 30000) {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (await page.eval(`Boolean(${expression})`).catch(() => false)) return;
        await sleep(60);
      }
      throw new Error(`انتهى الانتظار: ${expression}\n${logs.slice(-12).join('\n')}`);
    },
    async shot(file, o = {}) {
      const jpg = /\.jpe?g$/.test(file);
      const r = await send('Page.captureScreenshot', { format: jpg ? 'jpeg' : 'png', ...(jpg ? { quality: o.quality ?? 90 } : {}), ...(o.clip ? { clip: { scale: 1, ...o.clip } } : {}) });
      writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
    mouse: (type, x, y, button = 'none', buttons = 0) => send('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: type === 'mouseMoved' ? 0 : 1 }),
    async click(x, y) {
      await page.mouse('mouseMoved', x, y);
      await page.mouse('mousePressed', x, y, 'left', 1);
      await page.mouse('mouseReleased', x, y, 'left', 0);
    },
    touch: (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], i) => ({ x, y, id: i })) }),
    close: () => send('Page.close').catch(() => {}),
  };
  return page;
}
