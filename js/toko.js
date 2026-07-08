(async function () {
  const page = document.getElementById('page');
  const id = new URLSearchParams(location.search).get('id');
  if (!id) { location.replace('index.html'); return; }

  let s;
  try { s = await api.getStore(id); }
  catch {
    page.innerHTML = `<div class="empty" style="margin:40px 0"><div class="big">🤷</div>
      <h3>Toko tidak ditemukan</h3><p>Mungkin sudah dihapus pemiliknya.</p>
      <a class="btn btn-p" href="index.html">Kembali ke direktori</a></div>`;
    return;
  }

  document.title = s.name + ' — Avarith UMKM';
  const cat = catById(s.category);
  const open = isOpenNow(s);
  const hl = hoursLabel(s);
  const pl = priceLabel(s);

  const gallery = (s.photos && s.photos.length)
    ? s.photos.map(p => `<img src="${esc(p)}" alt="Foto ${esc(s.name)}">`).join('')
    : `<div class="initial">${esc(s.name.trim()[0] || '?').toUpperCase()}</div>`;

  const mapsUrl = (s.lat && s.lng)
    ? `https://www.google.com/maps?q=${s.lat},${s.lng}`
    : `https://www.google.com/maps/search/${encodeURIComponent(s.name + ' ' + (s.address || ''))}`;

  const rows = [];
  if (pl) rows.push(['Kisaran harga', esc(pl)]);
  if (hl) rows.push(['Jam buka', esc(hl)]);
  rows.push(['Alamat', esc(s.address || '—')]);

  page.innerHTML = `
    <header class="store-head">
      <span class="cat">${cat.emoji} ${esc(cat.label)}</span>
      <h1>${esc(s.name)}</h1>
      <div class="meta">
        ${open === null ? '' : `<span class="${open ? 'status-open' : 'status-closed'}">${open ? '● Buka sekarang' : '● Sedang tutup'}</span>`}
        ${hl ? `<span>${esc(hl)}</span>` : ''}
      </div>
    </header>
    <div class="gallery">${gallery}</div>
    <div class="store-body">
      <div>
        ${s.description ? `<p class="store-desc">${esc(s.description)}</p>`
          : `<p class="muted">Pemilik belum menulis deskripsi.</p>`}
      </div>
      <aside class="sidecard">
        ${rows.map(([k, v]) => `<div class="row"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')}
        <hr>
        <a class="btn btn-wa" href="${waLink(s.wa, 'Halo, saya lihat ' + s.name + ' di Avarith UMKM.')}" target="_blank" rel="noopener">💬 Chat WhatsApp</a>
        <a class="btn btn-o" href="${mapsUrl}" target="_blank" rel="noopener">📍 Lihat di Peta</a>
        <span class="hint" style="text-align:center">Terdaftar ${new Date(s.createdAt).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
      </aside>
    </div>`;
})();
