/**
 * CDP 小工具：不装 playwright，也能开一个 headless Edge 跑断言、截图、读 DOM。
 * 只依赖 node 内置 WebSocket（node ≥ 22）与 fetch。
 */
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

const EDGE = process.env.OC_EDGE || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pageWs(port) {
  for (let i = 0; i < 20; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch {
      /* 还没起来 */
    }
    await sleep(300);
  }
  throw new Error('CDP 没起来（Edge 路径可以用 OC_EDGE 覆盖）');
}

/**
 * @param {{port?:number,width?:number,height?:number,userDataDir?:string}} opts
 */
export async function launch(opts = {}) {
  const port = opts.port || 9445 + Math.floor(Math.random() * 40);
  const width = opts.width || 1440;
  const height = opts.height || 900;
  const userDataDir = opts.userDataDir || `${process.env.TEMP}\\oc-cdp-${randomUUID().slice(0, 8)}`;

  const proc = spawn(
    EDGE,
    [
      '--headless=new',
      '--disable-gpu',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  const ws = new WebSocket(await pageWs(port));
  const pending = new Map();
  const errors = [];
  let seq = 0;

  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message} (${JSON.stringify(msg.error.data ?? '')})`));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(`exception: ${d.exception?.description || d.text}`);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push(`console.error: ${msg.params.args.map((a) => a.value ?? a.description ?? a.type).join(' ')}`);
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      errors.push(`log: ${msg.params.entry.text}`);
    }
  });

  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = (seq += 1);
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params }));
    });

  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  await call('Page.enable');
  await call('Runtime.enable');
  await call('Log.enable');
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  const api = {
    call,
    errors,
    /** 在页面里跑一段表达式，返回它的值（按值传回） */
    async evalJs(expression) {
      const r = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result?.value;
    },
    /** 导航并等页面稳定 */
    async goto(url, waitMs = 2600) {
      await call('Page.navigate', { url });
      await sleep(waitMs);
    },
    /** 整页截图（超过视口也能拍全） */
    async shot(file, { full = true } = {}) {
      let h = height;
      if (full) {
        const m = await call('Page.getLayoutMetrics');
        h = Math.min(12000, Math.ceil(m.cssContentSize.height));
        await call('Emulation.setDeviceMetricsOverride', { width, height: h, deviceScaleFactor: 1, mobile: false });
        await sleep(500);
      }
      const s = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      writeFileSync(file, Buffer.from(s.data, 'base64'));
      return `${file} ${width}x${h}`;
    },
    async setMedia(media) {
      await call('Emulation.setEmulatedMedia', { media });
    },
    async close() {
      try {
        ws.close();
      } catch {
        /* 已经断了 */
      }
      proc.kill();
    },
  };

  return api;
}
