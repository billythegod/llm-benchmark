'use strict';

const fs = require('fs');
const path = require('path');
const { buildSeed } = require('./seed');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const BACKUP_FILE = path.join(DATA_DIR, 'db.backup.json');

const COLLECTIONS = ['projects', 'tasks', 'habits', 'todos', 'notes', 'focus'];

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function normalize(raw) {
  const seed = buildSeed();
  const state = raw && typeof raw === 'object' ? raw : {};
  const out = {
    version: 1,
    settings: Object.assign({}, seed.settings, state.settings || {}),
    meta: Object.assign({}, seed.meta, state.meta || {}),
  };
  for (const key of COLLECTIONS) {
    out[key] = Array.isArray(state[key]) ? state[key] : [];
  }
  return out;
}

class Store {
  constructor() {
    this.file = DB_FILE;
    this.state = null;
  }

  load() {
    ensureDirs();
    if (!fs.existsSync(this.file)) {
      this.state = normalize(buildSeed());
      this.persist();
      return this.state;
    }
    let text;
    try {
      text = fs.readFileSync(this.file, 'utf8');
    } catch (err) {
      throw new Error(`无法读取数据文件 ${this.file}: ${err.message}`);
    }
    try {
      this.state = normalize(JSON.parse(text));
    } catch (err) {
      const broken = `${this.file}.corrupt-${Date.now()}.json`;
      fs.renameSync(this.file, broken);
      console.error(`[store] 数据文件损坏，已备份到 ${broken}`);
      this.state = normalize(buildSeed());
      this.persist();
      return this.state;
    }
    // 结构补全后立即落盘，保证旧版本数据也能被升级
    this.persist();
    return this.state;
  }

  /** 原子写入：临时文件 + rename，并保留一份上一版备份 */
  persist() {
    ensureDirs();
    this.state.meta.updatedAt = new Date().toISOString();
    const json = JSON.stringify(this.state, null, 2);
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, json, 'utf8');
    try {
      if (fs.existsSync(this.file)) {
        fs.copyFileSync(this.file, BACKUP_FILE);
      }
    } catch (_) {
      /* 备份失败不影响主流程 */
    }
    fs.renameSync(tmp, this.file);
    return this.state;
  }

  replace(next) {
    this.state = normalize(next);
    this.persist();
    return this.state;
  }

  reset() {
    this.state = normalize(buildSeed());
    this.persist();
    return this.state;
  }

  collection(name) {
    if (!COLLECTIONS.includes(name)) return null;
    return this.state[name];
  }
}

module.exports = { Store, COLLECTIONS, DB_FILE, DATA_DIR };