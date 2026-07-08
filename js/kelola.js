const $ = id => document.getElementById(id);
let photos = [];
let coords = null;
let storeId = null;

CFG.CATEGORIES.forEach(c => $('fCat').insertAdjacentHTML('beforeend', `<option value="${c.id}">${c.emoji} ${c.label}</option>`));
CFG.DAY_OPTIONS.forEach(d => $('fDays').insertAdjacentHTML('beforeend', `<option value="${d.id}">${d.label}</option>`));

/* ---------- init: wajib login ---------- */
(async function init() {
  const user = await auth.load();
  if (!user) { location.replace('masuk.html?next=kelola.html'); return; }
  const pid = new URLSearchParams(location.search).get('id');
  if (pid && auth.stores.some(s => s.id === pid)) openEditor(pid);
  else renderList();
})();

/* ---------- daftar toko milik akun ---------- */
function renderList() {
  $('editor').classList.add('hide');
  $('list').classList.remove('hide');
  const el = $('storeList');
  if (!auth.stores.length) {
    el.innerHTML = `<div class="empty"><div class="big">🏪</div>
      <h3>Belum ada toko di akunmu</h3>
      <p>Daftarkan usahamu — gratis dan langsung tampil di direktori.</p>
      <a class="btn btn-p btn-lg" href="daftar.html">Daftarkan Usaha</a></div>`;
    return;
  }
  el.innerHTML = auth.stores.map(s => {
    const c = catById(s.category);
    return `<div class="sitem">
      <span class="emoji">${c.emoji}</span>
      <div class="t">
        <h3>${esc(s.name)}</h3>
        <span class="muted small">${esc(c.label)} · terdaftar ${new Date(s.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
      </div>
      <a class="btn btn-o btn-sm" href="toko.html?id=${encodeURIComponent(s.id)}">Lihat</a>
      <button type="button" class="btn btn-p btn-sm" data-edit="${esc(s.id)}">Edit</button>
    </div>`;
  }).join('');
}
$('storeList').addEventListener('click', e => {
  const b = e.target.closest('[data-edit]');
  if (!b) return;
  history.replaceState(null, '', 'kelola.html?id=' + encodeURIComponent(b.dataset.edit));
  openEditor(b.dataset.edit);
});

/* ---------- editor ---------- */
async function openEditor(id) {
  let s;
  try { s = await api.getStore(id); }
  catch { toast('Toko tidak ditemukan'); renderList(); return; }
  storeId = id;

  $('fName').value = s.name;
  $('fCat').value = s.category;
  $('fWa').value = s.wa;
  $('fAddr').value = s.address || '';
  $('fPmin').value = s.price?.min ?? '';
  $('fPmax').value = s.price?.max ?? '';
  $('fDays').value = s.hours?.days || 'setiap';
  $('fOpen').value = s.hours?.open || '09:00';
  $('fClose').value = s.hours?.close || '21:00';
  $('fFacts').value = s.facts || '';
  $('fDesc').value = s.description || '';
  photos = [...(s.photos || [])];
  coords = (s.lat && s.lng) ? { lat: s.lat, lng: s.lng } : null;
  $('geoHint').textContent = coords ? '✓ Titik tersimpan: ' + coords.lat.toFixed(5) + ', ' + coords.lng.toFixed(5) : 'Belum diatur.';
  $('viewStore').href = 'toko.html?id=' + encodeURIComponent(id);
  renderPreviews();

  $('list').classList.add('hide');
  $('editor').classList.remove('hide');
}

/* ---------- foto ---------- */
$('uploader').addEventListener('click', () => $('fPhotos').click());
$('fPhotos').addEventListener('change', async e => {
  for (const file of e.target.files) {
    if (photos.length >= 3) { toast('Maksimal 3 foto'); break; }
    try { photos.push(await compressImage(file)); } catch { toast('File dilewati: bukan gambar'); }
  }
  e.target.value = '';
  renderPreviews();
});
function renderPreviews() {
  $('previews').innerHTML = photos.map((p, i) =>
    `<div class="pv"><img src="${esc(p)}" alt="Foto ${i + 1}"><button type="button" data-i="${i}" aria-label="Hapus foto">✕</button></div>`
  ).join('');
}
$('previews').addEventListener('click', e => {
  const b = e.target.closest('button[data-i]');
  if (b) { photos.splice(+b.dataset.i, 1); renderPreviews(); }
});

/* ---------- lokasi ---------- */
$('btnGeo').addEventListener('click', () => {
  if (!navigator.geolocation) { $('geoHint').textContent = 'Browser tidak mendukung geolocation.'; return; }
  $('geoHint').textContent = 'Mengambil lokasi…';
  navigator.geolocation.getCurrentPosition(
    pos => {
      coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      $('geoHint').textContent = '✓ Titik tersimpan: ' + coords.lat.toFixed(5) + ', ' + coords.lng.toFixed(5);
      $('geoHint').className = 'hint ok';
    },
    () => { $('geoHint').textContent = 'Izin lokasi ditolak.'; },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

/* ---------- AI ---------- */
$('btnAI').addEventListener('click', async () => {
  const btn = $('btnAI');
  btn.disabled = true; btn.textContent = '✨ Menulis…';
  try {
    const r = await api.aiDescribe({
      name: $('fName').value.trim(),
      category: catById($('fCat').value).label,
      facts: $('fFacts').value.trim(),
      priceMin: $('fPmin').value, priceMax: $('fPmax').value,
      address: $('fAddr').value.trim(),
    });
    $('fDesc').value = r.description;
    $('aiHint').textContent = 'Ditulis AI dari data yang kamu isi — silakan edit.';
    $('aiHint').className = 'hint ok';
  } catch (err) {
    $('aiHint').textContent = err.message;
    $('aiHint').className = 'hint err';
  } finally {
    btn.disabled = false; btn.textContent = '✨ Tulis ulang dengan AI';
  }
});

/* ---------- simpan ---------- */
$('form').addEventListener('submit', async e => {
  e.preventDefault();
  $('formErr').textContent = '';
  const btn = $('btnSave');
  btn.disabled = true; btn.textContent = 'Menyimpan…';
  try {
    await api.updateStore(storeId, {
      name: $('fName').value.trim(),
      category: $('fCat').value,
      wa: $('fWa').value.replace(/\D/g, ''),
      address: $('fAddr').value.trim(),
      price: { min: parseInt($('fPmin').value, 10) || null, max: parseInt($('fPmax').value, 10) || null },
      hours: { days: $('fDays').value, open: $('fOpen').value, close: $('fClose').value },
      facts: $('fFacts').value.trim(),
      description: $('fDesc').value.trim(),
      photos,
      lat: coords ? coords.lat : null,
      lng: coords ? coords.lng : null,
    });
    toast('✓ Perubahan tersimpan');
  } catch (err) {
    $('formErr').textContent = err.message;
  } finally {
    btn.disabled = false; btn.textContent = 'Simpan Perubahan';
  }
});

$('btnDelete').addEventListener('click', () => $('deleteConfirm').classList.toggle('hide'));
$('btnDeleteYes').addEventListener('click', async () => {
  try {
    await api.deleteStore(storeId);
    toast('Toko dihapus');
    setTimeout(() => location.href = 'kelola.html', 800);
  } catch (err) {
    $('formErr').textContent = err.message;
  }
});
