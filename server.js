// Shati chat server - plain Node.js, zero dependencies.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

let db = { users: {}, tokens: {}, messages: [], nextId: 1 };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch (e) {}
try { db.messages = db.messages.filter(m => !m.deleted); } catch (e) {}
db.rooms = db.rooms || {}; db.nextRoom = db.nextRoom || 1;
const SYS = 'trixw';
function ensureSys() {
  if (db.users[SYS]) return;
  let av = null; try { av = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'logo.png')).toString('base64'); } catch (e) {}
  db.users[SYS] = { salt: 'x', hash: '!', created: Date.now(), name: 'Trixw', bio: 'الحساب الرسمي لتطبيق Trixw', pins: [], system: true, verified: true, avatar: av, avatarV: 1 };
}
ensureSys();
const BOT = 'promumemgi';
if (db.users.promum && !db.users[BOT]) {
  db.users[BOT] = db.users.promum; delete db.users.promum;
  (db.messages || []).forEach(m => { if (m.from === 'promum') m.from = BOT; if (m.to === 'promum') m.to = BOT; });
  if (db.botUsers && db.botUsers.promum) { db.botUsers[BOT] = db.botUsers.promum; delete db.botUsers.promum; }
}
const typingAt = {};
db.sessInfo = db.sessInfo || {}; db.botUsers = db.botUsers || {}; db.chatBgs = db.chatBgs || {};
function ensureBot() {
  if (db.users[BOT]) return;
  let av = null; try { av = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'logo.png')).toString('base64'); } catch (e) {}
  db.users[BOT] = { salt: 'x', hash: '!', created: Date.now(), name: 'PROMUM EMOGE', bio: 'بوت لصناعة إيموجي بريميوم من صورك', pins: [], bot: true, verified: true, avatar: av, avatarV: 1 };
}
ensureBot();
function botSay(to, o) { db.messages.push(Object.assign({ id: db.nextId++, from: BOT, to, text: '', time: Date.now(), read: false, replyTo: 0, reactions: {} }, o)); }
function botReply(me, m) {
  const txt = String(m.text || '').trim();
  if (/^\/start\b/i.test(txt)) { db.botUsers[me] = 1; botSay(me, { text: 'أهلاً بيك! أرسل لي الصورة التي تريد جعلها ايموجي بروميوم الان', btn2: 'حزمتي' }); return; }
  if (!db.botUsers[me]) { botSay(me, { text: 'اضغط على زر بدء الأول.' }); return; }
  if (m.fid && String(m.fmime || '').startsWith('image/')) { botSay(me, { fid: m.fid, fname: m.fname, fmime: m.fmime, fsize: m.fsize, btn: 'emoji Pro' }); return; }
  botSay(me, { text: 'أرسل لي صورة أو GIF وأنا أحولها لإيموجي بروميوم.' });
}
function sysMsg(to, text) {
  if (!db.users[SYS] || !db.users[SYS].system || !db.users[to]) return;
  db.messages.push({ id: db.nextId++, from: SYS, to, text, time: Date.now(), read: false, replyTo: 0, reactions: {} });
  save();
}
function clientIp(req) { const x = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); return x || (req.socket && req.socket.remoteAddress) || 'غير معروف'; }
function loginNote(req, b) {
  const dev = String((b && b.device) || 'جهاز غير معروف').slice(0, 60), did = String((b && b.deviceId) || 'غير متاح').slice(0, 40);
  let t; try { t = new Date().toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }); } catch (e) { t = new Date().toISOString(); }
  return '🔐 تم تسجيل دخول جديد لحسابك\n\nاسم الجهاز: ' + dev + '\nمعرّف الجهاز: ' + did + '\nعنوان IP: ' + clientIp(req) + '\nالوقت: ' + t + '\n\nلو مش انت، غيّر كلمة السر فوراً.';
}
let saveTimer = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, DB_FILE);
  }, 200);
}

function hashPw(pw, salt) {
  return crypto.scryptSync(pw, salt, 32).toString('hex');
}
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1.5e6) { reject(new Error('big')); req.destroy(); } });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
  });
}
function authUser(req) {
  const h = req.headers['authorization'] || '';
  const t = h.replace('Bearer ', '');
  const u = db.tokens[t] || null;
  if (u && db.sessInfo[t]) { const nn = Date.now(); if (nn - (db.sessInfo[t].last || 0) > 60000) { db.sessInfo[t].last = nn; save(); } }
  if (u && db.users[u]) { const r = db.users[u]; const now = Date.now(); const prev = r.lastSeen || 0; r.lastSeen = now; if (now - prev > 60000) save(); }
  return u;
}
function geoLookup(t, ip) {
  ip = String(ip || '').replace('::ffff:', '');
  if (!ip || /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|fe80)/i.test(ip)) return;
  try {
    http.get('http://ip-api.com/json/' + encodeURIComponent(ip) + '?fields=status,city,regionName,country&lang=ar', { timeout: 5000 }, r => {
      let d = ''; r.on('data', c => d += c); r.on('end', () => { try { const j = JSON.parse(d); if (j.status === 'success' && db.sessInfo[t]) { db.sessInfo[t].loc = [j.city || j.regionName, j.country].filter(Boolean).join('، '); save(); } } catch (e) {} });
    }).on('error', () => {}).on('timeout', function () { this.destroy(); });
  } catch (e) {}
}
function sid(t) { return crypto.createHash('sha256').update(t).digest('hex').slice(0, 12); }
function newToken(username, req, b) {
  const t = crypto.randomBytes(24).toString('hex');
  db.tokens[t] = username;
  if (req) { const n = Date.now(); db.sessInfo[t] = { device: String((b && b.device) || 'جهاز غير معروف').slice(0, 60), deviceId: String((b && b.deviceId) || '').slice(0, 40), app: String((b && b.app) || '').slice(0, 20), ip: clientIp(req), created: n, last: n }; save(); geoLookup(t, db.sessInfo[t].ip); }
  return t;
}

function pub(u, viewer) {
  const o = pub1(u);
  if (viewer !== undefined && viewer !== u) { const rr = db.users[u] || {}; if (rr.hideBirthday) o.birthday = ''; if (rr.hideSeen) { o.online = false; o.seenAgo = -3; } delete o.hideBirthday; delete o.hideSeen; } const r = db.users[u] || {};
  if (r.deleted) { o.deleted = true; o.name = 'حساب محذوف'; o.bio = ''; o.hasAvatar = false; o.photos = []; o.online = false; o.seenAgo = -2; o.badge = ''; o.verified = false; o.bgAnim = ''; }
  return o;
}
function pub1(u) {
  const r = db.users[u] || {};
  return { username: u, badge: r.badge || '', bgAnim: r.bgAnim || '', verified: !!r.verified, system: !!r.system, bot: !!r.bot, birthday: r.birthday || '', hideUsername: !!r.hideUsername, hideBirthday: !!r.hideBirthday, hideSeen: !!r.hideSeen, lockDel: !!r.lockDel, botUsers: r.bot ? Object.keys(db.botUsers || {}).length : 0, name: r.name || u, bio: r.bio || '', color: r.color || '', hasAvatar: !!r.avatar, av: r.avatarV || 0, photos: (r.photos || []).slice(), online: (Date.now() - (r.lastSeen || 0)) < 40000, seenAgo: r.lastSeen ? Math.round((Date.now() - r.lastSeen) / 1000) : -1 };
}
let callSeq = 0; const callSigs = [];
function isRoom(x) { return typeof x === 'string' && x[0] === '#'; }
function roomOf(id) { return db.rooms[id]; }
function canView(r, me) { return !!(r && (r.members[me] || r.username)); }
function isCleared(m, me) { const c = (db.users[me] || {}).cleared; if (!c) return false; const key = isRoom(m.to) ? m.to : (m.from === me ? m.to : m.from); return !!c[key] && m.id <= c[key]; }
function visible(m, me) { if (isCleared(m, me)) return false; if (isRoom(m.to)) return canView(roomOf(m.to), me); return (m.from === me || m.to === me); }
function canPostIn(r, me) { const mm = r && r.members[me]; return !!mm && (mm.role === 'owner' || !!mm.canPost); }
const PERM_KEYS = ['name', 'username', 'avatar', 'kick', 'add'];
function hasPerm(r, me, k) { const m = r && r.members[me]; if (!m) return false; if (m.role === 'owner' || r.owner === me) return true; return !!(m.perms && m.perms[k]); }
function roomInfo(r, me) {
  const mem = r.members[me];
  const o = { id: r.id, type: r.type, name: r.name, bio: r.bio || '', username: r.username || '', owner: r.owner, count: Object.keys(r.members).length,
    hasAvatar: !!r.avatar, av: r.avV || 0, isMember: !!mem, role: mem ? mem.role : '', canPost: canPostIn(r, me), muted: !!(mem && mem.muted), maxReact: r.maxReact || 0,
    comments: r.comments !== false, showAuthor: r.showAuthor !== false, showAv: r.showAv !== false, perms: mem ? Object.fromEntries(PERM_KEYS.map(k => [k, hasPerm(r, me, k)])) : {} };
  if (mem) o.members = Object.keys(r.members).map(u => { const p = pub(u); const m2 = r.members[u];
    return { username: u, name: p.name, hasAvatar: p.hasAvatar, av: p.av, online: p.online, seenAgo: p.seenAgo, role: m2.role, canPost: m2.role === 'owner' || !!m2.canPost, perms: m2.perms || {} }; });
  return o;
}
function nameTaken(u, exceptRoom) {
  return !!db.users[u] || Object.values(db.rooms).some(r => r.username === u && r.id !== exceptRoom);
}
function fakeRx(m) { const o = Object.assign({}, m.reactions || {}); if (m.fakeReact) for (const e of Object.keys(m.fakeReact)) if (m.fakeReact[e] > 0) o['~' + e] = e + '|' + m.fakeReact[e]; return o; }
function msgOut(m) {
  return { id: m.id, from: m.from, to: m.to, text: m.deleted ? '' : m.text, time: m.time, read: m.read,
    replyTo: m.replyTo || 0, reactions: fakeRx(m), edited: !!m.edited, deleted: !!m.deleted,
    views: Object.keys(m.views || {}).length + (m.fakeViews || 0), fromBadge: (db.users[m.from] || {}).badge || (((db.users[m.from] || {}).verified) ? 's|#2AABEE' : ''), fromName: (db.users[m.from] || {}).name || m.from,
    btn: m.btn || '', btn2: m.btn2 || '', fid: m.deleted ? '' : (m.fid || ''), fname: m.fname || '', fmime: m.fmime || '', fsize: m.fsize || 0, dur: m.dur || 0, wave: m.wave || '',
    fromHasAvatar: !!(db.users[m.from] || {}).avatar, fromAv: (db.users[m.from] || {}).avatarV || 0, cc: (m.comments || []).length };
}
const EDIT_WINDOW = 2 * 60 * 60 * 1000;

