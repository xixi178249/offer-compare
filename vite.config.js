import { createRequire } from 'node:module';
import { defineConfig } from 'vite';

const require = createRequire(import.meta.url);
const pkg = require('./package.json');

// 纯静态 Demo：相对 base，方便直接扔到任意静态托管（Vercel / GitHub Pages 子路径）上。
export default defineConfig({
  base: './',
  // 版本号从 package.json 注入，页面上的版本永远和实际发布的一致，不靠手抄。
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    cssCodeSplit: false,
  },
  server: {
    port: 5273,
    strictPort: true,
  },
});
