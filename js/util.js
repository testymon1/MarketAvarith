const CFG = window.AVARITH;

/* ---------- API ---------- */
const api = {
  async req(path, opts = {}) {
    const res = await fetch(CFG.API_BASE + path, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ('Gagal (' + res.status + ')'));
    return data;
  },
  listStores()            { return this.req('/stores'); },
  getStore(id)            { return this.req('/stores/' + encodeURIComponent(id)); },
  createStore(payload)    { return this.req('/stores', { method: 'POST', body: payload }); },
  updateStore(id, payload){ return this.req('/stores/' + encodeURIComponent(id), { method: 'PUT', body: payload }); },
  deleteStore(id)         { return this.req('/stores/' + encodeURIComponent(id), { method: 'DELETE' }); },
  aiDescribe(payload)     { return this.req('/ai/describe', { method: 'POST', body: payload }); },
  aiRecommend(payload)    { return this.req('/ai/recommend', { method: 'POST', body: payload }); },
  authRegister(payload)   { return this.req('/auth/register', { method: 'POST', body: payload }); },
  authLogin(payload)      { return this.req('/auth/login', { method: 'POST', body: payload }); },
  authLogout()            { return this.req('/auth/logout', { method: 'POST', body: {} }); },
  authMe()                { return this.req('/auth/me'); },
};

const auth = {
  user: null,
  stores: [],
  _p: null,
  load(force) {
    if (!this._p || force) {
      this._p = api.authMe()
        .then(r => { this.user = r.user; this.stores = r.stores || []; return this.user; })
        .catch(() => { this.user = null; this.stores = []; return null; });
    }
    return this._p;
  },
  async logout() {
    try { await api.authLogout(); } catch {}
    this.user = null; this.stores = []; this._p = null;
  },
};

async function initNavAuth() {
  const el = document.getElementById('navAuth');
  if (!el) return;
  const user = await auth.load();
  if (user) {
    const first = String(user.name).trim().split(/\s+/)[0];
    el.innerHTML =
      `<a class="link" href="kelola.html">Toko Saya</a>
       <a class="btn btn-p btn-sm" href="daftar.html">Daftarkan Usaha</a>
       <span class="userchip hide-sm" title="${esc(user.name)}">👤 ${esc(first)}</span>
       <button type="button" class="linkbtn" id="navLogout">Keluar</button>`;
    document.getElementById('navLogout').addEventListener('click', async () => {
      await auth.logout();
      location.href = 'index.html';
    });
  } else {
    el.innerHTML =
      `<a class="link" href="masuk.html">Masuk</a>
       <a class="btn btn-p btn-sm" href="daftar.html">Daftarkan Usaha</a>`;
  }
}
if (document.getElementById('navAuth')) initNavAuth();

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/* ---------- kategori ---------- */
function catById(id) {
  return CFG.CATEGORIES.find(c => c.id === id) || { id, label: id, emoji: '🏪' };
}

/* ---------- jam buka ---------- */
function isOpenNow(store) {
  if (!store.hours || !store.hours.open || !store.hours.close) return null; // tidak diketahui
  const opt = CFG.DAY_OPTIONS.find(d => d.id === store.hours.days) || CFG.DAY_OPTIONS[0];
  const now = new Date();
  if (!opt.days.includes(now.getDay())) return false;
  const [oh, om] = store.hours.open.split(':').map(Number);
  const [ch, cm] = store.hours.close.split(':').map(Number);
  const mins = now.getHours() * 60 + now.getMinutes();
  const o = oh * 60 + om, c = ch * 60 + cm;
  return c > o ? (mins >= o && mins < c) : (mins >= o || mins < c); // dukung lewat tengah malam
}
function hoursLabel(store) {
  if (!store.hours || !store.hours.open) return null;
  const opt = CFG.DAY_OPTIONS.find(d => d.id === store.hours.days);
  return (opt ? opt.label : 'Setiap hari') + ' · ' + store.hours.open + '–' + store.hours.close;
}

function haversineKm(a, b) {
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function distLabel(km) {
  return km < 1 ? Math.round(km * 1000) + ' m' : (Math.round(km * 10) / 10) + ' km';
}

/* ---------- harga ---------- */
function priceLabel(store) {
  const p = store.price || {};
  if (p.min && p.max) return 'Rp' + p.min + '–' + p.max + 'rb';
  if (p.min) return 'mulai Rp' + p.min + 'rb';
  return null;
}

/* ---------- WhatsApp ---------- */
function waLink(number, text) {
  const digits = String(number || '').replace(/\D/g, '').replace(/^0/, '62');
  return 'https://wa.me/' + digits + (text ? '?text=' + encodeURIComponent(text) : '');
}

/* ---------- toast ---------- */
function toast(msg, ms = 2400) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), ms);
}

function compressImage(file, maxSide = 1000, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.round(img.width * scale);
      cv.height = Math.round(img.height * scale);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(img.src);
      resolve(cv.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('File bukan gambar yang valid'));
    img.src = URL.createObjectURL(file);
  });
}
