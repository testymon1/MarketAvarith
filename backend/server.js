
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');            // folder frontend
const DATA_FILE = path.join(__dirname, 'stores.json');
const USERS_FILE = path.join(__dirname, 'users.json');
const SESS_FILE = path.join(__dirname, 'sessions.json');
const UPLOAD_DIR = path.join(ROOT, 'uploads');
const CONFIG_FILE = path.join(__dirname, 'config.json');
const PORT = process.env.PORT || 8787;

const MAX_BODY = 8 * 1024 * 1024;   // 8 MB (3 foto terkompres aman)
const MAX_PHOTO = 900 * 1024;       // per foto setelah decode
const SESSION_DAYS = 30;
const CATEGORIES = ['makanan','minuman','elektronik','fashion','rumah','kerajinan','jasa','kecantikan','edukasi','kesehatan'];
const DAY_IDS = ['setiap','senin-jumat','senin-sabtu'];

/* ---------- error dengan status HTTP ---------- */
const httpError = (status, msg) => Object.assign(new Error(msg), { status });

/* ---------- file JSON ---------- */
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2));
}
const loadConfig = () => readJson(CONFIG_FILE, {});
const loadStores = () => readJson(DATA_FILE, []);
const saveStores = (s) => writeJson(DATA_FILE, s);
const loadUsers = () => readJson(USERS_FILE, []);
const saveUsers = (u) => writeJson(USERS_FILE, u);


const SB_URL = String(process.env.SUPABASE_URL || loadConfig().SUPABASE_URL || '').replace(/\/+$/, '');
const SB_KEY = process.env.SUPABASE_API_KEY || loadConfig().SUPABASE_API_KEY || '';
const SB_ON = !!(SB_URL && SB_KEY);

function sbRaw(method, apiPath, body, contentType) {
  return new Promise((resolve, reject) => {
    const u = new URL(SB_URL + apiPath);
    const req = https.request({
      hostname: u.hostname, path: u.pathname + u.search, method,
      headers: {
        apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY,
        ...(contentType ? { 'Content-Type': contentType } : {}),
      },
    }, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try { resolve(data ? JSON.parse(data) : null); } catch { resolve(null); }
        } else reject(httpError(502, 'Database bermasalah, coba lagi sebentar lagi.'));
      });
    });
    req.on('error', () => reject(httpError(502, 'Tidak bisa menghubungi database.')));
    req.setTimeout(15000, () => { req.destroy(); reject(httpError(502, 'Database timeout.')); });
    req.end(body || undefined);
  });
}
const sbJson = (method, p, obj) => sbRaw(method, p, obj ? JSON.stringify(obj) : null, obj ? 'application/json' : undefined);

/* ---------- lapisan penyimpanan (async, Supabase atau file JSON) ---------- */
const rowToStore = r => ({ id: r.id, ownerId: r.owner_id, createdAt: Number(r.created_at), ...r.data });
const storeToRow = s => { const { id, ownerId, createdAt, ...data } = s; return { id, owner_id: ownerId, created_at: createdAt, data }; };
const rowToUser = r => r ? { id: r.id, name: r.name, wa: r.wa, salt: r.salt, hash: r.hash } : null;

async function dbStores() {
  if (!SB_ON) return loadStores();
  return (await sbJson('GET', '/rest/v1/av_stores?select=*&order=created_at.desc') || []).map(rowToStore);
}
async function dbInsertStore(s) {
  if (!SB_ON) { const a = loadStores(); a.push(s); return saveStores(a); }
  await sbJson('POST', '/rest/v1/av_stores', storeToRow(s));
}
async function dbUpdateStore(s) {
  if (!SB_ON) { const a = loadStores(); const i = a.findIndex(x => x.id === s.id); if (i > -1) { a[i] = s; saveStores(a); } return; }
  await sbJson('PATCH', '/rest/v1/av_stores?id=eq.' + encodeURIComponent(s.id), storeToRow(s));
}
async function dbDeleteStore(id) {
  if (!SB_ON) return saveStores(loadStores().filter(x => x.id !== id));
  await sbJson('DELETE', '/rest/v1/av_stores?id=eq.' + encodeURIComponent(id));
}
async function dbFindUserByWa(wa) {
  if (!SB_ON) return loadUsers().find(u => u.wa === wa) || null;
  const r = await sbJson('GET', '/rest/v1/av_users?select=*&wa=eq.' + encodeURIComponent(wa));
  return rowToUser(r && r[0]);
}
async function dbFindUserById(id) {
  if (!SB_ON) return loadUsers().find(u => u.id === id) || null;
  const r = await sbJson('GET', '/rest/v1/av_users?select=*&id=eq.' + encodeURIComponent(id));
  return rowToUser(r && r[0]);
}
async function dbInsertUser(u) {
  if (!SB_ON) { const a = loadUsers(); a.push(u); return saveUsers(a); }
  await sbJson('POST', '/rest/v1/av_users', { id: u.id, name: u.name, wa: u.wa, salt: u.salt, hash: u.hash, created_at: u.createdAt });
}

