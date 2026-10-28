/**
 * 一条命令开一版：npm run release -- 1.12.0 "标题"
 *                      npm run release -- patch "标题"
 *                      npm run release -- minor
 *
 * 做的事：
 *   1. 改 package.json 的 version（页脚版本号由 vite 注入，不用手抄）；
 *   2. 在 CHANGELOG.md 最上面插入新小节（带空的 <!-- site --> 段和"变更"小标题）；
 *   3. 重新生成 src/data/releases.generated.js，并跑一遍 check-release；
 *   4. 打印"接下来要填哪几行"。
 *
 * 它不替你写内容——要点还是要人写。能自动的是"版本号只有一处、页面内容只有一处"。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseChangelog } from './changelog-lib.mjs';

const args = process.argv.slice(2);
const kind = args[0];
if (!kind) {
  console.error('用法：npm run release -- <1.2.3|patch|minor|major> ["标题"]');
  process.exit(1);
}

const pkgPath = 'package.json';
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const cur = pkg.version;

function bump(v, which) {
  const [a, b, c] = v.split('.').map(Number);
  if (which === 'major') return `${a + 1}.0.0`;
  if (which === 'minor') return `${a}.${b + 1}.0`;
  return `${a}.${b}.${c + 1}`;
}

const version = /^\d+\.\d+\.\d+$/.test(kind) ? kind : bump(cur, kind);
if (version === cur) {
  console.error(`✗ 新版本和当前版本一样（${cur}）`);
  process.exit(1);
}

const title = (args[1] || '').trim() || '未命名版本';

const mdPath = 'CHANGELOG.md';
const raw = readFileSync(mdPath, 'utf8');
const crlf = raw.includes('\r\n');
let md = raw.replace(/\r\n/g, '\n');

const existing = parseChangelog(md);
if (existing.some((r) => r.version === version)) {
  console.error(`✗ CHANGELOG.md 里已经有 ${version} 了`);
  process.exit(1);
}

const block = [
  `## [${version}] - ${title}`,
  '',
  '<!-- site -->',
  `- （站点「更新记录」里显示的一句话，发版前填）`,
  '<!-- /site -->',
  '',
  '### 变更',
  `- （这条会进 CHANGELOG，站点那份看上面对 site 段）`,
  '',
  '',
].join('\n');

const firstHead = md.indexOf('\n## [');
if (firstHead < 0) {
  console.error('✗ CHANGELOG.md 里找不到版本小节，先手工建一个');
  process.exit(1);
}
// 插在第一个版本小节之前，保持"从新到旧"
md = md.slice(0, firstHead + 1) + block + md.slice(firstHead + 1);

pkg.version = version;
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
writeFileSync(mdPath, crlf ? md.replace(/\n/g, '\r\n') : md, 'utf8');

console.log(`✓ package.json ${cur} → ${version}`);
console.log(`✓ CHANGELOG.md 顶部插入 ${version} - ${title}`);

try {
  execFileSync(process.execPath, ['scripts/gen-changelog.mjs'], { stdio: 'inherit' });
  execFileSync(process.execPath, ['scripts/check-release.mjs'], { stdio: 'inherit' });
} catch {
  console.error('\n✗ 生成或检查没通过，看上面的输出');
  process.exit(1);
}

console.log(`\n接下来：`);
console.log(`  1. 打开 CHANGELOG.md，把 ${version} 的 <!-- site --> 段填成 2–4 句人话（站点上显示这几句）`);
console.log('  2. npm test        # 全部测试 + 发版检查');
console.log('  3. npm run build && git commit');
