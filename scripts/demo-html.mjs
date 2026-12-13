/**
 * 把 dist/ 打成一个单文件 HTML（CSS/JS 全部内联），双击就能看，也能直接发给别人。
 * 用法：npm run demo:html（会先 build）→ 产出 offer-compare-demo.html
 * 注意：单文件里没有 og.png 等外部图片，分享用的 meta 会被去掉，其余功能一致。
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const INDEX = join(DIST, 'index.html');
const OUT = join(ROOT, 'offer-compare-demo.html');

if (!existsSync(INDEX)) {
  console.error('× 没找到 dist/index.html，先跑 npm run build');
  process.exit(1);
}

const readAsset = (href) => {
  const rel = href.replace(/^\.?\//, '');
  const path = join(DIST, rel);
  if (!existsSync(path)) throw new Error(`资源不存在：${rel}`);
  return readFileSync(path, 'utf8');
};

let html = readFileSync(INDEX, 'utf8');
let cssCount = 0;
let jsCount = 0;

// 1) 外链样式 → <style>
html = html.replace(/<link[^>]+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_m, href) => {
  cssCount += 1;
  return `<style>\n${readAsset(href)}\n</style>`;
});

// 2) 模块入口 → 内联 <script type="module">
html = html.replace(/<script([^>]*)\ssrc="([^"]+)"([^>]*)><\/script>/g, (_m, pre, src, post) => {
  jsCount += 1;
  const attrs = `${pre} ${post}`.replace(/\scrossorigin(=("|')[^"']*\2)?/g, '').trim();
  const type = /type="module"/.test(attrs) ? ' type="module"' : '';
  return `<script${type}>\n${readAsset(src)}\n</script>`;
});

// 3) 预加载与外部图片一律去掉（单文件里没有别的文件可加载）
html = html
  .replace(/<link[^>]+rel="modulepreload"[^>]*>/g, '')
  .replace(/<meta[^>]+property="og:image"[^>]*>/g, '')
  .replace(/<link[^>]+rel="icon"[^>]*>/g, (m) => (m.includes('data:') ? m : ''));

writeFileSync(OUT, html, 'utf8');

const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(0);
console.log(`✓ ${OUT}`);
console.log(`  ${cssCount} 段样式 + ${jsCount} 个脚本已内联，共 ${kb} kB`);
console.log('  这个文件不依赖服务器：双击用浏览器打开即可，数据仍只存在本机 localStorage。');
