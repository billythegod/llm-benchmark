// 存储引擎：整个库是一个 JSON 文件，运行时以内存为准，修改后防抖落盘。
// 这里只管"数据怎么存"（加载容错、迁移、原子写入、备份），不含业务规则。
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

// 项目根目录由本文件位置推导，不依赖启动时的工作目录
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DB_VERSION = 1;
export const DB_FILE = 'db.json';
export const BACKUP_DIR = 'backups';
export const DAILY_BACKUP_KEEP = 30;
export const COLLECTIONS = Object.freeze([
  'projects', 'tasks', 'routines', 'todos', 'notebooks', 'notes', 'sessions', 'events',
]);

// 防抖：最后一次修改后 200ms 落盘；一直有修改时，最多拖 2 秒也要强制落盘一次
const DEBOUNCE_MS = 200;
const MAX_DELAY_MS = 2000;

export const DEFAULT_SETTINGS = Object.freeze({
  theme: 'system', // 'system' | 'light' | 'dark'
  accent: 'indigo', // 'indigo'|'green'|'orange'|'purple'|'rose'|'graphite'
  weekStart: 1, // 1=周一 0=周日
  focus: Object.freeze({
    work: 25, shortBreak: 5, longBreak: 15, longBreakEvery: 4,
    autoStartBreaks: false, autoStartFocus: false, sound: true,
  }),
  todo: Object.freeze({ carryOver: 'ask' }), // 'ask' | 'auto' | 'never'
  onboarded: false,
});

// ---------------------------------------------------------------- 通用工具

export const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const pad = (n, len = 2) => String(n).padStart(len, '0');

