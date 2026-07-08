let ALL = [];            // semua toko dari server
let state = { cat: 'semua', open: false, sort: 'baru', query: null, parsed: null, aiIds: null };
let userPos = null;      // {lat,lng} jika pengunjung mengizinkan

/* ---------- render kategori di sidebar ---------- */
function renderCats() {
  const counts = {};
  ALL.forEach(s => counts[s.category] = (counts[s.category] || 0) + 1);
  const el = document.getElementById('catList');
  el.querySelectorAll('.catbtn').forEach(b => b.remove());
  const mk = (id, label, emoji, n) => {
    const b = document.createElement('button');
    b.className = 'catbtn' + (state.cat === id ? ' on' : '');
    b.innerHTML = `<span>${emoji}</span> ${esc(label)} <span class="n">${n ?? ''}</span>`;
    b.onclick = () => { state.cat = id; renderCats(); render(); };
    el.appendChild(b);
  };
  mk('semua', 'Semua', '🏪', ALL.length);
  CFG.CATEGORIES.forEach(c => mk(c.id, c.label, c.emoji, counts[c.id] || 0));
}

/* ---------- pencarian pintar (berbasis aturan, transparan) ---------- */
function parseQuery(q) {
  const t = q.toLowerCase();
  const parsed = { text: [], cat: null, maxPrice: null, open: false, chips: [] };

  const CAT_WORDS = {
    makanan: ['makan', 'mie', 'bakmi', 'bakso', 'ayam', 'nasi', 'warung', 'sate', 'soto', 'keripik', 'kuliner', 'snack', 'camilan'],
    minuman: ['minum', 'kopi', 'teh', 'jus', 'boba', 'ngopi'],
    elektronik: ['elektronik', 'laptop', 'hp', 'handphone', 'komputer', 'servis hp', 'tv'],
    fashion: ['baju', 'fashion', 'kaos', 'hijab', 'sepatu', 'celana'],
    rumah: ['furnitur', 'perabot', 'mebel', 'dekorasi'],
    kerajinan: ['kerajinan', 'handmade', 'rajut', 'anyaman', 'souvenir', 'hadiah', 'kado'],
    jasa: ['jasa', 'servis', 'laundry', 'cukur', 'barbershop', 'sablon', 'fotokopi'],
    kecantikan: ['salon', 'kecantikan', 'skincare', 'makeup', 'spa'],
    edukasi: ['les', 'kursus', 'bimbel', 'privat'],
    kesehatan: ['apotek', 'klinik', 'obat', 'pijat', 'terapi'],
  };
  for (const [cat, words] of Object.entries(CAT_WORDS)) {
    if (words.some(w => t.includes(w))) { parsed.cat = cat; break; }
  }
  if (parsed.cat) parsed.chips.push(catById(parsed.cat).emoji + ' ' + catById(parsed.cat).label);

  const m = t.match(/(?:di ?bawah|maks\w*|budget|<)\s*rp?\.?\s*(\d+[\d.,]*)\s*(rb|ribu|k)?/);
  if (m) {
    let n = parseInt(m[1].replace(/[.,]/g, ''), 10);
    if (n >= 1000) n = Math.round(n / 1000);
    parsed.maxPrice = n;
    parsed.chips.push('≤ Rp' + n + 'rb');
  } else if (/\b(murah|termurah)\b/.test(t)) {
    parsed.chips.push('💸 urut harga termurah');
    parsed.cheap = true;
  }
  if (t.includes('buka')) { parsed.open = true; parsed.chips.push('🕐 buka sekarang'); }
  if (/(dekat|terdekat|sekitar)/.test(t)) { parsed.near = true; parsed.chips.push('📍 terdekat'); }

  parsed.text = t.replace(/(di ?bawah|maks\w*|budget|buka sekarang|buka|dekat sini|terdekat|dekat|yang|di|rp\.?\s*\d+[\d.,]*(rb|ribu|k)?)/g, ' ')
    .split(/\s+/).filter(w => w.length > 2);
  return parsed;
}

