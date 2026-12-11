import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDatabase, pruneBackups, writeBackup } from './db.js';
import { createRepo } from './repo.js';
import { buildRoutes } from './routes.js';
import { createRouter } from './router.js';
import { createHandler } from './app.js';
import { fileStamp, localDateString } from './time.js';

export const PROJECT_ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC_DIR = path.join(PROJECT_ROOT, 'public');

/**
 * Opens the database, takes the daily automatic backup and starts the HTTP server.
 * Returns { url, port, dataFile, close() }.
 */
export async function startServer({ dataDir, port = 3939, host = '127.0.0.1' }) {
  const { db, file } = openDatabase(dataDir);
  const backupDir = path.join(dataDir, 'backups');
  const repo = createRepo(db);

  // One automatic backup per calendar day; the newest 30 are kept.
  try {
    const dailyName = `auto-${localDateString()}.db`;
    if (!fs.existsSync(path.join(backupDir, dailyName))) writeBackup(db, backupDir, dailyName);
    pruneBackups(backupDir, 'auto-', 30);
  } catch (err) {
    console.warn(`自动备份失败：${err.message}`);
  }

  const router = createRouter(
    buildRoutes({
      repo,
      dataFile: path.relative(PROJECT_ROOT, file),
      backupBeforeImport: () => {
        writeBackup(db, backupDir, `before-import-${fileStamp()}.db`);
        pruneBackups(backupDir, 'before-import-', 20);
      },
    }),
  );
  const server = http.createServer(createHandler({ router, publicDir: PUBLIC_DIR }));

  try {
    await new Promise((resolve, reject) => {
      const onError = (err) => reject(err);
      server.once('error', onError);
      server.listen(port, host, () => {
        server.off('error', onError);
        resolve();
      });
    });
  } catch (err) {
    db.close();
    throw err;
  }

  let closed = false;
  return {
    port: server.address().port,
    url: `http://${host}:${server.address().port}`,
    dataFile: file,
    async close() {
      if (closed) return;
      closed = true;
      await new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
      db.close();
    },
  };
}
