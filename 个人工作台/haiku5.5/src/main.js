import path from 'node:path';
import { PROJECT_ROOT, startServer } from './server.js';

const port = Number(process.env.PORT) || 3939;
const dataDir = process.env.WORKBENCH_DATA_DIR
  ? path.resolve(process.env.WORKBENCH_DATA_DIR)
  : path.join(PROJECT_ROOT, 'data');

let app;
try {
  app = await startServer({ dataDir, port });
} catch (err) {
  if (err.code === 'EADDRINUSE') {
    console.error(`端口 ${port} 已被占用。如果工作台已经在运行，直接打开 http://127.0.0.1:${port} 即可。`);
  } else {
    console.error(`启动失败：${err.message}`);
  }
  process.exit(1);
}

console.log(`工作台已启动：${app.url}`);
console.log(`数据文件：${path.relative(process.cwd(), app.dataFile) || app.dataFile}`);
console.log('按 Ctrl+C 停止。');

const shutdown = async () => {
  await app.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