/* ---------- filter + render grid ---------- */
function visibleStores() {
  // hasil rekomendasi AI aktif → tampilkan hanya pilihan AI, sesuai urutannya
  if (state.aiIds && state.aiIds.length) {
    const list = state.aiIds.map(id => ALL.find(s => s.id === id)).filter(Boolean);
    if (userPos) list.forEach(s => { s._km = (s.lat && s.lng) ? haversineKm(userPos, { lat: s.lat, lng: s.lng }) : null; });
    return list;
  }
  let list = [...ALL];
  const p = state.parsed;

  if (state.cat !== 'semua') list = list.filter(s => s.category === state.cat);
  if (state.open || (p && p.open)) list = list.filter(s => isOpenNow(s) === true);
  if (p) {
    if (p.cat && state.cat === 'semua') list = list.filter(s => s.category === p.cat);
    if (p.maxPrice) list = list.filter(s => s.price && s.price.min && s.price.min <= p.maxPrice);
    if (p.text.length) {
      const hits = list.filter(s => {
        const blob = (s.name + ' ' + (s.description || '') + ' ' + (s.address || '')).toLowerCase();
        return p.text.some(w => blob.includes(w));
      });
      if (hits.length) list = hits; // kalau kosong, jangan buang hasil filter lain
    }
  }

  if (userPos) list.forEach(s => { s._km = (s.lat && s.lng) ? haversineKm(userPos, { lat: s.lat, lng: s.lng }) : null; });

  const sortMode = (p && (p.near || p.cheap)) ? (p.cheap ? 'murah' : 'dekat') : state.sort;
  if (sortMode === 'nama') list.sort((a, b) => a.name.localeCompare(b.name, 'id'));
  else if (sortMode === 'murah') list.sort((a, b) => (a.price?.min ?? 1e9) - (b.price?.min ?? 1e9));
  else if (sortMode === 'dekat') list.sort((a, b) => (a._km ?? 1e9) - (b._km ?? 1e9));
  else list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return list;
}

function cardHTML(s) {
  const open = isOpenNow(s);
  const photo = s.photos && s.photos[0]
    ? `<img src="${esc(s.photos[0])}" alt="${esc(s.name)}" loading="lazy">`
    : `<div class="initial">${esc(s.name.trim()[0] || '?').toUpperCase()}</div>`;
  const badge = open === null ? '' :
    `<span class="badge ${open ? 'open' : 'closed'}">${open ? '● Buka' : '● Tutup'}</span>`;
  const bits = [];
  const pl = priceLabel(s); if (pl) bits.push(`<span><b>${esc(pl)}</b></span>`);
  if (s._km != null) bits.push(`<span><b>${distLabel(s._km)}</b> darimu</span>`);
  const hl = hoursLabel(s); if (hl) bits.push(`<span>${esc(hl)}</span>`);
  return `<a class="tcard" href="toko.html?id=${encodeURIComponent(s.id)}">
    <div class="ph">${photo}${badge}</div>
    <div class="bd">
      <span class="muted" style="font-size:11.5px;font-weight:700">${catById(s.category).emoji} ${esc(catById(s.category).label)}</span>
      <h3>${esc(s.name)}</h3>
      <div class="meta">${bits.join('')}</div>
      <div class="addr">${esc(s.address || '')}</div>
    </div></a>`;
}

function render() {
  const grid = document.getElementById('grid');
  const list = visibleStores();
  document.getElementById('countLabel').textContent =
    ALL.length ? list.length + ' dari ' + ALL.length + ' usaha terdaftar' : '';

  if (!ALL.length) {
    grid.innerHTML = `<div class="empty"><div class="big">🏪</div>
      <h3>Belum ada UMKM terdaftar</h3>
      <p>Direktori ini masih kosong — semua toko di sini asli, didaftarkan langsung oleh pemiliknya. Jadilah yang pertama!</p>
      <a class="btn btn-p btn-lg" href="daftar.html">Daftarkan Usahamu — Gratis</a></div>`;
    return;
  }
  if (!list.length) {
    grid.innerHTML = `<div class="empty"><div class="big">🔎</div>
      <h3>Tidak ada yang cocok</h3>
      <p>Coba longgarkan filter, pilih kategori lain, atau ubah kata pencarianmu.</p>
      <button class="btn btn-o" data-reset>Reset pencarian</button></div>`;
    return;
  }
  grid.innerHTML = list.map(cardHTML).join('');
}

