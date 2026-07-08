const $ = id => document.getElementById(id);
let photos = [];   // dataURL jpeg terkompres
let coords = null; // {lat,lng}

auth.load().then(user => {
  if (!user) location.replace('masuk.html?next=daftar.html');
});

/* ---------- isi pilihan ---------- */
CFG.CATEGORIES.forEach(c => {
  $('fCat').insertAdjacentHTML('beforeend', `<option value="${c.id}">${c.emoji} ${c.label}</option>`);
});
CFG.DAY_OPTIONS.forEach(d => {
  $('fDays').insertAdjacentHTML('beforeend', `<option value="${d.id}">${d.label}</option>`);
});

/* ---------- foto ---------- */
$('uploader').addEventListener('click', () => $('fPhotos').click());
$('fPhotos').addEventListener('change', async e => {
  for (const file of e.target.files) {
    if (photos.length >= 3) { toast('Maksimal 3 foto'); break; }
    try { photos.push(await compressImage(file)); }
    catch { toast('File dilewati: bukan gambar'); }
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
    () => { $('geoHint').textContent = 'Izin lokasi ditolak — lewati saja, ini opsional.'; },
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

/* ---------- AI deskripsi (LLM beneran via backend) ---------- */
$('btnAI').addEventListener('click', async () => {
  const name = $('fName').value.trim();
  const cat = $('fCat').value;
  if (!name) { toast('Isi nama usaha dulu — AI menulis dari data asli'); $('fName').focus(); return; }
  const btn = $('btnAI');
  btn.disabled = true; btn.textContent = '✨ Menulis…';
  $('aiHint').textContent = '';
  try {
    const r = await api.aiDescribe({
      name,
      category: catById(cat).label,
      facts: $('fFacts').value.trim(),
      priceMin: $('fPmin').value, priceMax: $('fPmax').value,
      address: $('fAddr').value.trim(),
    });
    $('fDesc').value = r.description;
    $('aiHint').textContent = 'Ditulis AI dari data yang kamu isi — silakan edit sesukamu.';
    $('aiHint').className = 'hint ok';
  } catch (err) {
    $('aiHint').textContent = err.message;
    $('aiHint').className = 'hint err';
  } finally {
    btn.disabled = false; btn.textContent = '✨ Tulis dengan AI';
  }
});

/* ---------- submit ---------- */
$('form').addEventListener('submit', async e => {
  e.preventDefault();
  $('formErr').textContent = '';
  const wa = $('fWa').value.replace(/\D/g, '');
  if (wa.length < 9) { $('formErr').textContent = 'Nomor WhatsApp tidak valid.'; return; }
  const pmin = parseInt($('fPmin').value, 10) || null;
  const pmax = parseInt($('fPmax').value, 10) || null;
  if (pmin && pmax && pmax < pmin) { $('formErr').textContent = 'Harga termahal lebih kecil dari termurah.'; return; }

  const payload = {
    name: $('fName').value.trim(),
    category: $('fCat').value,
    wa,
    address: $('fAddr').value.trim(),
    price: { min: pmin, max: pmax },
    hours: { days: $('fDays').value, open: $('fOpen').value, close: $('fClose').value },
    facts: $('fFacts').value.trim(),
    description: $('fDesc').value.trim(),
    photos,
    lat: coords ? coords.lat : null,
    lng: coords ? coords.lng : null,
  };

  const btn = $('btnSubmit');
  btn.disabled = true; btn.textContent = 'Mendaftarkan…';
  try {
    const r = await api.createStore(payload);
    const base = location.origin + location.pathname.replace(/daftar\.html.*/, '');
    const storeUrl = base + 'toko.html?id=' + r.id;
    $('outStore').textContent = storeUrl;
    $('goStore').href = storeUrl;
    auth.load(true); // refresh daftar toko milik akun
    $('form').classList.add('hide');
    $('success').classList.remove('hide');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) {
    $('formErr').textContent = err.message;
  } finally {
    btn.disabled = false; btn.textContent = 'Daftarkan Usaha';
  }
});

/* salin */
document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
  await navigator.clipboard.writeText($(b.dataset.copy).textContent);
  toast('✓ Disalin');
}));