function renameUser(oldU, newU) {
  const SKIP = new Set(['text', 'avatar', 'name', 'bio', 'data']);
  function walk(o) {
    if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) { if (o[i] === oldU) o[i] = newU; else if (o[i] && typeof o[i] === 'object') walk(o[i]); } return; }
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (typeof v === 'string') { if (v === oldU && !SKIP.has(k)) o[k] = newU; }
      else if (v && typeof v === 'object') walk(v);
      if (k === oldU) { o[newU] = o[k]; delete o[k]; }
    }
  }
  walk(db);
}
const routes = {
  'POST /api/username': async (req, res, me) => {
    const b = await readBody(req); const u = String(b.username || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(u)) return send(res, 400, { error: 'اليوزر لازم 3 إلى 20 حرف إنجليزي أو أرقام' });
    if (db.users[me] && (db.users[me].system || db.users[me].bot)) return send(res, 403, { error: 'مش مسموح' });
    if (u === me) return send(res, 200, pub(me));
    if (nameTaken(u)) return send(res, 409, { error: 'اليوزر ده موجود قبل كده' });
    renameUser(me, u); save();
    return send(res, 200, pub(u, me));
  },
  'GET /api/check': async (req, res, me, url) => {
    const u = (url.searchParams.get('u') || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(u)) return send(res, 200, { valid: false, available: false });
    return send(res, 200, { valid: true, available: !nameTaken(u) });
  },
  'POST /api/register': async (req, res) => {
    const rb = await readBody(req); const { username, password, name } = rb;
    const u = (username || '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(u)) return send(res, 400, { error: 'اليوزر لازم 3 إلى 20 حرف إنجليزي أو أرقام' });
    if (!password || password.length < 4) return send(res, 400, { error: 'كلمة السر قصيرة (4 على الأقل)' });
    if (nameTaken(u)) return send(res, 409, { error: 'اليوزر ده موجود قبل كده' });
    const salt = crypto.randomBytes(16).toString('hex');
    db.users[u] = { salt, hash: hashPw(password, salt), created: Date.now(), name: (name || u).toString().slice(0, 40), bio: '', pins: [] };
    save();
    sysMsg(u, 'مرحباً بك في Trixw 👋\nنورتنا يا ' + db.users[u].name + '، حسابك جاهز. هنا هتلاقي إشعارات حسابك وتنبيهات الأمان.');
    send(res, 200, { token: newToken(u, req, rb), username: u });
  },
  'POST /api/login': async (req, res) => {
    const lb = await readBody(req); const { username, password } = lb;
    const u = (username || '').trim().toLowerCase();
    const rec = db.users[u];
    if (rec && rec.deleted) return send(res, 401, { error: 'الحساب ده اتحذف' });
    if (rec && (rec.closed || (rec.blockedUntil && rec.blockedUntil > Date.now()))) { if (hashPw(password || '', rec.salt) !== rec.hash) return send(res, 401, { error: 'اسم المستخدم أو كلمة السر غلط' }); return send(res, 200, { token: newToken(u, req, lb), username: u, closed: true }); }
    if (rec && (rec.system || rec.bot)) return send(res, 401, { error: 'اسم المستخدم أو كلمة السر غلط' });
    if (!rec || hashPw(password || '', rec.salt) !== rec.hash)
      return send(res, 401, { error: 'اسم المستخدم أو كلمة السر غلط' });
    if (rec.tfa) {
      if (!lb.code) return send(res, 401, { error: 'TFA:' + (rec.tfa.hint || ''), need2fa: true });
      if (hashPw(String(lb.code), rec.tfa.salt) !== rec.tfa.hash) return send(res, 401, { error: 'كلمة التحقق بخطوتين غلط' });
    }
    sysMsg(u, loginNote(req, lb));
    send(res, 200, { token: newToken(u, req, lb), username: u });
  },
  'POST /api/report': async (req, res, me) => {
    const b = await readBody(req); const text = String(b.text || '').trim().slice(0, 1000);
    if (!text) return send(res, 400, { error: 'اكتب إيه اللي حصل' });
    const target = String(b.target || '').slice(0, 60); if (!target) return send(res, 400, { error: 'مينفعش' });
    db.reports = db.reports || [];
    if (db.reports.filter(x => x.by === me && Date.now() - x.time < 60000).length >= 5) return send(res, 429, { error: 'بلاغات كتير، جرب بعد شوية' });
    db.reports.push({ id: crypto.randomBytes(6).toString('hex'), by: me, target, text, mid: b.mid || null, mtext: String(b.mtext || '').slice(0, 500), time: Date.now() });
    if (db.reports.length > 2000) db.reports.splice(0, db.reports.length - 2000);
    save(); sysMsg(me, 'وصلنا بلاغك وهنراجعه، شكراً لك 🙏');
    send(res, 200, { ok: true });
  },
  'GET /api/2fa': async (req, res, me) => {
    const r = db.users[me]; send(res, 200, { on: !!(r && r.tfa), hint: (r && r.tfa && r.tfa.hint) || '' });
  },
  'POST /api/2fa/set': async (req, res, me) => {
    const b = await readBody(req); const r = db.users[me];
    if (!r || r.system || r.bot) return send(res, 403, { error: 'مينفعش' });
    if (hashPw(String(b.password || ''), r.salt) !== r.hash) return send(res, 403, { error: 'كلمة سر الحساب غلط' });
    if (r.tfa && hashPw(String(b.oldCode || ''), r.tfa.salt) !== r.tfa.hash) return send(res, 403, { error: 'كلمة التحقق الحالية غلط' });
    const code = String(b.code || ''); if (code.length < 4) return send(res, 400, { error: 'كلمة التحقق قصيرة (4 على الأقل)' });
    if (hashPw(code, r.salt) === r.hash) return send(res, 400, { error: 'لازم تكون مختلفة عن كلمة سر الحساب' });
    const salt = crypto.randomBytes(16).toString('hex');
    r.tfa = { salt, hash: hashPw(code, salt), hint: String(b.hint || '').slice(0, 60) }; save();
    sysMsg(me, 'تم تفعيل التحقق بخطوتين على حسابك 🔐');
    send(res, 200, { on: true });
  },
  'POST /api/2fa/off': async (req, res, me) => {
    const b = await readBody(req); const r = db.users[me];
    if (!r || !r.tfa) return send(res, 200, { on: false });
    if (hashPw(String(b.password || ''), r.salt) !== r.hash) return send(res, 403, { error: 'كلمة سر الحساب غلط' });
    if (hashPw(String(b.code || ''), r.tfa.salt) !== r.tfa.hash) return send(res, 403, { error: 'كلمة التحقق غلط' });
    delete r.tfa; save();
    sysMsg(me, 'تم إيقاف التحقق بخطوتين على حسابك.');
    send(res, 200, { on: false });
  },
  'POST /api/rooms/transfer': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || r.owner !== me) return send(res, 403, { error: 'المالك بس يقدر ينقل الملكية' });
    const u = String(b.user || '').toLowerCase();
    if (u === me || !r.members[u]) return send(res, 400, { error: 'الشخص ده لازم يكون عضو' });
    if (db.users[u] && (db.users[u].bot || db.users[u].system || db.users[u].deleted)) return send(res, 400, { error: 'مينفعش' });
    const rec = db.users[me];
    if (hashPw(String(b.password || ''), rec.salt) !== rec.hash) return send(res, 403, { error: 'كلمة السر غلط' });
    if (rec.tfa && hashPw(String(b.code || ''), rec.tfa.salt) !== rec.tfa.hash) return send(res, 403, { error: 'كلمة التحقق بخطوتين غلط' });
    const perms = {}; PERM_KEYS.forEach(k => { perms[k] = true; });
    r.owner = u; r.members[u] = Object.assign({}, r.members[u], { role: 'owner', canPost: true, perms: undefined });
    delete r.members[u].perms;
    r.members[me] = Object.assign({}, r.members[me], { role: 'member', canPost: true, perms });
    save(); send(res, 200, { room: roomInfo(r, me) });
  },
  'POST /api/account/delete': async (req, res, me) => {
    const { password } = await readBody(req); const rec = db.users[me];
    if (!rec || rec.system || rec.bot) return send(res, 403, { error: 'مينفعش' });
    if (hashPw(password || '', rec.salt) !== rec.hash) return send(res, 401, { error: 'كلمة السر غلط' });
    rec.deleted = true; rec.avatar = null; rec.photos = []; rec.bio = ''; rec.deletedAt = Date.now();
    for (const t of Object.keys(db.tokens)) if (db.tokens[t] === me) delete db.tokens[t];
    db.scheduled = (db.scheduled || []).filter(x => x.from !== me);
    save(); send(res, 200, { ok: true });
  },
  'GET /api/sessions': async (req, res, me) => {
    const cur = (req.headers['authorization'] || '').replace('Bearer ', ''); const out = [];
    for (const t of Object.keys(db.tokens)) if (db.tokens[t] === me) { const i = db.sessInfo[t] || {}; out.push({ id: sid(t), current: t === cur, device: i.device || 'جلسة قديمة', deviceId: i.deviceId || '', app: i.app || '', ip: i.ip || '', loc: i.loc || '', created: i.created || 0, last: i.last || 0 }); }
    out.sort((x, y) => (y.current ? 1 : 0) - (x.current ? 1 : 0) || y.last - x.last);
    send(res, 200, { sessions: out });
  },
  'POST /api/sessions/terminate': async (req, res, me) => {
    const b = await readBody(req); const cur = (req.headers['authorization'] || '').replace('Bearer ', '');
    for (const t of Object.keys(db.tokens)) if (db.tokens[t] === me && t !== cur && (b.all || sid(t) === b.id)) { delete db.tokens[t]; delete db.sessInfo[t]; }
    save(); send(res, 200, { ok: true });
  },
  'POST /api/ping': async (req, res, me) => send(res, 200, { ok: true }),
  'GET /api/me': async (req, res, me) => send(res, 200, Object.assign(pub(me), { closed: !!(db.users[me] && (db.users[me].closed || (db.users[me].blockedUntil && db.users[me].blockedUntil > Date.now()))) })),
  'GET /api/profile': async (req, res, me, url) => {
    const u = (url.searchParams.get('u') || '').toLowerCase();
    if (!db.users[u]) return send(res, 404, { error: 'المستخدم مش موجود' });
    send(res, 200, pub(u, me));
  },
  'POST /api/profile': async (req, res, me) => {
    const b = await readBody(req);
    const r = db.users[me];
    if (typeof b.birthday === 'string') r.birthday = b.birthday.trim().slice(0, 12);
    if (typeof b.hideBirthday === 'boolean') r.hideBirthday = b.hideBirthday;
    if (typeof b.hideSeen === 'boolean') r.hideSeen = b.hideSeen;
    if (typeof b.hideUsername === 'boolean') r.hideUsername = b.hideUsername;
    if (typeof b.lockDel === 'boolean') r.lockDel = b.lockDel;
    if (typeof b.name === 'string') r.name = b.name.trim().slice(0, 40) || me;
    if (typeof b.bio === 'string') r.bio = b.bio.slice(0, 160);
    if (typeof b.color === 'string' && (b.color === '' || /^#[0-9a-fA-F]{6}$/.test(b.color))) r.color = b.color;
    if (typeof b.avatar === 'string' && b.avatar.length < 400000) {
      r.avatar = b.avatar || null; r.avatarV = (r.avatarV || 0) + 1;
    }
    save();
    send(res, 200, pub(me));
  },
  'POST /api/bganim': async (req, res, me) => {
    const b = await readBody(req); const v = String(b.bg || '');
    if (v !== '' && !/^(rings|bubbles|stars|waves|glow|orbit)$/.test(v)) return send(res, 400, { error: 'خلفية غير صالحة' });
    db.users[me].bgAnim = v; save(); send(res, 200, pub(me));
  },
  'GET /api/pack': async (req, res, me) => send(res, 200, { pack: (db.users[me].pack || []).map(f => ({ fid: f, mime: ((db.files || {})[f] || {}).mime || 'image/png' })) }),
  'POST /api/pack/add': async (req, res, me) => {
    const b = await readBody(req); const f = (db.files || {})[String(b.fid || '')];
    if (!f || !String(f.mime).startsWith('image/')) return send(res, 400, { error: 'الصورة مش موجودة' });
    if (!(f.owner === me || db.messages.some(x => x.fid === b.fid && x.to === me))) return send(res, 403, { error: 'مش مسموح' });
    const u = db.users[me]; u.pack = u.pack || [];
    if (!u.pack.includes(b.fid)) { if (u.pack.length >= 100) return send(res, 400, { error: 'الحزمة امتلت' }); u.pack.push(b.fid); }
    save(); send(res, 200, { count: u.pack.length });
  },
  'POST /api/pack/remove': async (req, res, me) => {
    const b = await readBody(req); const u = db.users[me]; u.pack = (u.pack || []).filter(x => x !== b.fid);
    if (u.badge && u.badge.startsWith('img|')) { const k = u.badge.slice(4).split(',').filter(x => x !== b.fid); u.badge = k.length ? 'img|' + k.join(',') : ''; }
    save(); send(res, 200, { count: u.pack.length });
  },
  'POST /api/typing': async (req, res, me) => { const b = await readBody(req); typingAt[me + '>' + String(b.to || '').toLowerCase()] = Date.now(); send(res, 200, { ok: true }); },
  'POST /api/chatbg': async (req, res, me) => {
    const b = await readBody(req); const o = String(b.with || '').toLowerCase();
    if (!db.users[o] || isRoom(o)) return send(res, 404, { error: 'المحادثة مش موجودة' });
    const key = [me, o].sort().join('|');
    if (!b.fid) { delete db.chatBgs[key]; save(); return send(res, 200, { ok: true }); }
    const f = (db.files || {})[b.fid]; if (!f || f.owner !== me) return send(res, 400, { error: 'الملف مش موجود' });
    const tt = Date.now(); db.chatBgs[key] = { fid: b.fid, vid: !!b.vid, by: me, t: tt, users: [me, o] }; save(); send(res, 200, { ok: true, t: tt });
  },
  'POST /api/badge': async (req, res, me) => {
    const b = await readBody(req); const r = db.users[me];
    const v = String(b.badge || '');
    if (/^img\|[0-9a-f]{24}(,[0-9a-f]{24}){0,4}$/.test(v)) { const ids = v.slice(4).split(','); if (!ids.every(i => (r.pack || []).includes(i))) return send(res, 400, { error: 'الصورة مش في حزمتك' }); }
    else if (v !== '' && !/^(s|pulse|spin|rainbow|glow|bounce|shimmer)\|#[0-9a-fA-F]{6}$/.test(v)) return send(res, 400, { error: 'علامة غير صالحة' });
    r.badge = v; save(); send(res, 200, pub(me));
  },
  'POST /api/photos/add': async (req, res, me) => {
    const b = await readBody(req); const r = db.users[me];
    if (!b.fid || !(db.files || {})[b.fid] || db.files[b.fid].owner !== me) return send(res, 400, { error: 'الصورة مش موجودة' });
    r.photos = r.photos || []; r.photos.unshift(b.fid); r.photos = r.photos.slice(0, 10);
    save(); send(res, 200, pub(me));
  },
  'POST /api/photos/remove': async (req, res, me) => {
    const b = await readBody(req); const r = db.users[me];
    r.photos = (r.photos || []).filter(x => x !== b.fid);
    save(); send(res, 200, pub(me));
  },
  'POST /api/password': async (req, res, me) => {
    const { oldPassword, newPassword } = await readBody(req);
    const r = db.users[me];
    if (hashPw(oldPassword || '', r.salt) !== r.hash) return send(res, 403, { error: 'كلمة السر القديمة غلط' });
    if (!newPassword || newPassword.length < 4) return send(res, 400, { error: 'كلمة السر الجديدة قصيرة' });
    r.salt = crypto.randomBytes(16).toString('hex'); r.hash = hashPw(newPassword, r.salt);
    save();
    send(res, 200, { ok: true });
  },
  'GET /api/chats': async (req, res, me) => {
    const last = {}, unread = {};
    for (const m of db.messages) {
      if (isRoom(m.to)) {
        const r = roomOf(m.to); if (!r || !r.members[me]) continue;
        last[m.to] = m;
        if (m.from !== me && !(m.views && m.views[me])) unread[m.to] = (unread[m.to] || 0) + 1;
        continue;
      }
      if (!visible(m, me)) continue;
      const other = m.from === me ? m.to : m.from;
      last[other] = m;
      if (m.to === me && !m.read) unread[other] = (unread[other] || 0) + 1;
    }
    for (const id of Object.keys(db.rooms)) if (db.rooms[id].members[me] && !last[id]) last[id] = null;
    const pins = db.users[me].pins || [];
    const prevOf = (m) => m.deleted ? 'تم حذف الرسالة' : (m.text || (m.fid ? (String(m.fmime || '').startsWith('image/') ? 'صورة' : (String(m.fmime || '').startsWith('audio/') ? 'رسالة صوتية' : 'ملف')) : ''));
    const chats = Object.keys(last).map(o => {
      const m = last[o];
      if (isRoom(o)) {
        const r = roomOf(o); const mm = r.members[me];
        let pv = m ? prevOf(m) : (r.type === 'channel' ? 'تم إنشاء القناة' : 'تم إنشاء المجموعة');
        if (m && r.type === 'group' && m.from !== me) pv = ((db.users[m.from] || {}).name || m.from) + ': ' + pv;
        return { with: o, name: r.name, hasAvatar: !!r.avatar, av: r.avV || 0, online: false, seenAgo: -1, isRoom: true, rtype: r.type, isOwner: r.owner === me, muted: !!mm.muted,
          last: pv, time: m ? m.time : r.created, mine: false, read: true, unread: unread[o] || 0, pinned: pins.includes(o) };
      }
      return { with: o, muted: !!((db.users[me].mutedChats || {})[o]), verified: !!pub(o, me).verified, badge: pub(o, me).badge, system: !!pub(o, me).system, deleted: !!pub(o, me).deleted, name: pub(o, me).name, hasAvatar: pub(o, me).hasAvatar, av: pub(o, me).av, online: pub(o, me).online, seenAgo: pub(o, me).seenAgo,
        last: prevOf(m), time: m.time, mine: m.from === me, read: m.read, unread: unread[o] || 0, pinned: pins.includes(o) };
    }).sort((a, b) => (b.pinned - a.pinned) || (b.time - a.time));
    send(res, 200, { chats });
  },
  'GET /api/messages': async (req, res, me, url) => {
    const other = (url.searchParams.get('with') || '').toLowerCase();
    if (isRoom(other)) {
      const r = roomOf(other);
      if (!canView(r, me)) return send(res, 403, { error: 'القناة دي خاصة' });
      const all2 = []; let ch = false;
      for (const m of db.messages) {
        if (m.to !== other || isCleared(m, me)) continue;
        if (r.members[me] && m.from !== me) { m.views = m.views || {}; if (!m.views[me]) { m.views[me] = 1; ch = true; } }
        all2.push(msgOut(m));
      }
      if (ch) save();
      return send(res, 200, { messages: all2.slice(-300), user: { username: r.id, name: r.name, hasAvatar: !!r.avatar, av: r.avV || 0 }, room: roomInfo(r, me) });
    }
    let changed = false;
    const all = [];
    for (const m of db.messages) {
      if (!((m.from === me && m.to === other) || (m.from === other && m.to === me))) continue;
      if (isCleared(m, me)) continue;
      if (m.to === me && !m.read) { m.read = true; changed = true; }
      all.push(msgOut(m));
    }
    if (changed) save();
    send(res, 200, { messages: all.slice(-300), typing: Date.now() - (typingAt[other + '>' + me] || 0) < 5000, sharedBg: (db.chatBgs[[me, other].sort().join('|')] ? { fid: db.chatBgs[[me, other].sort().join('|')].fid, vid: db.chatBgs[[me, other].sort().join('|')].vid, t: db.chatBgs[[me, other].sort().join('|')].t } : null), user: pub(other, me), muted: !!((db.users[me].mutedChats || {})[other]) });
  },
  'POST /api/send': async (req, res, me) => {
    const _r0 = db.users[me] || {};
    if (_r0.closed) return send(res, 403, { error: 'حسابك مقفول' });
    if (_r0.blockedUntil && _r0.blockedUntil > Date.now()) { const dd = Math.ceil((_r0.blockedUntil - Date.now()) / 86400000); return send(res, 403, { error: 'تم حظرك من إرسال الرسائل لمدة ' + dd + ' يوم' }); }
    const { to, text, replyTo, fid, fname, fmime, fsize, dur, wave, at } = await readBody(req);
    const t = (to || '').toLowerCase();
    const body = (text || '').toString().trim().slice(0, 4000);
    if (isRoom(t)) {
      const r = roomOf(t);
      if (!r || !r.members[me]) return send(res, 403, { error: 'لازم تشترك الأول' });
      if (!canPostIn(r, me)) return send(res, 403, { error: 'مفيش عندك صلاحية الإرسال هنا' });
    } else {
    if (!db.users[t]) return send(res, 404, { error: 'المستخدم ده مش موجود' });
    if (db.users[t].system) return send(res, 403, { error: 'ده حساب رسمي، مينفعش الرد عليه' });
    if (db.users[t].deleted) return send(res, 403, { error: 'الحساب ده اتحذف' });
    if (t === me) return send(res, 400, { error: 'مينفعش تبعت لنفسك' });
    }
    if (!body && !fid) return send(res, 400, { error: 'الرسالة فاضية' });
    if (at && !fid && Number(at) > Date.now() + 5000) { db.scheduled = db.scheduled || []; db.scheduled.push({ from: me, to: t, text: body, replyTo: replyTo || 0, at: Number(at) }); save(); return send(res, 200, { scheduled: true, at: Number(at) }); }
    const m = { id: db.nextId++, from: me, to: t, text: body, time: Date.now(), read: false, replyTo: replyTo || 0, reactions: {} };
    if (fid) {
      const f = (db.files || {})[fid];
      if (!f || !(f.owner === me || db.messages.some(x => x.fid === fid && visible(x, me)))) return send(res, 400, { error: 'الملف مش موجود' });
      m.fid = fid; m.fname = f.name; m.fmime = f.mime; m.fsize = f.size;
      if (String(f.mime || '').startsWith('audio/')) { m.dur = Math.max(0, Math.min(3600000, Number(dur) || 0)); m.wave = String(wave || '').replace(/[^0-9,]/g, '').slice(0, 400); }
    }
    db.messages.push(m);
    if (t === BOT) botReply(me, m);
    save();
    send(res, 200, { message: msgOut(m) });
  },
  'POST /api/react': async (req, res, me) => {
    const { id, emoji } = await readBody(req);
    const m = db.messages.find(x => x.id === id);
    if (!m || !visible(m, me)) return send(res, 404, { error: 'مش لاقي الرسالة' });
    m.reactions = m.reactions || {};
    if (isRoom(m.to) && !canView(roomOf(m.to), me)) return send(res, 403, { error: 'مش مسموحلك تتفاعل' });
    if (isRoom(m.to) && emoji && !m.reactions[me]) {
      const rr = roomOf(m.to);
      if (rr && rr.maxReact > 0 && Object.keys(m.reactions).length >= rr.maxReact) return send(res, 403, { error: 'وصل الحد الأقصى للتفاعل على المنشور ده' });
    }
    if (!emoji || m.reactions[me] === emoji) delete m.reactions[me]; else m.reactions[me] = String(emoji).slice(0, 16);
    save();
    send(res, 200, { message: msgOut(m) });
  },
  'GET /api/comments': async (req, res, me, url) => {
    const id = parseInt(url.searchParams.get('id') || '0', 10);
    const m = db.messages.find(x => x.id === id);
    if (!m || !isRoom(m.to) || !visible(m, me)) return send(res, 404, { error: 'مش لاقي المنشور' });
    const r = roomOf(m.to);
    const list = (m.comments || []).map(c => { const p = pub(c.from, me);
      return { id: c.id, from: c.from, text: c.text, time: c.time, name: p.name, hasAvatar: p.hasAvatar, av: p.av, verified: !!p.verified, badge: p.badge || (p.verified ? 's|#2AABEE' : '') }; });
    send(res, 200, { post: msgOut(m), comments: list, canComment: r.comments !== false && !!r.members[me] });
  },
  'POST /api/comment': async (req, res, me) => {
    const b = await readBody(req);
    const m = db.messages.find(x => x.id === b.id);
    if (!m || !isRoom(m.to) || !visible(m, me)) return send(res, 404, { error: 'مش لاقي المنشور' });
    const r = roomOf(m.to);
    if (r.comments === false) return send(res, 403, { error: 'التعليقات مقفولة في القناة دي' });
    if (!r.members[me]) return send(res, 403, { error: 'لازم تشترك الأول' });
    const t = String(b.text || '').trim().slice(0, 1000);
    if (!t) return send(res, 400, { error: 'اكتب تعليق الأول' });
    m.comments = m.comments || [];
    if (m.comments.length >= 2000) return send(res, 400, { error: 'التعليقات وصلت الحد' });
    m.comments.push({ id: (db.nextComment = (db.nextComment || 0) + 1), from: me, text: t, time: Date.now() });
    save();
    send(res, 200, { message: msgOut(m) });
  },
  'POST /api/edit': async (req, res, me) => {
    const { id, text } = await readBody(req);
    const m = db.messages.find(x => x.id === id);
    if (!m || m.from !== me || m.deleted) return send(res, 403, { error: 'مينفعش تعدل الرسالة دي' });
    if (Date.now() - m.time > EDIT_WINDOW) return send(res, 403, { error: 'عدّت ساعتين، مينفعش تعدل' });
    const t = (text || '').toString().trim().slice(0, 4000);
    if (!t) return send(res, 400, { error: 'الرسالة فاضية' });
    m.text = t; m.edited = true; save();
    send(res, 200, { message: msgOut(m) });
  },
  'POST /api/delete': async (req, res, me) => {
    const { id } = await readBody(req);
    const m = db.messages.find(x => x.id === id);
    const rd = m && isRoom(m.to) ? roomOf(m.to) : null;
    if (!m || (m.from !== me && !(rd && rd.owner === me))) return send(res, 403, { error: 'مينفعش تمسح الرسالة دي' });
    if (rd) { db.messages = db.messages.filter(x => x.id !== m.id); db.messages.forEach(x => { if (x.replyTo === m.id) x.replyTo = 0; }); }
    else { db.messages = db.messages.filter(x => x.id !== m.id); db.messages.forEach(x => { if (x.replyTo === m.id) x.replyTo = 0; }); }
    save();
    send(res, 200, { ok: true });
  },
  'POST /api/pin': async (req, res, me) => {
    const { with: w } = await readBody(req);
    const r = db.users[me]; r.pins = r.pins || [];
    const i = r.pins.indexOf(w);
    if (i >= 0) r.pins.splice(i, 1); else r.pins.push(w);
    save();
    send(res, 200, { pinned: i < 0 });
  },
  'GET /api/users': async (req, res, me, url) => {
    const q = (url.searchParams.get('q') || '').toLowerCase();
    const users = Object.keys(db.users).filter(u => u !== me && !db.users[u].system && !db.users[u].hideUsername && !db.users[u].deleted && (u.includes(q) || (db.users[u].name || '').toLowerCase().includes(q))).slice(0, 50).map(pub);
    const rooms = Object.values(db.rooms).filter(r => r.username && (q === '' ? false : (r.username.includes(q) || r.name.toLowerCase().includes(q)))).slice(0, 20)
      .map(r => ({ id: r.id, type: r.type, name: r.name, username: r.username, hasAvatar: !!r.avatar, av: r.avV || 0, count: Object.keys(r.members).length }));
    send(res, 200, { users, rooms });
  },
  'GET /api/events': async (req, res, me, url) => {
    const since = parseInt(url.searchParams.get('since') || '-1', 10);
    const last = db.nextId - 1;
    const events = [];
    if (since >= 0) {
      for (const m of db.messages) {
        if (m.id <= since || m.from === me || m.deleted) continue;
        let title, isR = false, chat;
        const sname = (db.users[m.from] || {}).name || m.from;
        if (isRoom(m.to)) {
          const r = roomOf(m.to); if (!r || !r.members[me] || r.members[me].muted) continue;
          title = r.name; isR = true; chat = m.to;
        } else { if (m.to !== me) continue; if ((db.users[me].mutedChats || {})[m.from]) continue; title = sname; chat = m.from; }
        const mime = String(m.fmime || '');
        const text = m.text || (m.fid ? (mime.startsWith('image/') ? 'صورة' : mime.startsWith('audio/') ? 'رسالة صوتية' : mime.startsWith('video/') ? 'فيديو' : 'ملف') : '');
        events.push({ id: m.id, from: m.from, chat, title, sender: sname, text, isRoom: isR, time: m.time });
      }
    }
    send(res, 200, { events: events.slice(-30), last });
  },
  'POST /api/call/sig': async (req, res, me) => {
    const b = await readBody(req); const to = String(b.to || '').toLowerCase();
    if (!db.users[to] || to === me) return send(res, 404, { error: 'المستخدم مش موجود' });
    const id = ++callSeq; const now = Date.now();
    callSigs.push({ id, from: me, to, type: String(b.type || ''), video: !!b.video, data: typeof b.data === 'string' ? b.data.slice(0, 20000) : '', t: now });
    while (callSigs.length && now - callSigs[0].t > 120000) callSigs.shift();
    send(res, 200, { id });
  },
  'GET /api/call/poll': async (req, res, me, url) => {
    const since = parseInt(url.searchParams.get('since') || '-1', 10); const now = Date.now();
    const sigs = since < 0 ? [] : callSigs.filter(x => x.to === me && x.id > since && now - x.t < 120000);
    send(res, 200, { signals: sigs, last: callSeq, now });
  },
  'GET /api/call/config': async (req, res, me) => {
    const ice = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
    if (process.env.TURN_URL) ice.push({ urls: process.env.TURN_URL.split(','), username: process.env.TURN_USER || '', credential: process.env.TURN_PASS || '' });
    else ice.push({ urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' });
    ice.push({ urls: ['turn:turn.anyfirewall.com:443?transport=tcp'], username: 'webrtc', credential: 'webrtc' });
    send(res, 200, { iceServers: ice });
  },
  'GET /api/handle': async (req, res, me, url) => {
    const u = (url.searchParams.get('u') || '').toLowerCase().replace('@', '');
    const r = Object.values(db.rooms).find(x => x.username === u);
    if (r) return send(res, 200, { type: 'room', id: r.id });
    if (db.users[u]) return send(res, 200, { type: 'user', id: u });
    send(res, 404, { error: 'مش لاقي حاجة بالاسم ده' });
  },
  'POST /api/rooms/create': async (req, res, me) => {
    const b = await readBody(req);
    const type = b.type === 'group' ? 'group' : 'channel';
    const name = (b.name || '').toString().trim().slice(0, 50);
    if (!name) return send(res, 400, { error: 'اكتب الاسم الأول' });
    let un = (b.username || '').toString().trim().toLowerCase().replace('@', '');
    if (!un) return send(res, 400, { error: type === 'channel' ? 'لازم تحط يوزر نيم للقناة' : 'لازم تحط يوزر نيم للمجموعة' });
    if (!/^[a-z0-9_]{4,20}$/.test(un)) return send(res, 400, { error: 'اليوزر لازم 4 إلى 20 حرف إنجليزي أو أرقام' });
    if (nameTaken(un)) return send(res, 409, { error: 'اليوزر ده مستخدم قبل كده' });
    const id = '#' + (db.nextRoom++);
    const r = { id, type, name, bio: (b.bio || '').toString().slice(0, 200), username: un, owner: me, created: Date.now(), maxReact: 0, comments: type !== 'channel', showAuthor: false, showAv: false, members: {} };
    if (typeof b.avatar === 'string' && b.avatar.length < 400000 && b.avatar && hasPerm(r, me, 'avatar')) { r.avatar = b.avatar; r.avV = 1; }
    r.members[me] = { role: 'owner', canPost: true, muted: false };
    for (const u of (Array.isArray(b.members) ? b.members : []).slice(0, 200)) {
      const uu = String(u).toLowerCase(); if (db.users[uu] && !r.members[uu]) r.members[uu] = { role: 'member', canPost: type === 'group', muted: false };
    }
    db.rooms[id] = r; save();
    send(res, 200, { room: roomInfo(r, me) });
  },
  'GET /api/room': async (req, res, me, url) => {
    const r = db.rooms[url.searchParams.get('id') || ''];
    if (!canView(r, me)) return send(res, 404, { error: 'مش لاقي القناة' });
    send(res, 200, { room: roomInfo(r, me) });
  },
  'POST /api/rooms/add': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || !r.members[me]) return send(res, 404, { error: 'مش لاقي القناة' });
    if (r.type === 'channel' && !hasPerm(r, me, 'add')) return send(res, 403, { error: 'مش مسموحلك تضيف' });
    if (r.type === 'group' && !r.members[me]) return send(res, 403, { error: 'مش مسموحلك' });
    let n = 0;
    for (const u of (Array.isArray(b.users) ? b.users : []).slice(0, 200)) {
      const uu = String(u).toLowerCase(); if (db.users[uu] && !r.members[uu]) { r.members[uu] = { role: 'member', canPost: r.type === 'group', muted: false }; n++; }
    }
    save(); send(res, 200, { added: n, room: roomInfo(r, me) });
  },
  'POST /api/rooms/join': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || !(r.username || r.members[me])) return send(res, 404, { error: 'مش لاقي القناة' });
    if (!r.members[me]) r.members[me] = { role: 'member', canPost: r.type === 'group', muted: false };
    save(); send(res, 200, { room: roomInfo(r, me) });
  },
  'POST /api/rooms/leave': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || !r.members[me]) return send(res, 404, { error: 'مش لاقي القناة' });
    if (r.owner === me) return send(res, 400, { error: 'إنت المالك، تقدر تحذفها بس' });
    delete r.members[me]; save(); send(res, 200, { ok: true });
  },
  'POST /api/rooms/delete': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || r.owner !== me) return send(res, 403, { error: 'المالك بس يقدر يحذف' });
    delete db.rooms[r.id]; db.messages = db.messages.filter(m => m.to !== r.id); save(); send(res, 200, { ok: true });
  },
  'POST /api/chat/mute': async (req, res, me) => {
    const b = await readBody(req); const o = String(b.with || '').toLowerCase();
    if (!db.users[o]) return send(res, 404, { error: 'المستخدم مش موجود' });
    const u = db.users[me]; u.mutedChats = u.mutedChats || {};
    if (u.mutedChats[o]) delete u.mutedChats[o]; else u.mutedChats[o] = 1;
    save(); send(res, 200, { muted: !!u.mutedChats[o] });
  },
  'POST /api/chat/clear': async (req, res, me) => {
    const b = await readBody(req); const o = String(b.with || '').toLowerCase();
    if (!isRoom(o) && !db.users[o]) return send(res, 404, { error: 'المحادثة مش موجودة' });
    if (b.both && !isRoom(o)) {
      if (db.users[o].lockDel) return send(res, 403, { error: 'الطرف التاني مانع حذف الشات من الطرفين' });
      const uo = db.users[o]; uo.cleared = uo.cleared || {}; uo.cleared[me] = db.nextId - 1;
    }
    const u = db.users[me]; u.cleared = u.cleared || {}; u.cleared[o] = db.nextId - 1;
    save(); send(res, 200, { ok: true });
  },
  'POST /api/rooms/mute': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || !r.members[me]) return send(res, 404, { error: 'مش لاقي القناة' });
    r.members[me].muted = !r.members[me].muted; save(); send(res, 200, { muted: r.members[me].muted });
  },
  'POST /api/rooms/kick': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || !hasPerm(r, me, 'kick')) return send(res, 403, { error: 'مش مسموحلك تشيل أعضاء' });
    const u = String(b.user || '').toLowerCase();
    if (u === me || !r.members[u] || u === r.owner) return send(res, 400, { error: 'مينفعش' });
    delete r.members[u]; save(); send(res, 200, { room: roomInfo(r, me) });
  },
  'POST /api/rooms/setperms': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || r.owner !== me) return send(res, 403, { error: 'المالك بس يمنح الصلاحيات' });
    const u = String(b.user || '').toLowerCase();
    if (u === me || !r.members[u]) return send(res, 400, { error: 'مينفعش' });
    const np = {}; PERM_KEYS.forEach(k => { np[k] = !!(b.perms && b.perms[k]); });
    r.members[u].perms = np; save(); send(res, 200, { room: roomInfo(r, me) });
  },
  'POST /api/rooms/perm': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || r.owner !== me) return send(res, 403, { error: 'المالك بس يغير الصلاحيات' });
    const u = String(b.user || '').toLowerCase();
    if (u === me || !r.members[u]) return send(res, 400, { error: 'مينفعش' });
    r.members[u].canPost = typeof b.canPost === 'boolean' ? b.canPost : !r.members[u].canPost;
    save(); send(res, 200, { room: roomInfo(r, me) });
  },
  'POST /api/rooms/settings': async (req, res, me) => {
    const b = await readBody(req); const r = db.rooms[b.id || ''];
    if (!r || !PERM_KEYS.some(k => hasPerm(r, me, k))) return send(res, 403, { error: 'مش مسموحلك تعدل' });
    const own = r.owner === me;
    if (typeof b.name === 'string' && b.name.trim() && b.name.trim() !== r.name) { if (!hasPerm(r, me, 'name')) return send(res, 403, { error: 'مش مسموحلك تغير الاسم' }); r.name = b.name.trim().slice(0, 50); }
    if (typeof b.bio === 'string' && own) r.bio = b.bio.slice(0, 200);
    if (typeof b.maxReact === 'number' && own) r.maxReact = Math.max(0, Math.min(100000, Math.floor(b.maxReact)));
    if (typeof b.comments === 'boolean' && own) r.comments = b.comments;
    if (typeof b.showAuthor === 'boolean' && own) r.showAuthor = b.showAuthor;
    if (typeof b.showAv === 'boolean' && own) r.showAv = b.showAv;
    if (typeof b.username === 'string') {
      const un = b.username.trim().toLowerCase().replace('@', '');
      if (un !== r.username) {
        if (!hasPerm(r, me, 'username')) return send(res, 403, { error: 'مش مسموحلك تغير اليوزر' });
        if (un && !/^[a-z0-9_]{4,20}$/.test(un)) return send(res, 400, { error: 'اليوزر لازم 4 إلى 20 حرف إنجليزي أو أرقام' });
        if (un && nameTaken(un, r.id)) return send(res, 409, { error: 'اليوزر ده مستخدم قبل كده' });
        r.username = un;
      }
    }
    if (typeof b.avatar === 'string' && b.avatar.length < 400000 && b.avatar) { r.avatar = b.avatar; r.avV = (r.avV || 0) + 1; }
    save(); send(res, 200, { room: roomInfo(r, me) });
  },
};
const APP_DIR = process.env.APP_DIR || path.join(__dirname, 'app');
const APP_APK = path.join(APP_DIR, 'Trixw.apk');
const APP_VER = { name: 'Trixw', versionCode: parseInt(process.env.APP_VERSION_CODE || '102', 10), versionName: process.env.APP_VERSION_NAME || '1.101-test' };
const UP_APK = path.join(DATA_DIR, 'update', 'Trixw.apk');
function curApk() { return fs.existsSync(UP_APK) ? UP_APK : APP_APK; }
function curVer() { const m = db.updateMeta; return (m && fs.existsSync(UP_APK)) ? { name: 'Trixw', versionCode: m.versionCode, versionName: m.versionName } : APP_VER; }
const APK_KBPS = parseInt(process.env.APK_KBPS || '1200', 10);
const open = new Set(['POST /api/register', 'POST /api/login', 'GET /api/check']);