/* ---------- pencarian ---------- */
function runSearch(q) {
  q = (q || '').trim();
  const chipsEl = document.getElementById('smartChips');
  if (!q) { state.query = null; state.parsed = null; chipsEl.classList.add('hide'); render(); return; }
  state.query = q;
  state.parsed = parseQuery(q);
  clearAI();
  chipsEl.innerHTML = `<span class="lbl">Dipahami sebagai:</span>` +
    state.parsed.chips.map(c => `<span class="chip">${c}</span>`).join('') +
    `<span class="chip" style="background:transparent;border:1px solid var(--hair-2)">“${esc(q)}” <button data-reset aria-label="Hapus pencarian">✕</button></span>` +
    `<button type="button" class="chip aibtn" data-airec>✨ Rekomendasi AI</button>`;
  chipsEl.classList.remove('hide');
  if (state.parsed.near) requestLocation();
  render();
}
function resetSearch() {
  document.getElementById('q').value = '';
  runSearch('');
}

/* ---------- rekomendasi AI untuk pengunjung (tanpa login) ---------- */
function clearAI() {
  state.aiIds = null;
  const panel = document.getElementById('aiPanel');
  panel.classList.add('hide');
  panel.innerHTML = '';
}
async function askAI(btn) {
  if (!state.query) { toast('Ketik dulu apa yang kamu cari'); return; }
  if (btn) { btn.disabled = true; btn.textContent = '✨ Mencari…'; }
  const panel = document.getElementById('aiPanel');
  try {
    const r = await api.aiRecommend({ query: state.query });
    state.aiIds = r.ids;
    panel.innerHTML = `<span class="spark">✨</span>
      <div class="txt"><b>Rekomendasi AI</b><p>${esc(r.reason)}</p></div>
      <button type="button" class="btn btn-o btn-sm" data-aiclose>Tampilkan semua</button>`;
    panel.classList.remove('hide');
    render();
  } catch (err) {
    toast(err.message);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✨ Rekomendasi AI'; }
  }
}
document.addEventListener('click', e => {
  const rec = e.target.closest('[data-airec]');
  if (rec) { askAI(rec); return; }
  if (e.target.closest('[data-aiclose]')) { clearAI(); render(); }
});

function requestLocation() {
  if (userPos || !navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(
    pos => { userPos = { lat: pos.coords.latitude, lng: pos.coords.longitude }; render(); },
    () => toast('Lokasi tidak diizinkan — jarak tidak ditampilkan'),
    { timeout: 8000 }
  );
}

document.addEventListener('click', e => {
  if (e.target.closest('[data-reset]')) resetSearch();
});

/* ---------- init ---------- */
document.getElementById('searchForm').addEventListener('submit', e => {
  e.preventDefault();
  runSearch(document.getElementById('q').value);
});
document.getElementById('fOpen').addEventListener('change', e => { state.open = e.target.checked; render(); });
document.getElementById('fSort').addEventListener('change', e => {
  state.sort = e.target.value;
  if (state.sort === 'dekat') requestLocation();
  render();
});

(async function init() {
  try {
    ALL = await api.listStores();
  } catch (err) {
    document.getElementById('grid').innerHTML = `<div class="empty"><div class="big">⚠️</div>
      <h3>Server belum jalan</h3>
      <p>Jalankan <code>node backend/server.js</code> lalu buka <code>http://localhost:8787</code>. Halaman ini butuh API untuk menampilkan data toko yang asli.</p></div>`;
    return;
  }
  renderCats();
  render();
})();
