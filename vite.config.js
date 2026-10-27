import { defineConfig } from 'vite';

// 纯静态 Demo：相对 base，方便直接扔到任意静态托管（Vercel / GitHub Pages 子路径）上。
export default defineConfig({
  base: './',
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