/* key & ownerId tidak pernah keluar ke publik */
function publicView(s) {
  const { key, ownerId, ...pub } = s;
  return pub;
}

/* ---------- password (scrypt + salt per user, perbandingan waktu-konstan) ---------- */
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
function verifyPassword(password, user) {
  const calc = crypto.scryptSync(password, user.salt, 64);
  const ref = Buffer.from(user.hash, 'hex');
  return calc.length === ref.length && crypto.timingSafeEqual(calc, ref);
}
/* dipakai saat user tidak ditemukan supaya durasi login gagal tetap mirip */
const DUMMY_USER = { salt: 'x'.repeat(32), hash: hashPassword('dummy-password', 'x'.repeat(32)) };

/* ---------- sesi (token acak, disimpan server-side, cookie HttpOnly) ---------- */
let SESSIONS = readJson(SESS_FILE, {});
function pruneSessions() {
  const now = Date.now();
  let dirty = false;
  for (const [t, s] of Object.entries(SESSIONS)) {
    if (!s || s.exp < now) { delete SESSIONS[t]; dirty = true; }
  }
  if (dirty) writeJson(SESS_FILE, SESSIONS);
}
pruneSessions();

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const exp = Date.now() + SESSION_DAYS * 864e5;
  if (SB_ON) await sbJson('POST', '/rest/v1/av_sessions', { token, user_id: userId, exp });
  else { SESSIONS[token] = { userId, exp }; writeJson(SESS_FILE, SESSIONS); }
  return token;
}
async function destroySession(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return;
  if (SB_ON) await sbJson('DELETE', '/rest/v1/av_sessions?token=eq.' + token).catch(() => {});
  else if (SESSIONS[token]) { delete SESSIONS[token]; writeJson(SESS_FILE, SESSIONS); }
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  return out;
}
function sessionToken(req) { return parseCookies(req).avsess || null; }
async function getSession(token) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  if (!SB_ON) {
    const s = SESSIONS[token];
    return s && s.exp > Date.now() ? s : null;
  }
  const r = await sbJson('GET', '/rest/v1/av_sessions?select=*&token=eq.' + token);
  const s = r && r[0];
  if (!s) return null;
  if (Number(s.exp) < Date.now()) { destroySession(token).catch(() => {}); return null; }
  return { userId: s.user_id, exp: Number(s.exp) };
}
async function currentUser(req) {
  const s = await getSession(sessionToken(req));
  return s ? await dbFindUserById(s.userId) : null;
}
function appendCookie(res, cookie) {
  const prev = res.getHeader('Set-Cookie') || [];
  res.setHeader('Set-Cookie', [...(Array.isArray(prev) ? prev : [prev]), cookie]);
}
function cookieFlags(req) {
  return (req.headers['x-forwarded-proto'] === 'https') ? '; Secure' : '';
}
function setSessionCookie(req, res, token, maxAgeSec) {
  appendCookie(res, `avsess=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${cookieFlags(req)}`);
}
/* ID anonim untuk pengunjung tanpa akun — dipakai untuk batas wajar fitur AI,
   bukan pelacakan. Dibuat otomatis saat pertama kali memakai API. */
function ensureAnonId(req, res) {
  let id = parseCookies(req).avid;
  if (!/^[a-f0-9]{32}$/.test(id || '')) {
    id = crypto.randomBytes(16).toString('hex');
    appendCookie(res, `avid=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${180 * 86400}${cookieFlags(req)}`);
  }
  return id;
}

/* ---------- rate limit sederhana (in-memory, per kunci) ---------- */
const RATE = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const arr = (RATE.get(key) || []).filter(t => now - t < windowMs);
  if (arr.length >= max) { RATE.set(key, arr); return false; }
  arr.push(now);
  RATE.set(key, arr);
  return true;
}
const ipOf = (req) => req.socket.remoteAddress || '?';

