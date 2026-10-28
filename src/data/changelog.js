/**
 * 站点上的「更新记录」。
 *
 * **只有一处要改：CHANGELOG.md。** 这个文件不再手写任何版本内容，只做两件事：
 *   1. 把 vite.config.js 注入的 `__APP_VERSION__` 转出去（页脚版本号不手抄）；
 *   2. 把生成好的 `releases.generated.js` 原样转出去。
 *
 * 发版流程（README「发布流程」一节有同样一份）：
 *   npm run release -- 1.12.0 "这一版的标题"   # 改版本号 + 在 CHANGELOG 顶部插好空小节
 *   ……在 CHANGELOG.md 里把要点写进 <!-- site --> 段……
 *   npm test                                  # check-release 会抓"忘了生成"
 *
 * 为什么不再手写：1.7.0 引入「更新记录进页面」之后，发版时两边各写一份，
 * 1.10.0 那次就漏了 README 的版本行。两份手写的东西迟早会不同步，
 * 所以现在生成的那份带 "不要手改" 抬头，测试里也会比对。
 */

import { RELEASES, LATEST } from './releases.generated.js';

export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.11.0';

export { RELEASES, LATEST };
