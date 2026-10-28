/**
 * 检查「发版时有没有漏改」。
 *
 * 四件事，全部是"同一件事实只能有一处手写"的守卫：
 *   1. package.json 的 version === CHANGELOG.md 最新那条版本；
 *   2. src/data/releases.generated.js 与"现在重新生成会得到的内容"一致
 *      （不一致就是忘了跑 npm run gen:changelog）；
 *   3. README 里写的当前版本与 package.json 一致（这是 1.10.0 真漏过的）；
 *   4. src/data/changelog.js 不许再出现手写的版本字面量（防止有人又加回去）。
 *
 * 这个脚本被放在 npm test 的第一段：它挂了，说明站点内容和发版记录已经不一致了。
 */
import { readFileSync } from 'node:fs';
import { parseChangelog, renderModule } from './changelog-lib.mjs';

const problems = [];
const ok = [];

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const version = pkg.version;

/* 1. CHANGELOG 最新版本 === package.json version */
const md = readFileSync('CHANGELOG.md', 'utf8');
const releases = parseChangelog(md);
if (!releases.length) {
  problems.push('CHANGELOG.md 里没有 "## [x.y.z]" 版本小节');
} else if (releases[0].version !== version) {
  problems.push(
    `package.json 是 ${version}，但 CHANGELOG.md 最新一条是 ${releases[0].version}` +
      '（要么漏了 CHANGELOG 小节，要么忘了改 version）',
  );
} else {
  ok.push(`版本一致：${version}`);
}

/* 2. 生成物是否最新 */
const want = renderModule(releases, { source: 'CHANGELOG.md' });
let have = '';
try {
  have = readFileSync('src/data/releases.generated.js', 'utf8');
} catch {
  problems.push('src/data/releases.generated.js 不存在，先跑 npm run gen:changelog');
}
if (have && have.replace(/\r\n/g, '\n') !== want.replace(/\r\n/g, '\n')) {
  problems.push('src/data/releases.generated.js 与 CHANGELOG.md 不同步，跑一下 npm run gen:changelog');
} else if (have) {
  ok.push(`生成物是最新的：${releases.length} 个版本`);
}

/* 3. README 里那句"当前版本 **x.y.z**" */
try {
  const readme = readFileSync('README.md', 'utf8');
  const m = readme.match(/当前版本\s*\**\s*([0-9]+\.[0-9]+\.[0-9]+)/);
  if (!m) {
    ok.push('README 里没有写当前版本（不检查）');
  } else if (m[1] !== version) {
    problems.push(`README 写的当前版本是 ${m[1]}，package.json 是 ${version}`);
  } else {
    ok.push(`README 版本一致：${m[1]}`);
  }
} catch {
  ok.push('没有 README（不检查）');
}

/* 4. 不许回退成手写 */
const shim = readFileSync('src/data/changelog.js', 'utf8');
if (/\bversion:\s*['"][0-9]+\.[0-9]+\.[0-9]+['"]/.test(shim)) {
  problems.push('src/data/changelog.js 里又出现了手写的 version 字面量——版本内容只能来自 CHANGELOG.md');
} else {
  ok.push('站点更新记录没有手写残留');
}

if (problems.length) {
  console.error('✗ 发版记录不同步：');
  problems.forEach((p) => console.error(`  - ${p}`));
  console.error('\n修法通常是：npm run gen:changelog');
  process.exit(1);
}
ok.forEach((line) => console.log(`  ✓ ${line}`));
console.log(`\n✓ check-release 通过（${ok.length} 项）`);