/* ---------- util ---------- */
function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > MAX_BODY) { reject(httpError(413, 'Body terlalu besar')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(httpError(400, 'JSON tidak valid')); }
    });
    req.on('error', reject);
  });
}
function requireJson(req) {
  const ct = req.headers['content-type'] || '';
  if (!ct.includes('application/json')) throw httpError(415, 'Content-Type harus application/json');
}
async function requireUser(req) {
  const user = await currentUser(req);
  if (!user) throw httpError(401, 'Masuk dulu untuk melanjutkan.');
  return user;
}
const clean = (v, max) => String(v ?? '').trim().slice(0, max);

/* ---------- validasi & normalisasi data toko ---------- */
async function validateStore(body, existing) {
  const name = clean(body.name, 80);
  if (name.length < 2) throw httpError(400, 'Nama usaha wajib diisi.');
  const category = CATEGORIES.includes(body.category) ? body.category : null;
  if (!category) throw httpError(400, 'Kategori tidak valid.');
  const wa = String(body.wa || '').replace(/\D/g, '');
  if (wa.length < 9 || wa.length > 15) throw httpError(400, 'Nomor WhatsApp tidak valid.');
  const address = clean(body.address, 160);
  if (!address) throw httpError(400, 'Alamat wajib diisi.');

  const pmin = Number.isFinite(+body.price?.min) && +body.price.min > 0 ? Math.round(+body.price.min) : null;
  const pmax = Number.isFinite(+body.price?.max) && +body.price.max > 0 ? Math.round(+body.price.max) : null;
  if (pmin && pmax && pmax < pmin) throw httpError(400, 'Harga maksimum lebih kecil dari minimum.');

  const hours = body.hours || {};
  const timeOk = t => /^\d{2}:\d{2}$/.test(t || '');
  const days = DAY_IDS.includes(hours.days) ? hours.days : 'setiap';

  const lat = Number.isFinite(+body.lat) ? +body.lat : null;
  const lng = Number.isFinite(+body.lng) ? +body.lng : null;

  return {
    name, category, wa, address,
    price: { min: pmin, max: pmax },
    hours: (timeOk(hours.open) && timeOk(hours.close)) ? { days, open: hours.open, close: hours.close } : null,
    facts: clean(body.facts, 200),
    description: clean(body.description, 600),
    lat, lng,
    photos: await savePhotos(body.photos, existing),
  };
}

const SB_PHOTO_BASE = SB_URL + '/storage/v1/object/public/photos/';
function isKeptPhoto(p) {
  if (SB_ON) return p.startsWith(SB_PHOTO_BASE) && /^[a-f0-9]+\.jpg$/.test(p.slice(SB_PHOTO_BASE.length));
  return /^uploads\/[a-z0-9-]+\.jpg$/.test(p);
}
async function savePhotos(input, existing) {
  if (!Array.isArray(input)) return existing ? existing.photos || [] : [];
  const out = [];
  for (const p of input.slice(0, 3)) {
    if (typeof p !== 'string') continue;
    if (isKeptPhoto(p)) { out.push(p); continue; }
    const m = p.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
    if (!m) continue;
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > MAX_PHOTO || buf.length < 100) continue;
    const fname = crypto.randomBytes(10).toString('hex') + '.jpg';
    if (SB_ON) {
      await sbRaw('POST', '/storage/v1/object/photos/' + fname, buf, 'image/jpeg');
      out.push(SB_PHOTO_BASE + fname);
    } else {
      if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);
      fs.writeFileSync(path.join(UPLOAD_DIR, fname), buf);
      out.push('uploads/' + fname);
    }
  }
  return out;
}
function deletePhotos(store, keep = []) {
  for (const p of store.photos || []) {
    if (keep.includes(p) || !isKeptPhoto(p)) continue;
    if (SB_ON) sbJson('DELETE', '/storage/v1/object/photos/' + p.slice(SB_PHOTO_BASE.length)).catch(() => {});
    else { try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(p))); } catch {} }
  }
}

const AI_PROMPT = (d) => `Tulis deskripsi profil untuk sebuah UMKM di direktori lokal Indonesia.

Data asli dari pemilik (HANYA gunakan ini, JANGAN menambah fakta, angka, atau klaim apa pun yang tidak ada di data):
- Nama usaha: ${d.name}
- Kategori: ${d.category}
${d.facts ? '- Keunggulan menurut pemilik: ' + d.facts : ''}
${d.priceMin ? '- Kisaran harga: mulai Rp' + d.priceMin + ' ribu' + (d.priceMax ? ' sampai Rp' + d.priceMax + ' ribu' : '') : ''}
${d.address ? '- Alamat: ' + d.address : ''}

Aturan:
- Bahasa Indonesia, ramah tapi profesional, 2-4 kalimat.
- Tanpa markdown, tanpa emoji, tanpa tanda kutip.
- Jangan sebut rating, "terbaik", "nomor 1", atau klaim yang tidak ada di data.
- Langsung tulis deskripsinya saja.`;