// ---------- admin (Trixw Admin app) ----------
const ADMIN_USER = process.env.ADMIN_USER || 'SdejOLldnJiBdv18263107';
const ADMIN_PASS = process.env.ADMIN_PASS || 'Sbdi#@heb7929neo$*_829';
db.adminTokens = db.adminTokens || {}; db.appeals = db.appeals || [];
function adminOk(req) {
  const t = String(req.headers['authorization'] || '').replace('Bearer ', '');
  const at = db.adminTokens[t];
  return !!(at && at > Date.now() - 7 * 86400000);
}
function adminUser(u) {
  const r = db.users[u] || {}; const p = pub1(u);
  return { username: u, name: p.name, hasAvatar: p.hasAvatar, av: p.av, online: p.online, seenAgo: p.seenAgo,
    blockedUntil: r.blockedUntil || 0, closed: !!r.closed, created: r.created || 0, verified: !!r.verified, bio: p.bio || '' };
}
function realUsers() { return Object.keys(db.users).filter(u => !db.users[u].system && !db.users[u].bot && !db.users[u].fake); }

routes['POST /api/admin/login'] = async (req, res) => {
  const b = await readBody(req);
  if (String(b.u || '') !== ADMIN_USER || String(b.p || '') !== ADMIN_PASS) return send(res, 401, { error: 'اليوزر أو الباسورد غلط' });
  const t = crypto.randomBytes(24).toString('hex');
  db.adminTokens[t] = Date.now();
  for (const k of Object.keys(db.adminTokens)) if (db.adminTokens[k] < Date.now() - 7 * 86400000) delete db.adminTokens[k];
  save(); send(res, 200, { token: t });
};
routes['GET /api/admin/stats'] = async (req, res) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  const us = realUsers(); const now = Date.now();
  let msgs = 0; for (const m of db.messages) if (!m.deleted) msgs++;
  send(res, 200, { users: us.length, messages: msgs, reports: (db.reports || []).length, appeals: db.appeals.length,
    blocked: us.filter(u => (db.users[u].blockedUntil || 0) > now).length, closed: us.filter(u => db.users[u].closed).length,
    fake: Object.keys(db.users).filter(u => db.users[u].fake).length, rooms: Object.keys(db.rooms || {}).length, online: us.filter(u => now - (db.users[u].lastSeen || 0) < 40000).length });
};
routes['GET /api/admin/users'] = async (req, res, me, url) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
  let us = realUsers().map(adminUser);
  if (q) us = us.filter(u => u.username.includes(q) || String(u.name || '').toLowerCase().includes(q));
  us.sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0) || (a.seenAgo < 0 ? 1e12 : a.seenAgo) - (b.seenAgo < 0 ? 1e12 : b.seenAgo));
  send(res, 200, { users: us.slice(0, 300) });
};
routes['POST /api/admin/block'] = async (req, res) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  const b = await readBody(req); const u = String(b.u || '').toLowerCase(); const days = Math.max(1, Math.min(365, Number(b.days) || 2));
  if (!db.users[u]) return send(res, 404, { error: 'المستخدم مش موجود' });
  db.users[u].blockedUntil = Date.now() + days * 86400000; save();
  send(res, 200, { ok: true, blockedUntil: db.users[u].blockedUntil });
};
routes['POST /api/admin/unblock'] = async (req, res) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  const b = await readBody(req); const u = String(b.u || '').toLowerCase();
  if (!db.users[u]) return send(res, 404, { error: 'المستخدم مش موجود' });
  delete db.users[u].blockedUntil; save(); send(res, 200, { ok: true });
};
routes['POST /api/admin/close'] = async (req, res) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  const b = await readBody(req); const u = String(b.u || '').toLowerCase();
  if (!db.users[u]) return send(res, 404, { error: 'المستخدم مش موجود' });
  db.users[u].closed = true; db.users[u].closedAt = Date.now(); save(); send(res, 200, { ok: true });
};
routes['POST /api/admin/open'] = async (req, res) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  const b = await readBody(req); const u = String(b.u || '').toLowerCase();
  if (!db.users[u]) return send(res, 404, { error: 'المستخدم مش موجود' });
  delete db.users[u].closed; delete db.users[u].blockedUntil; save(); send(res, 200, { ok: true });
};
routes['GET /api/admin/reports'] = async (req, res) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  const reps = (db.reports || []).slice(-300).reverse().map(x => Object.assign({}, x, {
    byInfo: db.users[x.by] ? adminUser(x.by) : null,
    targetInfo: db.users[x.target] ? adminUser(x.target) : null }));
  const apps = db.appeals.slice(-200).reverse().map(x => Object.assign({}, x, { userInfo: db.users[x.user] ? adminUser(x.user) : null }));
  send(res, 200, { reports: reps, appeals: apps });
};
routes['POST /api/appeal'] = async (req, res, me) => {
  const b = await readBody(req);
  const text = String(b.text || '').trim().slice(0, 2000);
  if (!text) return send(res, 400, { error: 'اكتب رسالتك للدعم' });
  if (db.appeals.filter(x => x.user === me && Date.now() - x.time < 30000).length >= 3) return send(res, 429, { error: 'استنى شوية قبل ما تبعت تاني' });
  db.appeals.push({ id: crypto.randomBytes(6).toString('hex'), user: me, text, fid: String(b.fid || '').slice(0, 40), fname: String(b.fname || '').slice(0, 120), time: Date.now() });
  if (db.appeals.length > 1000) db.appeals.splice(0, db.appeals.length - 1000);
  save(); send(res, 200, { ok: true });
};
for (const k of ['POST /api/admin/login', 'GET /api/admin/stats', 'GET /api/admin/users', 'POST /api/admin/block', 'POST /api/admin/unblock', 'POST /api/admin/close', 'POST /api/admin/open', 'GET /api/admin/reports']) open.add(k);