// 本地时区的 YYYY-MM-DD。不能用 toISOString 拼，那是 UTC
export function localDateKey(d = new Date()) {
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 合法日期：格式对，且是真实存在的日历日（2 月 30 日之类不算）
export function isDateKey(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export const isValidClock = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

// 日期键统一按 UTC 分量换算毫秒：只做"天数"运算，避开夏令时造成的 23/25 小时日
function utcMs(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDays(dateKey, n) {
  const d = new Date(utcMs(dateKey) + n * 86400000);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function diffDays(fromKey, toKey) {
  return Math.round((utcMs(toKey) - utcMs(fromKey)) / 86400000);
}

// 星期：1=周一 … 7=周日
export function weekdayOf(dateKey) {
  return ((new Date(utcMs(dateKey)).getUTCDay() + 6) % 7) + 1;
}

function fileStamp(d) {
  return `${localDateKey(d)}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

// 日志里只允许出现相对路径：优先相对项目根目录，其次相对工作目录，都不行就只留文件名
export function relPath(absPath) {
  for (const base of [ROOT, process.cwd()]) {
    const rel = path.relative(base, absPath);
    if (rel === '') return '.';
    if (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)) {
      return rel.split(path.sep).join('/');
    }
  }
  return path.basename(absPath);
}

// 生成一个"去个人信息"函数：把文本里出现的本机绝对路径（含 file:// 形式）换成相对写法
export function createPathScrubber(...dirs) {
  const bases = [...new Set([ROOT, process.cwd(), ...dirs])]
    .filter((d) => typeof d === 'string' && path.isAbsolute(d) && d !== path.sep)
    .sort((a, b) => b.length - a.length);
  return (text) => {
    let out = String(text);
    for (const base of bases) {
      if (!out.includes(base)) continue;
      const rel = relPath(base);
      out = out.split(pathToFileURL(base).href.slice('file://'.length)).join(rel);
      out = out.split(base).join(rel);
    }
    return out;
  };
}

// ---------------------------------------------------------------- 结构与迁移

export function mergeSettings(partial) {
  const out = {};
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const fallback = DEFAULT_SETTINGS[key];
    const value = isPlainObject(partial) ? partial[key] : undefined;
    if (isPlainObject(fallback)) {
      // focus / todo：只做一层合并
      out[key] = isPlainObject(value) ? { ...fallback, ...value } : { ...fallback };
    } else if (value !== undefined && typeof value === typeof fallback) {
      // 类型对不上的值（文件损坏）一律回落到默认值
      out[key] = value;
    } else {
      out[key] = fallback;
    }
  }
  return out;
}

// 库结构是否可识别：对象 + meta 是对象 + 出现的集合都是数组。
// strict 模式（导入用）额外要求核心集合必须存在，且条目都是对象
export function isDbShape(value, { strict = false } = {}) {
  if (!isPlainObject(value) || !isPlainObject(value.meta)) return false;
  for (const col of COLLECTIONS) {
    const list = value[col];
    if (list === undefined) {
      if (strict && REQUIRED_COLLECTIONS.includes(col)) return false;
      continue;
    }
    if (!Array.isArray(list)) return false;
    if (strict && list.some((item) => !isPlainObject(item))) return false;
  }
  return true;
}
const REQUIRED_COLLECTIONS = ['projects', 'tasks', 'todos', 'notes'];

export function createEmptyDb(now = new Date()) {
  const iso = now.toISOString();
  const data = { meta: { version: DB_VERSION, createdAt: iso, updatedAt: iso }, settings: mergeSettings() };
  for (const col of COLLECTIONS) data[col] = [];
  return data;
}

// 各版本的升级步骤，键是"目标版本号"。目前只有版本 1，先把结构留好
const MIGRATIONS = Object.create(null);

function validIso(value, fallback) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : fallback;
}

// 迁移钩子：加载和导入时都会经过这里，保证结构始终完整、版本号正确
export function migrate(raw, now = new Date()) {
  const src = isPlainObject(raw) ? raw : {};
  const srcMeta = isPlainObject(src.meta) ? src.meta : {};
  const stamp = now.toISOString();
  const data = {
    meta: {
      version: DB_VERSION,
      createdAt: validIso(srcMeta.createdAt, stamp),
      updatedAt: validIso(srcMeta.updatedAt, stamp),
    },
    settings: mergeSettings(src.settings),
  };
  for (const col of COLLECTIONS) {
    data[col] = Array.isArray(src[col]) ? src[col].filter(isPlainObject) : [];
    for (const item of data[col]) {
      // 手工编辑过的导入文件可能缺 id，前端按 id 管理条目，这里补上
      if (typeof item.id !== 'string' || !item.id) item.id = crypto.randomUUID();
    }
  }
  const from = Number.isInteger(srcMeta.version) && srcMeta.version >= 0 ? srcMeta.version : DB_VERSION;
  for (let v = from; v < DB_VERSION; v += 1) MIGRATIONS[v + 1]?.(data);
  return data;
}

// ---------------------------------------------------------------- 文件操作

const serialize = (data) => JSON.stringify(data, null, 2);

// 原子写入：同目录临时文件 → fsync → rename 覆盖。中途断电只会留下临时文件，不会留下半截主文件
async function writeFileAtomic(filePath, text) {
  const tmpPath = path.join(
    path.dirname(filePath),
    `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`,
  );
  let handle = null;
  try {
    handle = await fs.open(tmpPath, 'w');
    await handle.writeFile(text, 'utf8');
    await handle.sync();
    await handle.close();
    handle = null;
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    if (handle) await handle.close().catch(() => {});
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
  await syncDir(path.dirname(filePath));
}

async function copyAtomic(src, dest) {
  const tmp = `${dest}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fs.mkdir(path.dirname(dest), { recursive: true });
  try {
    await fs.copyFile(src, tmp);
    await fs.rename(tmp, dest);
  } catch (err) {
    await fs.unlink(tmp).catch(() => {});
    throw err;
  }
}

// 目录项也要落盘，rename 之后断电才不会退回旧文件；不支持的平台直接忽略
async function syncDir(dirPath) {
  try {
    const handle = await fs.open(dirPath, 'r');
    try { await handle.sync(); } finally { await handle.close(); }
  } catch { /* 非 POSIX 或无权限时忽略 */ }
}

// 备份文件名：db-YYYY-MM-DD.json（每日）/ db-YYYY-MM-DD-HHmmss-用途.json
const BACKUP_NAME = /^db-(\d{4}-\d{2}-\d{2})(?:-(\d{6})(?:-([a-z-]+))?)?\.json$/;

function parseBackupName(name) {
  const m = BACKUP_NAME.exec(name);
  if (!m) return null;
  return { name, date: m[1], time: m[2] || null, kind: m[3] || (m[2] ? 'manual' : 'daily') };
}

async function listBackupFiles(backupDir) {
  let names;
  try {
    names = await fs.readdir(backupDir);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const out = [];
  for (const name of names) {
    const info = parseBackupName(name);
    if (!info) continue;
    const stat = await fs.stat(path.join(backupDir, name)).catch(() => null);
    if (!stat || !stat.isFile()) continue;
    out.push({ ...info, size: stat.size, modifiedAt: stat.mtime.toISOString(), mtimeMs: stat.mtimeMs });
  }
  // 新的在前
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

// 损坏的主文件先另存一份再处理，避免不可逆地丢掉用户还能手工抢救的数据
async function setAsideCorrupt(dbPath, backupDir) {
  const name = `db-${fileStamp(new Date())}-corrupt.json`;
  await fs.mkdir(backupDir, { recursive: true });
  await fs.copyFile(dbPath, path.join(backupDir, name));
  await fs.unlink(dbPath);
  return name;
}

function printWarning(lines) {
  const bar = '!'.repeat(64);
  console.log(`\n${bar}\n${lines.map((l) => `[案头][警告] ${l}`).join('\n')}\n${bar}\n`);
}

// ---------------------------------------------------------------- openStore

export async function openStore(dataDir) {
  if (typeof dataDir !== 'string' || !dataDir) throw new TypeError('openStore 需要提供数据目录');
  const dir = path.resolve(dataDir);
  const dbPath = path.join(dir, DB_FILE);
  const backupDir = path.join(dir, BACKUP_DIR);
  const scrub = createPathScrubber(dir);
  await fs.mkdir(dir, { recursive: true });

  let data;
  let recoveredFrom = null;
  // 磁盘上的主文件是否可信。缺失或损坏时不能拿它当每日备份的来源，否则会用坏文件盖掉好备份
  let diskClean = false;

  try {
    const parsed = JSON.parse(await fs.readFile(dbPath, 'utf8'));
    if (!isDbShape(parsed)) throw new Error('内容不是可识别的数据库结构');
    data = parsed;
    diskClean = true;
  } catch (err) {
    if (err.code === 'ENOENT') {
      data = createEmptyDb();
    } else {
      const aside = await setAsideCorrupt(dbPath, backupDir).catch(() => null);
      const candidates = await listBackupFiles(backupDir).catch(() => []);
      let restored = null;
      for (const info of candidates) {
        if (info.kind === 'corrupt') continue;
        try {
          const parsed = JSON.parse(await fs.readFile(path.join(backupDir, info.name), 'utf8'));
          if (!isDbShape(parsed)) continue;
          restored = { name: info.name, data: parsed };
          break;
        } catch { /* 这份备份不可用，继续试下一份 */ }
      }
      if (restored) {
        data = restored.data;
        recoveredFrom = restored.name;
      } else {
        data = createEmptyDb();
      }
      printWarning([
        `数据文件 ${relPath(dbPath)} 已损坏，无法正常读取：${scrub(err.message)}`,
        aside ? `原文件已另存为 ${relPath(path.join(backupDir, aside))}` : '原文件未能另存，请留意数据是否完整',
        restored
          ? `已从备份 ${relPath(path.join(backupDir, restored.name))} 恢复`
          : '没有可用的备份，已新建空库',
      ]);
    }
  }

  data = migrate(data);
  // 新建或恢复之后立刻把有效数据写回主文件，此后磁盘状态重新可信
  if (!diskClean) {
    await writeFileAtomic(dbPath, serialize(data));
    diskClean = true;
  }

  // ---------------------------------------------------------------- 写入调度

  const nowIso = () => new Date().toISOString();
  let dirty = false;
  let debounceTimer = null;
  let maxTimer = null;
  let queue = Promise.resolve();
  let lastBackupDay = null;

  const clearTimers = () => {
    clearTimeout(debounceTimer);
    clearTimeout(maxTimer);
    debounceTimer = null;
    maxTimer = null;
  };

  // 串行排队：无论上一次成败都接着排，保证同一文件绝不被并发写
  function enqueue(job) {
    const run = queue.then(job, job);
    queue = run.then(() => {}, () => {});
    return run;
  }

  const save = () => enqueue(doWrite).catch(reportWriteError);

  // 触发后必须把句柄置空，否则 2 秒强制落盘只会生效一次
  const onDebounce = () => { debounceTimer = null; save(); };
  const onMaxDelay = () => { maxTimer = null; save(); };

  function markDirty() {
    dirty = true;
    // 每次修改都重新计时：最后一次修改之后 200ms 落盘
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(onDebounce, DEBOUNCE_MS);
    // 第一处未保存修改开始计 2 秒，到期强制落盘
    if (maxTimer === null) maxTimer = setTimeout(onMaxDelay, MAX_DELAY_MS);
  }

  async function backupDailyIfNeeded() {
    const day = localDateKey();
    if (day === lastBackupDay) return;
    lastBackupDay = day;
    if (!diskClean) return;
    try {
      await copyAtomic(dbPath, path.join(backupDir, `db-${day}.json`));
      await pruneDailyBackups();
    } catch (err) {
      console.error(`[案头][错误] 每日备份失败：${scrub(err.message)}`);
    }
  }

  async function doWrite() {
    if (!dirty) return;
    // 先复位再序列化：写入期间若有新修改会重新置位，并排队下一次写盘
    dirty = false;
    const text = serialize(data);
    await backupDailyIfNeeded();
    try {
      await writeFileAtomic(dbPath, text);
      diskClean = true;
    } catch (err) {
      dirty = true;
      throw err;
    }
  }

  function reportWriteError(err) {
    console.error(`[案头][错误] 数据写入失败（${relPath(dbPath)}）：${scrub(err?.message ?? err)}`);
  }

  // 只保留最新 30 个每日备份。"最新"按文件名里的日期判断，不受文件复制时间影响
  async function pruneDailyBackups() {
    const daily = (await listBackupFiles(backupDir)).filter((b) => b.kind === 'daily');
    daily.sort((a, b) => a.name.localeCompare(b.name));
    for (const info of daily.slice(0, Math.max(0, daily.length - DAILY_BACKUP_KEEP))) {
      await fs.unlink(path.join(backupDir, info.name)).catch(() => {});
    }
  }

  const flush = async () => {
    for (;;) {
      // 等待写入期间可能又有新的修改并挂上定时器，每轮都重新清掉，免得留下空转的定时器
      clearTimers();
      if (!dirty) return;
      try {
        await enqueue(doWrite);
      } catch (err) {
        // 写盘失败不空转重试：报告后返回，数据仍在内存里，下次修改会再尝试
        reportWriteError(err);
        return;
      }
    }
  };

  const backup = async (reason = 'manual') => {
    // 先把内存里的修改落盘，保证备份、主文件、内存三者一致
    await flush();
    const now = new Date();
    const kind = String(reason || 'manual');
    const day = localDateKey(now);
    // 导入前的备份按约定命名为 db-日期-时间-pre-import.json
    const label = kind === 'import' ? 'pre-import' : kind.replace(/[^a-z0-9-]+/gi, '_');
    const name = kind === 'daily' ? `db-${day}.json` : `db-${fileStamp(now)}-${label}.json`;
    const text = serialize(data);
    // 全新库可能还没触发过任何保存，备份目录此时并不存在
    await fs.mkdir(backupDir, { recursive: true });
    await writeFileAtomic(path.join(backupDir, name), text);
    if (kind === 'daily') lastBackupDay = day;
    return { name, reason: kind, size: Buffer.byteLength(text), createdAt: now.toISOString() };
  };

  const listBackups = async () => (await listBackupFiles(backupDir))
    .map(({ mtimeMs, ...info }) => info);

  async function replaceAll(raw) {
    const next = migrate(raw);
    next.meta.updatedAt = nowIso();
    // 整体替换不走防抖，立刻落盘
    clearTimers();
    dirty = true;
    data = next;
    try {
      await enqueue(doWrite);
      return true;
    } catch (err) {
      reportWriteError(err);
      return false;
    }
  }

  return {
    dir,
    dbPath,
    backupDir,
    /** 启动时若从备份恢复，这里是备份文件名；否则为 null */
    recoveredFrom,
    get data() { return data; },
    /** 更新 meta.updatedAt 并安排一次保存 */
    touch() {
      data.meta.updatedAt = nowIso();
      markDirty();
    },
    /** 等待未完成的写入结束 */
    flush,
    /** 备份当前数据；reason 为 'daily' 时写每日备份名 */
    backup,
    listBackups,
    /** 用一份完整数据整体替换当前库，返回是否已成功落盘 */
    replaceAll,
  };
}