const AI_RECOMMEND_PROMPT = (query, stores) => `Kamu adalah asisten rekomendasi untuk direktori UMKM lokal Indonesia.

Permintaan pengunjung: "${query}"

Daftar toko yang tersedia (JSON):
${JSON.stringify(stores)}

Balas HANYA dengan JSON valid tanpa markdown, tanpa teks lain:
{"ids": ["id_toko", ...], "reason": "penjelasan singkat"}

Aturan:
- Pilih maksimal 3 id dari daftar di atas, urutkan dari yang paling cocok.
- HANYA gunakan data yang ada di daftar — jangan mengarang fakta, harga, atau klaim.
- "reason": 1-2 kalimat bahasa Indonesia yang ramah, jelaskan kenapa cocok.
- Kalau tidak ada yang cocok, balas {"ids": [], "reason": "penjelasan jujur kenapa tidak ada yang cocok"}.`;

function runAI(prompt) {
  const cfg = loadConfig();
  const key = process.env.AI_API_KEY || cfg.AI_API_KEY;
  if (!key) return Promise.reject(httpError(503, 'AI belum aktif: isi AI_API_KEY di backend/config.json.'));
  return key.startsWith('sk-ant') ? callAnthropic(key, prompt, cfg) : callGemini(key, prompt, cfg);
}
function callAI(data) {
  return runAI(AI_PROMPT(data));
}

function httpsJson(options, payload) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, res => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(body); } catch {}
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(parsed);
        else reject(new Error(parsed.error?.message || ('AI provider error ' + res.statusCode)));
      });
    });
    req.on('error', () => reject(new Error('Tidak bisa menghubungi provider AI (cek koneksi server).')));
    req.setTimeout(30000, () => { req.destroy(); reject(new Error('AI timeout.')); });
    req.end(JSON.stringify(payload));
  });
}

async function callGemini(key, prompt, cfg) {
  const model = cfg.AI_MODEL || 'gemini-2.0-flash';
  const r = await httpsJson({
    hostname: 'generativelanguage.googleapis.com',
    path: `/v1beta/models/${model}:generateContent`,
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
  }, { contents: [{ parts: [{ text: prompt }] }] });
  const text = r.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '';
  if (!text.trim()) throw new Error('AI tidak mengembalikan teks.');
  return text.trim();
}

