// 个人工作台 · 本地服务（零依赖，仅 Node.js 标准库）
// 启动：npm start  或  node server.js   然后打开 http://127.0.0.1:4173
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'db.json');
const PORT = Number(process.env.PORT || 4173);
const HOST = '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
};

function uid(p) { return p + '_' + crypto.randomUUID().slice(0, 8); }
function dstr(offsetDays = 0) {
  const d = new Date(); d.setDate(d.getDate() + offsetDays);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function nowISO(offsetMs = 0) { return new Date(Date.now() + offsetMs).toISOString(); }

function seedState() {
  const t1 = uid('task'), t2 = uid('task'), t3 = uid('task'), t4 = uid('task'), t5 = uid('task'), t6 = uid('task');
  return {
    version: 1,
    settings: { name: '', theme: 'auto', focusMinutes: 25 },
    tasks: [
      { id: t1, title: '整理本周工作进展并发出周报', desc: '汇总本周完成的事项、遇到的问题和下周计划，控制在一页以内。',
        status: 'doing', priority: 'high', due: dstr(0), project: '工作', tags: ['周报'],
        subtasks: [ { id: uid('sub'), title: '列出已完成事项', done: true }, { id: uid('sub'), title: '对齐下周计划', done: false }, { id: uid('sub'), title: '发出并确认收悉', done: false } ],
        createdAt: nowISO(-864e5 * 2), updatedAt: nowISO(-36e5 * 3), completedAt: null },
      { id: t2, title: '准备下次会议材料', desc: '议程、背景资料和待决策事项提前一天发给参会人。',
        status: 'todo', priority: 'med', due: dstr(1), project: '工作', tags: ['会议'],
        subtasks: [ { id: uid('sub'), title: '确认议程', done: false }, { id: uid('sub'), title: '整理附件', done: false } ],
        createdAt: nowISO(-864e5), updatedAt: nowISO(-864e5), completedAt: null },
      { id: t3, title: '回复积压的邮件（3 封）', desc: '',
        status: 'todo', priority: 'high', due: dstr(-1), project: '工作', tags: ['邮件'],
        subtasks: [], createdAt: nowISO(-864e5 * 3), updatedAt: nowISO(-864e5 * 2), completedAt: null },
      { id: t4, title: '制定下月学习计划', desc: '选定一本书 + 一个专题，每周留出两个晚上。',
        status: 'todo', priority: 'low', due: dstr(4), project: '学习', tags: ['计划'],
        subtasks: [ { id: uid('sub'), title: '选定阅读材料', done: true } ],
        createdAt: nowISO(-864e5 * 4), updatedAt: nowISO(-864e5 * 4), completedAt: null },
      { id: t5, title: '预订出行住宿', desc: '比较位置和退改政策，优先选交通方便的。',
        status: 'done', priority: 'med', due: dstr(-1), project: '生活', tags: ['出行'],
        subtasks: [], createdAt: nowISO(-864e5 * 6), updatedAt: nowISO(-864e5), completedAt: nowISO(-864e5) },
      { id: t6, title: '整理桌面与文件柜', desc: '只保留本周要用的东西，其余归档。',
        status: 'todo', priority: 'low', due: dstr(2), project: '生活', tags: [],
        subtasks: [], createdAt: nowISO(-36e5 * 5), updatedAt: nowISO(-36e5 * 5), completedAt: null },
    ],
    dailyItems: [
      { id: uid('day'), date: dstr(0), text: '查看并确认今日日程', time: '09:00', done: true, createdAt: nowISO(-36e5 * 2) },
      { id: uid('day'), date: dstr(0), text: '午后散步 15 分钟', time: '13:30', done: false, createdAt: nowISO(-36e5 * 2) },
      { id: uid('day'), date: dstr(0), text: '睡前写三行复盘', time: '22:00', done: false, createdAt: nowISO(-36e5 * 2) },
    ],
    routines: [
      { id: uid('r'), text: '起床后喝水并活动身体', time: '07:30' },
      { id: uid('r'), text: '查看今日计划，挑出最重要的一件事', time: '09:00' },
      { id: uid('r'), text: '晚间复盘：记下今天完成的一件事', time: '22:00' },
    ],
    routineChecks: {},
    dayNotes: { [dstr(0)]: '今天先把周报发出去，再处理邮件。下午留半小时不被打扰。' },
    notes: [
      { id: uid('note'), title: '会议纪要模板', pinned: true, tags: ['模板', '工作'], color: '',
        content: '# 会议纪要：标题与日期\n\n## 决议\n- \n\n## 待办\n- [ ] 负责人 ___，截止 ___\n\n## 备注\n无',
        createdAt: nowISO(-864e5 * 3), updatedAt: nowISO(-864e5) },
      { id: uid('note'), title: '阅读笔记：如何做决定', pinned: false, tags: ['阅读'], color: '',
        content: '## 一句话总结\n不纠结于「完美选项」，先定下判断标准，再比较选项。\n\n## 标准\n1. 是否符合长期目标\n2. 最坏情况能否接受\n3. 是否可逆\n\n> 可逆的决定可以快一点，难逆转的决定值得多想想。',
        createdAt: nowISO(-864e5 * 5), updatedAt: nowISO(-864e5 * 2) },
      { id: uid('note'), title: '出行清单', pinned: false, tags: ['生活'], color: '',
        content: '- 身份证件与充电器\n- 常用药\n- [ ] 提前值机\n- [ ] 下载离线地图',
        createdAt: nowISO(-864e5 * 7), updatedAt: nowISO(-864e5 * 4) },
    ],
    focusSessions: [],
  };
}

function sanitizeState(raw) {
  const s = (raw && typeof raw === 'object') ? raw : {};
  const arr = (v) => (Array.isArray(v) ? v : []);
  const st = {
    version: 1,
    settings: Object.assign({ name: '', theme: 'auto', focusMinutes: 25 }, s.settings || {}),
    tasks: arr(s.tasks),
    dailyItems: arr(s.dailyItems),
    routines: arr(s.routines),
    routineChecks: (s.routineChecks && typeof s.routineChecks === 'object') ? s.routineChecks : {},
    dayNotes: (s.dayNotes && typeof s.dayNotes === 'object') ? s.dayNotes : {},
    notes: arr(s.notes),
    focusSessions: arr(s.focusSessions),
  };
  if (!['light', 'dark', 'auto'].includes(st.settings.theme)) st.settings.theme = 'auto';
  return st;
}

function ensureData() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(seedState(), null, 2), 'utf8');
  }
}

