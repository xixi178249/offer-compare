/**
 * 把 CHANGELOG.md 解析成站点要的结构，再渲染成一个 ES 模块。
 *
 * 为什么要有这个文件：以前「更新记录」有两份——CHANGELOG.md 和 src/data/changelog.js，
 * 发版时两边都要手写，一忘就不同步。现在只有一个源：CHANGELOG.md。
 * 站点上的「更新记录」由 npm run gen:changelog 生成，npm test 里会检查是否同步。
 *
 * 约定：每个版本小节下可以放一段站点摘要，夹在两行注释之间：
 *
 *   ## [1.12.0] - 标题
 *   <!-- site -->
 *   - 站点上显示的第一句
 *   - 第二句
 *   <!-- /site -->
 *
 * 没写这段就退化成"取第一组小标题下的前三条"，并且会截断。
 */

const SITE_OPEN = '<!-- site -->';
const SITE_CLOSE = '<!-- /site -->';

/** 去掉 markdown 记号，留下能直接显示的中文 */
export function plainText(line) {
  return line
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') // [文字](链接) → 文字
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/^\s*[-*]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** `1.8.0 - 2026-10-27` / `1.5.0 — 2026-10-27 · 遗留清理` 都能认 */
function parseHeading(rest) {
  // 行尾可能写成 "- 标题"、"— 2026-10-27 · 标题"、"· 标题"，先切掉开头的分隔符再拆
  const cleaned = rest.replace(/^[\s—–\-·]+/, '').trim();
  const parts = cleaned
    .split(/[—–]|(?<=\s)-(?=\s)|·/)
    .map((x) => x.trim())
    .filter(Boolean);
  const date = parts.find((p) => /^\d{4}-\d{2}-\d{2}$/.test(p)) || '';
  const named = parts.filter((p) => p !== date).join(' · ');
  return { title: named, date };
}

/** 取某一版本小节里「第一组小标题」下的列表项，作为没有 site 段时的兜底 */
function fallbackPoints(body) {
  const lines = body.split('\n');
  const start = lines.findIndex((l) => /^###\s/.test(l));
  if (start < 0) return [];
  const picked = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^#{2,3}\s/.test(line)) break;
    if (/^\s*[-*]\s+/.test(line)) picked.push(plainText(line));
  }
  return picked;
}

/**
 * @param {string} md CHANGELOG.md 的全文
 * @returns {{version:string,title:string,date:string,points:string[]}[]} 从新到旧
 */
export function parseChangelog(md) {
  const text = md.replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const heads = [];
  lines.forEach((line, i) => {
    const m = line.match(/^##\s+\[([0-9]+\.[0-9]+\.[0-9]+)\]\s*(.*)$/);
    if (m) heads.push({ version: m[1], rest: m[2] || '', line: i });
  });

  return heads.map((h, idx) => {
    const end = idx + 1 < heads.length ? heads[idx + 1].line : lines.length;
    const body = lines.slice(h.line + 1, end).join('\n');
    const { title, date } = parseHeading(h.rest);

    let points = [];
    const open = body.indexOf(SITE_OPEN);
    const close = body.indexOf(SITE_CLOSE);
    if (open >= 0 && close > open) {
      points = body
        .slice(open + SITE_OPEN.length, close)
        .split('\n')
        .filter((l) => /^\s*[-*]\s+/.test(l))
        .map(plainText)
        .filter(Boolean);
    }
    if (!points.length) points = fallbackPoints(body);

    return {
      version: h.version,
      title: title || '未命名版本',
      date,
      points: points.slice(0, 6),
    };
  });
}

/** 渲染 src/data/releases.generated.js 的内容 */
export function renderModule(releases, { source = 'CHANGELOG.md' } = {}) {
  const items = releases
    .map((r) => {
      const pts = r.points.map((p) => `      ${JSON.stringify(p)},`).join('\n');
      const date = r.date ? `\n    date: ${JSON.stringify(r.date)},` : '';
      return `  {\n    version: ${JSON.stringify(r.version)},\n    title: ${JSON.stringify(r.title)},${date}\n    points: [\n${pts}\n    ],\n  },`;
    })
    .join('\n');
  return [
    '/**',
    ` * 由 scripts/gen-changelog.mjs 从 ${source} 生成——**不要手改**。`,
    ' *',
    ' * 站点「更新记录」的内容只有这一个来源；改 CHANGELOG.md 后跑：',
    ' *   npm run gen:changelog',
    ' * 忘了跑也没关系：npm test 里的 check-release 会报错，CI 也会红。',
    ' */',
    '',
    `export const RELEASES = [`,
    items,
    '];',
    '',
    'export const LATEST = RELEASES[0];',
    '',
  ].join('\n');
}