async function callAnthropic(key, prompt, cfg) {
  const model = cfg.AI_MODEL || 'claude-haiku-4-5-20251001';
  const r = await httpsJson({
    hostname: 'api.anthropic.com',
    path: '/v1/messages',
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
  }, { model, max_tokens: 400, messages: [{ role: 'user', content: prompt }] });
  const text = (r.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  if (!text.trim()) throw new Error('AI tidak mengembalikan teks.');
  return text.trim();
}

/* ==========================================================================
   Router API
   ========================================================================== */
async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const stores = await dbStores();
  const anonId = ensureAnonId(req, res);

  /* ---------- AUTH ---------- */
  // POST /api/auth/register
  if (req.method === 'POST' && parts[1] === 'auth' && parts[2] === 'register' && parts.length === 3) {
    requireJson(req);
    if (!rateLimit('reg:' + ipOf(req), 5, 3600e3)) throw httpError(429, 'Terlalu banyak percobaan. Coba lagi nanti.');
    const body = await readBody(req);
    const name = clean(body.name, 60);
    if (name.length < 2) throw httpError(400, 'Nama wajib diisi (min. 2 huruf).');
    const wa = String(body.wa || '').replace(/\D/g, '');
    if (wa.length < 9 || wa.length > 15) throw httpError(400, 'Nomor WhatsApp tidak valid.');
    const password = String(body.password || '');
    if (password.length < 8) throw httpError(400, 'Password minimal 8 karakter.');
    if (password.length > 200) throw httpError(400, 'Password terlalu panjang.');

    if (await dbFindUserByWa(wa)) throw httpError(409, 'Nomor WhatsApp ini sudah terdaftar. Silakan masuk.');
    const salt = crypto.randomBytes(16).toString('hex');
    const user = {
      id: crypto.randomBytes(8).toString('hex'),
      name, wa, salt,
      hash: hashPassword(password, salt),
      createdAt: Date.now(),
    };
    await dbInsertUser(user);
    setSessionCookie(req, res, await createSession(user.id), SESSION_DAYS * 86400);
    return json(res, 201, { user: { id: user.id, name: user.name, wa: user.wa } });
  }

  // POST /api/auth/login
  if (req.method === 'POST' && parts[1] === 'auth' && parts[2] === 'login' && parts.length === 3) {
    requireJson(req);
    if (!rateLimit('login:' + ipOf(req), 10, 600e3)) throw httpError(429, 'Terlalu banyak percobaan login. Tunggu 10 menit.');
    const body = await readBody(req);
    const wa = String(body.wa || '').replace(/\D/g, '');
    const password = String(body.password || '');
    const user = await dbFindUserByWa(wa);
    const ok = verifyPassword(password, user || DUMMY_USER) && !!user;
    if (!ok) throw httpError(401, 'Nomor WhatsApp atau password salah.');
    setSessionCookie(req, res, await createSession(user.id), SESSION_DAYS * 86400);
    return json(res, 200, { user: { id: user.id, name: user.name, wa: user.wa } });
  }

  // POST /api/auth/logout
  if (req.method === 'POST' && parts[1] === 'auth' && parts[2] === 'logout' && parts.length === 3) {
    await destroySession(sessionToken(req));
    setSessionCookie(req, res, '', 0);
    return json(res, 200, { ok: true });
  }

  // GET /api/auth/me
  if (req.method === 'GET' && parts[1] === 'auth' && parts[2] === 'me' && parts.length === 3) {
    const user = await currentUser(req);
    if (!user) return json(res, 401, { error: 'Belum masuk.' });
    const mine = stores.filter(s => s.ownerId === user.id)
      .map(s => ({ id: s.id, name: s.name, category: s.category, createdAt: s.createdAt }));
    return json(res, 200, { user: { id: user.id, name: user.name, wa: user.wa }, stores: mine });
  }

  /* ---------- STORES ---------- */
  // GET /api/stores
  if (req.method === 'GET' && parts.length === 2 && parts[1] === 'stores') {
    return json(res, 200, stores.map(publicView));
  }
  // GET /api/stores/:id
  if (req.method === 'GET' && parts.length === 3 && parts[1] === 'stores') {
    const s = stores.find(x => x.id === parts[2]);
    return s ? json(res, 200, publicView(s)) : json(res, 404, { error: 'Toko tidak ditemukan' });
  }
  // POST /api/stores — wajib login
  if (req.method === 'POST' && parts.length === 2 && parts[1] === 'stores') {
    requireJson(req);
    const user = await requireUser(req);
    if (!rateLimit('create:' + user.id, 5, 3600e3)) throw httpError(429, 'Terlalu banyak toko dibuat. Coba lagi nanti.');
    const body = await readBody(req);
    const data = await validateStore(body, null);
    const store = {
      id: crypto.randomBytes(5).toString('hex'),
      ownerId: user.id,
      createdAt: Date.now(),
      ...data,
    };
    await dbInsertStore(store);
    return json(res, 201, { id: store.id });
  }
  // PUT /api/stores/:id — wajib login + pemilik
  if (req.method === 'PUT' && parts.length === 3 && parts[1] === 'stores') {
    requireJson(req);
    const user = await requireUser(req);
    const body = await readBody(req);
    const s = stores.find(x => x.id === parts[2]);
    if (!s) throw httpError(404, 'Toko tidak ditemukan');
    if (s.ownerId !== user.id) throw httpError(403, 'Kamu bukan pemilik toko ini.');
    const data = await validateStore(body, s);
    deletePhotos(s, data.photos);           // hapus foto yang dibuang
    Object.assign(s, data, { updatedAt: Date.now() });
    await dbUpdateStore(s);
    return json(res, 200, publicView(s));
  }
  if (req.method === 'DELETE' && parts.length === 3 && parts[1] === 'stores') {
    const user = await requireUser(req);
    const i = stores.findIndex(x => x.id === parts[2]);
    if (i === -1) throw httpError(404, 'Toko tidak ditemukan');
    if (stores[i].ownerId !== user.id) throw httpError(403, 'Kamu bukan pemilik toko ini.');
    deletePhotos(stores[i]);
    await dbDeleteStore(stores[i].id);
    return json(res, 200, { ok: true });
  }

  /* ---------- AI ---------- */
  if (req.method === 'POST' && parts.length === 3 && parts[1] === 'ai' && parts[2] === 'describe') {
    requireJson(req);
    const user = await requireUser(req);
    if (!rateLimit('ai:' + user.id, 15, 3600e3)) throw httpError(429, 'Kuota AI per jam habis. Coba lagi nanti.');
    const body = await readBody(req);
    const name = clean(body.name, 80);
    if (name.length < 2) throw httpError(400, 'Nama usaha wajib diisi dulu.');
    const description = await callAI({
      name,
      category: clean(body.category, 40),
      facts: clean(body.facts, 200),
      priceMin: clean(body.priceMin, 8),
      priceMax: clean(body.priceMax, 8),
      address: clean(body.address, 160),
    });
    return json(res, 200, { description: description.slice(0, 600) });
  }

  if (req.method === 'POST' && parts.length === 3 && parts[1] === 'ai' && parts[2] === 'recommend') {
    requireJson(req);
    if (!rateLimit('rec:' + anonId, 10, 3600e3) || !rateLimit('recip:' + ipOf(req), 30, 3600e3)) {
      throw httpError(429, 'Kuota rekomendasi AI per jam habis. Coba lagi nanti.');
    }
    const body = await readBody(req);
    const query = clean(body.query, 160);
    if (query.length < 3) throw httpError(400, 'Tulis dulu apa yang kamu cari.');
    if (!stores.length) return json(res, 200, { ids: [], reason: 'Belum ada toko yang terdaftar di direktori.' });

    const compact = stores.slice(0, 120).map(s => ({
      id: s.id, name: s.name, category: s.category,
      price: s.price, hours: s.hours,
      facts: s.facts || undefined,
      address: s.address,
      description: s.description ? s.description.slice(0, 150) : undefined,
    }));
    const raw = await runAI(AI_RECOMMEND_PROMPT(query, compact));
    let parsed = { ids: [], reason: '' };
    try { parsed = JSON.parse((raw.match(/\{[\s\S]*\}/) || ['{}'])[0]); } catch {}
    const validIds = new Set(stores.map(s => s.id));
    const ids = (Array.isArray(parsed.ids) ? parsed.ids : []).filter(i => validIds.has(i)).slice(0, 3);
    const reason = clean(parsed.reason, 300) || (ids.length ? 'Ini yang paling cocok dengan pencarianmu.' : 'Tidak ada toko yang cocok dengan pencarianmu.');
    return json(res, 200, { ids, reason });
  }
  return json(res, 404, { error: 'Endpoint tidak dikenal' });
}