function readState() {
  ensureData();
  try {
    return sanitizeState(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')));
  } catch {
    // 数据文件损坏时不覆盖原始文件，先备份再用种子恢复
    try { fs.copyFileSync(DATA_FILE, DATA_FILE + '.broken-' + Date.now()); } catch {}
    const seed = seedState();
    fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2), 'utf8');
    return seed;
  }
}

function writeState(state) {
  ensureData();
  const payload = JSON.stringify(sanitizeState(state), null, 2);
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, payload, 'utf8');
  if (fs.existsSync(DATA_FILE)) {
    try { fs.copyFileSync(DATA_FILE, DATA_FILE + '.bak'); } catch {}
  }
  fs.renameSync(tmp, DATA_FILE); // 原子替换，避免写一半损坏
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);

  if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true });
  if (url.pathname === '/api/state' && req.method === 'GET') return sendJson(res, 200, readState());
  if (url.pathname === '/api/state' && req.method === 'PUT') {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 3 * 1024 * 1024) req.destroy(); else chunks.push(c); });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        writeState(parsed.state ?? parsed);
        sendJson(res, 200, { ok: true, savedAt: new Date().toISOString() });
      } catch (e) { sendJson(res, 400, { ok: false, error: String(e.message || e) }); }
    });
    return;
  }
  if (url.pathname.startsWith('/api/')) return sendJson(res, 404, { ok: false, error: 'not found' });

  // 静态文件
  let reqPath = decodeURIComponent(url.pathname);
  if (reqPath === '/') reqPath = '/index.html';
  const filePath = path.join(PUBLIC_DIR, reqPath);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not Found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, HOST, () => {
  ensureData();
  console.log(`个人工作台已启动：http://${HOST}:${PORT}`);
  console.log('数据保存在：' + DATA_FILE);
  console.log('按 Ctrl+C 停止。');
});