// ---------- spam tools (admin) ----------
const zlib = require('zlib');
function crc32(buf) { let c, crc = 0xffffffff; for (let n = 0; n < buf.length; n++) { c = (crc ^ buf[n]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
function pngChunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function makeAvatarPng(bg, fg) {
  const W = 64; const raw = Buffer.alloc((W * 4 + 1) * W);
  for (let y = 0; y < W; y++) { raw[y * (W * 4 + 1)] = 0; for (let x = 0; x < W; x++) {
    const dx = x - 32, dy = y - 24, hx = x - 32, hy = y - 66; let c = bg;
    if (dx * dx + dy * dy < 13 * 13) c = fg; else if (hx * hx / 1 + hy * hy < 26 * 26 && y > 38) c = fg;
    const o = y * (W * 4 + 1) + 1 + x * 4; raw[o] = c[0]; raw[o + 1] = c[1]; raw[o + 2] = c[2]; raw[o + 3] = 255; } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 6;
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]).toString('base64');
}
const AV_COLS = [[[231, 76, 60], [250, 219, 216]], [[52, 152, 219], [214, 234, 248]], [[46, 204, 113], [212, 239, 223]], [[155, 89, 182], [235, 222, 240]], [[241, 196, 15], [253, 243, 207]], [[230, 126, 34], [250, 229, 211]], [[26, 188, 156], [208, 236, 231]], [[52, 73, 94], [214, 219, 223]], [[233, 30, 99], [248, 215, 228]], [[0, 150, 136], [204, 232, 229]]];
let AV_CACHE = null;
const FN = ['أحمد', 'محمد', 'محمود', 'علي', 'عمر', 'يوسف', 'خالد', 'كريم', 'مصطفى', 'إسلام', 'سارة', 'منى', 'نور', 'هدى', 'ياسمين', 'فاطمة', 'مريم', 'ليلى', 'دعاء', 'رنا', 'Ahmed', 'Omar', 'Sara', 'Nour', 'Mona', 'Ali', 'Hana', 'Adam', 'Lina', 'Zein'];
const LN = ['حسن', 'إبراهيم', 'سعيد', 'عادل', 'فؤاد', 'نبيل', 'رمضان', 'جمال', 'طارق', 'هاني', '', '', 'Hassan', 'Said', 'Adel', 'Samir', 'Magdy', '', ''];
const UP = ['ahmed', 'omar', 'sara', 'nour', 'mona', 'ali', 'hana', 'adam', 'lina', 'zein', 'yousef', 'khaled', 'karim', 'mostafa', 'salma', 'maryam', 'laila', 'rana', 'hady', 'tarek'];
function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
const spam = { join: null, create: null, del: null, views: null, react: null };
function spamPub(j) { return j ? { running: !!j.running, done: j.done, total: j.total, target: j.target || '', note: j.note || '' } : { running: false, done: 0, total: 0 }; }
function findRoomByUser(un) { un = String(un || '').toLowerCase().replace(/^@/, '').replace(/^https?:\/\/.*\//, ''); return Object.values(db.rooms).find(r => r.username === un); }
function findPostByLink(link) {
  const m = String(link || '').trim().match(/me\.trixw\.([a-z0-9_]{4,20})([a-z0-9]{6})(?:[\/?#].*)?$/i); if (!m) return null;
  const full = String(link).trim().match(/me\.trixw\.([a-z0-9_]+)$/i); let un, slug;
  if (full) { const s = full[1].toLowerCase(); slug = s.slice(-6); un = s.slice(0, -6); } else { un = m[1].toLowerCase(); slug = m[2].toLowerCase(); }
  const r = findRoomByUser(un); if (!r) return null;
  return db.messages.find(x => x.slug === slug && x.to === r.id) || null;
}
function newFake() {
  if (!AV_CACHE) AV_CACHE = AV_COLS.map(c => makeAvatarPng(c[0], c[1]));
  let u, tries = 0;
  do { u = pick(UP) + (Math.random() < 0.5 ? '_' : '') + Math.floor(Math.random() * 99999); tries++; } while ((nameTaken(u) || !/^[a-z0-9_]{4,20}$/.test(u)) && tries < 20);
  if (nameTaken(u)) return null;
  const ln = pick(LN);
  const rec = { salt: 'x', hash: '!', created: Date.now() - Math.floor(Math.random() * 20 * 86400000), name: (pick(FN) + (ln ? ' ' + ln : '')).slice(0, 30), bio: '', pins: [], fake: true, lastSeen: Date.now() - Math.floor(Math.random() * 3 * 86400000) };
  return { u, rec };
}
setInterval(() => {
  let ch = false;
  try {
    const j = spam.join;
    if (j && j.running) {
      const r = db.rooms[j.room]; if (!r) { j.running = false; j.note = 'الهدف اتحذف'; }
      else {
        const cand = (j.cand = j.cand || Object.keys(db.users).filter(u => !db.users[u].system && !db.users[u].bot && !r.members[u]));
        let n = 0; while (n < 25 && j.done < j.total && cand.length) { const u = cand.pop(); if (r.members[u]) continue; r.members[u] = { role: 'member', canPost: r.type === 'group', muted: false }; j.done++; n++; ch = true; }
        if (j.done >= j.total || !cand.length) { j.running = false; if (j.done < j.total) j.note = 'مفيش مستخدمين أكتر'; }
      }
    }
    const c = spam.create;
    if (c && c.running) {
      let n = 0; while (n < 25 && c.done < c.total) { const f = newFake(); if (!f) break; if (c.photos) { f.rec.avatar = AV_CACHE[Math.floor(Math.random() * AV_CACHE.length)]; f.rec.avatarV = 1; } db.users[f.u] = f.rec; c.done++; n++; ch = true; }
      if (c.done >= c.total) c.running = false;
    }
    const d = spam.del;
    if (d && d.running) {
      const fk = Object.keys(db.users).filter(u => db.users[u].fake).slice(0, 200);
      for (const u of fk) { for (const r of Object.values(db.rooms)) delete r.members[u]; delete db.users[u]; d.done++; ch = true; }
      if (!fk.length || d.done >= d.total) d.running = false;
    }
    const rj = spam.react;
    if (rj && rj.running) {
      let left = 0;
      for (const it of rj.posts) {
        if (it.d >= rj.per) continue;
        const add = Math.min(rj.step, rj.per - it.d); const each = Math.floor(add / rj.emojis.length); let rem = add - each * rj.emojis.length;
        it.m.fakeReact = it.m.fakeReact || {};
        for (const e of rj.emojis) { const x = each + (rem-- > 0 ? 1 : 0); if (x > 0) it.m.fakeReact[e] = (it.m.fakeReact[e] || 0) + x; }
        it.d += add; rj.done += add; ch = true; if (it.d < rj.per) left++;
      }
      if (!left) rj.running = false;
    }
    const v = spam.views;
    if (v && v.running) {
      const m = v.mid; if (!m) v.running = false;
      else { const step = Math.max(1, Math.ceil(v.total / 40)); const add = Math.min(step, v.total - v.done); m.fakeViews = (m.fakeViews || 0) + add; v.done += add; ch = true; if (v.done >= v.total) v.running = false; }
    }
  } catch (e) { console.log('spam tick', e.message); }
  if (ch) save();
}, 500);
routes['GET /api/admin/spam/status'] = async (req, res) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  send(res, 200, { join: spamPub(spam.join), create: spamPub(spam.create), del: spamPub(spam.del), views: spamPub(spam.views), react: spamPub(spam.react), fake: Object.keys(db.users).filter(u => db.users[u].fake).length });
};
routes['POST /api/admin/spam/start'] = async (req, res) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  const b = await readBody(req); const job = String(b.job || '');
  if (job === 'join') {
    const r = findRoomByUser(b.target); if (!r) return send(res, 404, { error: 'مش لاقي القناة أو المجموعة دي' });
    const n = Math.max(1, Math.min(100000, parseInt(b.count) || 0)); if (!n) return send(res, 400, { error: 'اكتب العدد' });
    spam.join = { running: true, done: 0, total: n, room: r.id, target: '@' + r.username };
  } else if (job === 'create') {
    const n = Math.max(100, Math.min(10000, parseInt(b.count) || 0)); if (!parseInt(b.count) || parseInt(b.count) < 100 || parseInt(b.count) > 10000) return send(res, 400, { error: 'العدد من 100 ل 10000' });
    spam.create = { running: true, done: 0, total: n, photos: !!b.photos };
  } else if (job === 'del') {
    const f = Object.keys(db.users).filter(u => db.users[u].fake).length; if (!f) return send(res, 400, { error: 'مفيش حسابات منشأة' });
    spam.del = { running: true, done: 0, total: f };
  } else if (job === 'views') {
    const m = findPostByLink(b.link); if (!m) return send(res, 404, { error: 'الرابط ده مش لاقي منشور' });
    const n = Math.max(1, Math.min(100000000, parseInt(b.count) || 0)); if (!parseInt(b.count)) return send(res, 400, { error: 'اكتب العدد' });
    spam.views = { running: true, done: 0, total: n, mid: m, target: String(b.link).slice(0, 80) };
  } else if (job === 'react') {
    const ems = (Array.isArray(b.emojis) ? b.emojis : []).map(x => String(x).slice(0, 16)).filter(Boolean).slice(0, 40); if (!ems.length) return send(res, 400, { error: 'اختار تفاعل واحد على الأقل' });
    const per = parseInt(b.count) || 0; if (per < 1 || per > 100000000) return send(res, 400, { error: 'اكتب عدد التفاعلات' });
    let posts = [];
    if (String(b.link || '').trim()) {
      const m = findPostByLink(b.link); if (!m) return send(res, 404, { error: 'الرابط ده مش لاقي منشور' });
      const r = db.rooms[m.to]; if (!r || r.type !== 'channel') return send(res, 400, { error: 'الرابط لازم يكون منشور قناة' });
      posts = [m];
    } else {
      const r = findRoomByUser(b.channel); if (!r || r.type !== 'channel') return send(res, 404, { error: 'مش لاقي القناة دي' });
      posts = db.messages.filter(x => x.to === r.id && !x.deleted); if (!posts.length) return send(res, 400, { error: 'القناة مفيهاش منشورات' });
    }
    spam.react = { running: true, done: 0, total: per * posts.length, per, step: Math.max(1, Math.ceil(per / 40)), emojis: ems, posts: posts.map(m => ({ m, d: 0 })), target: posts.length + ' منشور' };
  } else return send(res, 400, { error: 'غير معروف' });
  send(res, 200, { ok: true });
};
routes['POST /api/admin/spam/stop'] = async (req, res) => {
  if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
  const b = await readBody(req); const j = spam[String(b.job || '')]; if (j) j.running = false; send(res, 200, { ok: true });
};
routes['GET /api/post/link'] = async (req, res, me, url) => {
  const id = parseInt(url.searchParams.get('id')); const m = db.messages.find(x => x.id === id);
  const r = m && db.rooms[m.to]; if (!r || !r.username || !canView(r, me)) return send(res, 404, { error: 'مفيش رابط للمنشور ده' });
  if (!m.slug) { let s; do { s = ''; for (let i = 0; i < 6; i++) s += 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]; } while (db.messages.some(x => x.slug === s)); m.slug = s; save(); }
  send(res, 200, { link: 'https://me.trixw.' + r.username + m.slug });
};
routes['GET /api/post/resolve'] = async (req, res, me, url) => {
  const m = findPostByLink('me.trixw.' + String(url.searchParams.get('s') || '')); const r = m && db.rooms[m.to]; if (!r) return send(res, 404, { error: 'المنشور مش موجود' });
  send(res, 200, { room: r.id, id: m.id });
};
for (const k of ['GET /api/admin/spam/status', 'POST /api/admin/spam/start', 'POST /api/admin/spam/stop']) open.add(k);

setInterval(() => {
  try {
    const list = db.scheduled || []; if (!list.length) return;
    const now = Date.now(); const due = list.filter(x => x.at <= now); if (!due.length) return;
    db.scheduled = list.filter(x => x.at > now);
    for (const x of due) {
      const t = x.to; const me = x.from;
      if (!db.users[me] || db.users[me].deleted) continue;
      if (isRoom(t)) { const r = roomOf(t); if (!r || !r.members[me] || !canPostIn(r, me)) continue; }
      else if (!db.users[t] || db.users[t].deleted || db.users[t].system || t === me) continue;
      const m = { id: db.nextId++, from: me, to: t, text: x.text, time: Date.now(), read: false, replyTo: x.replyTo || 0, reactions: {} };
      db.messages.push(m); if (t === BOT) botReply(me, m);
    }
    save();
  } catch (e) { console.error('sched', e); }
}, 10000);

const ERR_PAGE = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Trixw</title>
<style>html,body{height:100%;margin:0}body{display:flex;align-items:center;justify-content:center;background:#0f1722;color:#e8f1fb;font-family:system-ui,-apple-system,Segoe UI,Tahoma,sans-serif;text-align:center}
.w{padding:24px;max-width:420px}h1{font-size:21px;margin:14px 0 8px}p{color:#8fa3b8;margin:0;font-size:15px;line-height:1.6}
.gear{transform-origin:215px 130px;}.wr{transform-origin:215px 130px;}
.sp{}.sp2{}
@keyframes sp{to{transform:rotate(360deg)}}@keyframes wr{from{transform:rotate(-12deg)}to{transform:rotate(12deg)}}@keyframes bl{from{opacity:0}to{opacity:1}}</style></head><body><div class="w">
<svg viewBox="0 0 340 250" width="320" height="235" xmlns="http://www.w3.org/2000/svg">
<ellipse cx="170" cy="226" rx="150" ry="8" fill="#000" opacity=".22"/>
<g class="gear"><circle cx="215" cy="130" r="50" fill="#2AABEE"/>
<g fill="#2AABEE"><rect x="204" y="68" width="22" height="22" rx="5"/><rect x="204" y="170" width="22" height="22" rx="5"/><rect x="153" y="119" width="22" height="22" rx="5"/><rect x="255" y="119" width="22" height="22" rx="5"/>
<rect x="204" y="68" width="22" height="22" rx="5" transform="rotate(45 215 130)"/><rect x="204" y="170" width="22" height="22" rx="5" transform="rotate(45 215 130)"/><rect x="153" y="119" width="22" height="22" rx="5" transform="rotate(45 215 130)"/><rect x="255" y="119" width="22" height="22" rx="5" transform="rotate(45 215 130)"/></g>
<circle cx="215" cy="130" r="26" fill="#0f1722"/><circle cx="215" cy="130" r="12" fill="#1c8ed1"/></g>
<rect x="190" y="178" width="50" height="46" rx="6" fill="#26334a" opacity="0"/>
<g stroke-linecap="round" stroke-linejoin="round" fill="none">
<path d="M92 205 L128 206" stroke="#26334a" stroke-width="15"/>
<path d="M128 206 L112 168" stroke="#2c4a7a" stroke-width="17"/>
<path d="M112 168 L152 192 L152 218" stroke="#2c4a7a" stroke-width="17"/>
<path d="M152 220 L170 220" stroke="#26334a" stroke-width="13"/>
<path d="M112 168 L128 112" stroke="#34C759" stroke-width="34"/>
<path d="M126 118 L168 128" stroke="#f5c9a0" stroke-width="12"/></g>
<circle cx="134" cy="92" r="20" fill="#f5c9a0"/>
<path d="M113 90a21 21 0 0 1 42 -2z" fill="#FFB300"/><rect x="110" y="86" width="48" height="8" rx="4" fill="#FFB300"/>
<circle cx="146" cy="95" r="2.6" fill="#26334a"/><path d="M142 104q6 4 12 -1" stroke="#26334a" stroke-width="2.4" fill="none" stroke-linecap="round"/>
<g class="wr"><rect x="160" y="124" width="52" height="9" rx="4" fill="#cfd8e3"/><circle cx="214" cy="128.5" r="11" fill="none" stroke="#cfd8e3" stroke-width="7"/></g>
<circle cx="168" cy="128" r="8" fill="#f5c9a0"/>
<g class="sp" fill="#FFD60A"><circle cx="262" cy="96" r="3"/><circle cx="276" cy="110" r="2.5"/><circle cx="252" cy="86" r="2"/></g>
<g class="sp2" fill="#FFD60A"><circle cx="270" cy="150" r="3"/><circle cx="282" cy="136" r="2"/></g>
<rect x="30" y="196" width="46" height="28" rx="5" fill="#FF6B6B"/><rect x="44" y="188" width="18" height="10" rx="4" fill="none" stroke="#FF6B6B" stroke-width="4"/><rect x="30" y="206" width="46" height="4" fill="#00000030"/>
</svg>
<h1>نعمل على إصلاح المشكلة الآن</h1><p>تصفّح حينما يتم إصلاح المشكلة.<br>شكراً لك</p></div></body></html>
`;
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const key = req.method + ' ' + url.pathname;
  try {
    if (key === 'GET /' || key === 'GET /health') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Shati server is running');
    }
    if (key === 'GET /api/avatar') {
      const uq = (url.searchParams.get('u') || '').toLowerCase();
      const r = isRoom(uq) ? db.rooms[uq] : db.users[uq];
      if (!r || !r.avatar) { res.writeHead(404); return res.end(); }
      const buf = Buffer.from(r.avatar.replace(/^data:image\/\w+;base64,/, ''), 'base64');
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' });
      return res.end(buf);
    }
    if (key === 'POST /api/upload') {
      const me = authUser(req);
      if (!me) return send(res, 401, { error: 'سجل دخول الأول' });
      const chunks = []; let size = 0; const LIM = 20 * 1024 * 1024;
      await new Promise((ok, no) => {
        req.on('data', c => { size += c.length; if (size > LIM) { no(new Error('big')); req.destroy(); } else chunks.push(c); });
        req.on('end', ok); req.on('error', no);
      });
      const id = crypto.randomBytes(12).toString('hex');
      fs.mkdirSync(path.join(DATA_DIR, 'files'), { recursive: true });
      fs.writeFileSync(path.join(DATA_DIR, 'files', id), Buffer.concat(chunks));
      db.files = db.files || {};
      db.files[id] = { owner: me, name: (url.searchParams.get('name') || 'file').slice(0, 120), mime: (url.searchParams.get('mime') || 'application/octet-stream').slice(0, 80), size };
      save();
      return send(res, 200, { fid: id });
    }
    if (key === 'GET /api/file') {
      const me = authUser(req);
      if (!me && !adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
      const id = url.searchParams.get('id') || '';
      const f = (db.files || {})[id];
      const ok = f && (adminOk(req) || f.owner === me || db.messages.some(m => m.fid === id && visible(m, me)) || Object.values(db.users).some(u => (u.photos || []).includes(id) || (u.badge || '').startsWith('img|') && u.badge.includes(id)) || Object.values(db.chatBgs || {}).some(x => x.fid === id && x.users.includes(me)));
      if (!ok) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': f.mime, 'Content-Length': f.size, 'Cache-Control': 'private, max-age=86400' });
      return fs.createReadStream(path.join(DATA_DIR, 'files', id)).pipe(res);
    }
    if (key === 'POST /api/admin/update') {
      if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
      const chunks = []; let size = 0; const LIM = 120 * 1024 * 1024;
      await new Promise((ok, no) => {
        req.on('data', c => { size += c.length; if (size > LIM) { no(new Error('big')); req.destroy(); } else chunks.push(c); });
        req.on('end', ok); req.on('error', no);
      });
      const buf = Buffer.concat(chunks);
      if (buf.length < 1000 || buf[0] !== 0x50 || buf[1] !== 0x4b) return send(res, 400, { error: 'الملف ده مش APK' });
      fs.mkdirSync(path.dirname(UP_APK), { recursive: true });
      fs.writeFileSync(UP_APK, buf);
      db.updateMeta = { versionName: String(url.searchParams.get('v') || '').slice(0, 20) || 'جديدة', versionCode: Date.now(), time: Date.now() };
      db.updateHidden = false; save();
      return send(res, 200, { ok: true, size: buf.length });
    }
    if (key === 'POST /api/admin/update/delete') {
      if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
      try { fs.unlinkSync(UP_APK); } catch (e) {}
      db.updateMeta = null; db.updateHidden = true; save();
      return send(res, 200, { ok: true });
    }
    if (key === 'GET /api/admin/update') {
      if (!adminOk(req)) return send(res, 401, { error: 'سجل دخول الأول' });
      const on = !db.updateHidden && fs.existsSync(curApk());
      return send(res, 200, { active: on, size: on ? fs.statSync(curApk()).size : 0, versionName: curVer().versionName });
    }
    if (key === 'GET /api/app/info') {
      if (!authUser(req)) return send(res, 401, { error: 'سجل دخول الأول' });
      if (db.updateHidden || !fs.existsSync(curApk())) return send(res, 404, { error: 'مفيش نسخة' });
      return send(res, 200, Object.assign({ size: fs.statSync(curApk()).size }, curVer()));
    }
    if (key === 'GET /api/app/apk') {
      if (!authUser(req)) return send(res, 401, { error: 'سجل دخول الأول' });
      if (!fs.existsSync(curApk())) { res.writeHead(404); return res.end(); }
      const size = fs.statSync(curApk()).size;
      res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': size });
      const fd = fs.openSync(curApk(), 'r');
      const step = 64 * 1024, delay = Math.max(1, Math.round(step / (APK_KBPS * 1024) * 1000));
      let pos = 0, dead = false;
      res.on('close', () => { dead = true; });
      const pump = () => {
        if (dead) { try { fs.closeSync(fd); } catch (e) {} return; }
        const buf = Buffer.alloc(step); const n = fs.readSync(fd, buf, 0, step, pos);
        if (n <= 0) { fs.closeSync(fd); return res.end(); }
        pos += n;
        const next = () => setTimeout(pump, delay);
        if (res.write(buf.subarray(0, n))) next(); else res.once('drain', next);
      };
      pump();
      return;
    }
    const h = routes[key];
    if (!h) {
      if (req.method === 'GET' && !url.pathname.startsWith('/api/')) { res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(ERR_PAGE); }
      return send(res, 404, { error: 'نعمل على إصلاح المشكلة الآن' });
    }
    let me = null;
    if (!open.has(key)) {
      me = authUser(req);
      if (!me) return send(res, 401, { error: 'سجل دخول الأول' });
    }
    await h(req, res, me, url);
  } catch (e) {
    send(res, 400, { error: 'bad request' });
  }
}).listen(PORT, () => console.log('Shati server on ' + PORT));
