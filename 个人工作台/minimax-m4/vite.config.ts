import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 前端构建配置。开发时由 server/index.js 以中间件模式挂载 Vite，
// 生产时构建产物输出到 dist/，由同一个 Node 服务托管。
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
  },
});
