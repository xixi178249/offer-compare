/**
 * 从 CHANGELOG.md 生成 src/data/releases.generated.js。
 * 用法：npm run gen:changelog
 *
 * 这个脚本会写一个文件；npm run dev 与 npm run build 之前会自动跑一次，
 * 所以本地永远不会看到"CHANGELOG 改了、页面没变"。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseChangelog, renderModule } from './changelog-lib.mjs';

const SRC = 'CHANGELOG.md';
const OUT = 'src/data/releases.generated.js';

const md = readFileSync(SRC, 'utf8');
const releases = parseChangelog(md);
if (!releases.length) {
  console.error(`✗ ${SRC} 里没有找到 "## [x.y.z]" 形式的版本小节`);
  process.exit(1);
}
const bad = releases.filter((r) => r.points.length === 0);
if (bad.length) {
  console.error(`✗ 这些版本没有任何要点，站点上会是空的：${bad.map((r) => r.version).join(', ')}`);
  console.error('  在对应小节里加一段 <!-- site --> - 一句话 <!-- /site -->，或至少写一组 ### 小标题 + 列表。');
  process.exit(1);
}

writeFileSync(OUT, renderModule(releases, { source: SRC }), 'utf8');
const latest = releases[0];
console.log(
  `✓ ${OUT}：${releases.length} 个版本，最新 ${latest.version} - ${latest.title}（${latest.points.length} 条要点）`,
);
