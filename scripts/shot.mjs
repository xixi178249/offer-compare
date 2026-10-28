/**
 * 整页截图（含超出视口部分），比 Edge --screenshot 更可靠；走 CDP，不需要装 playwright。
 * 用法：node scripts/shot.mjs "http://localhost:5273/#step=4" shots/x.png [width] [print] [fresh]
 *   print —— 模拟打印媒体；fresh —— 先清 localStorage 再重进（拍"第一次打开"的样子）
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const PORT = 9445;
const target = process.argv[2];
const out = process.argv[3];
const WIDTH = Number(process.argv[4] || 1440);
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

const proc = spawn(
  EDGE,
  [
    '--headless=new',
    '--disable-gpu',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${process.env.TEMP}\\oc-cdp2`,
    '--no-first-run',
    'about:blank',
  ],
  { stdio: 'ignore' },
);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pageWs() {
  for (let i = 0; i < 20; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(300);
  }
  throw new Error('CDP 没起来');
}

const ws = new WebSocket(await pageWs());
const pending = new Map();
let id = 0;
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg.result);
    pending.delete(msg.id);
  }
});
const call = (method, params = {}) =>
  new Promise((resolve) => {
    const n = (id += 1);
    pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });

await new Promise((r) => ws.addEventListener('open', r, { once: true }));
await call('Page.enable');
if (process.argv[5] === 'print') {
  await call('Emulation.setEmulatedMedia', { media: 'print' });
}
await call('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: 900, deviceScaleFactor: 1, mobile: false });
await call('Page.navigate', { url: target });
await sleep(2600);
// 可选第 6 个参数 fresh：清掉 localStorage 再重进，用来拍"第一次打开"的样子
if (process.argv[6] === 'fresh') {
  await call('Runtime.evaluate', { expression: 'localStorage.clear()' });
  await call('Page.navigate', { url: 'about:blank' });
  await sleep(300);
  await call('Page.navigate', { url: target });
  await sleep(2600);
}
const m = await call('Page.getLayoutMetrics');
const h = Math.min(12000, Math.ceil(m.cssContentSize.height));
await call('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: h, deviceScaleFactor: 1, mobile: false });
await sleep(600);
const shot = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log(`${out} ${WIDTH}x${h}`);
ws.close();
proc.kill();
process.exit(0);