/* ==========================================================================
   Static file server
   ========================================================================== */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon',
};
function serveStatic(req, res, url) {
  let p;
  try { p = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end('Bad request'); }
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(ROOT, p));
  const blocked =
    !file.startsWith(ROOT + path.sep) ||
    p.includes('..') ||
    p.startsWith('/backend') ||
    path.basename(file).startsWith('.');
  if (blocked) { res.writeHead(403); return res.end('Forbidden'); }
  const ext = path.extname(file).toLowerCase();
  const mime = MIME[ext];
  if (!mime) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('404'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('404'); }
    const cache = ext === '.html' ? 'no-cache'
      : p.startsWith('/uploads/') || p.startsWith('/assets/') ? 'public, max-age=604800'
      : 'public, max-age=3600';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': cache });
    res.end(buf);
  });
}

/* ---------- security headers untuk semua respons ---------- */
function baseHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(), microphone=()');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; " +
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
    "font-src https://fonts.gstatic.com; " +
    "img-src 'self' data: blob:" + (SB_ON ? ' ' + SB_URL : '') + "; connect-src 'self'; " +
    "base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'");
}

/* ---------- server ---------- */
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  baseHeaders(res);
  try {
    if (url.pathname.startsWith('/api/')) await handleApi(req, res, url);
    else serveStatic(req, res, url);
  } catch (err) {
    json(res, err.status || 400, { error: err.message || 'Terjadi kesalahan.' });
  }
}).listen(PORT, () => {
  const hasKey = !!(process.env.AI_API_KEY || loadConfig().AI_API_KEY);
  console.log('Avarith UMKM jalan di http://localhost:' + PORT);
  console.log('Database: ' + (SB_ON ? 'Supabase (' + SB_URL + ')' : 'file JSON lokal — data hilang saat redeploy!'));
  console.log('AI deskripsi: ' + (hasKey ? 'AKTIF' : 'NONAKTIF (isi AI_API_KEY di backend/config.json)'));
});
