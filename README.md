# Avarith UMKM

Direktori usaha lokal (UMKM) Indonesia — tempat pemilik usaha mendaftarkan tokonya dan pengunjung mencari usaha di sekitar mereka, lengkap dengan rekomendasi bertenaga AI.

Dibangun dengan **Node.js murni tanpa dependency** (hanya modul bawaan `http`, `https`, `fs`, `crypto`). Frontend berupa HTML/CSS/JavaScript statis tanpa framework.

---

## Fitur

- **Direktori toko** — daftar UMKM dengan kategori, foto, jam buka, kisaran harga, lokasi (peta), dan kontak WhatsApp.
- **Akun & autentikasi** — daftar/masuk dengan nomor WhatsApp + password. Password di-hash dengan `scrypt` + salt per user, sesi disimpan server-side lewat cookie `HttpOnly`.
- **Kelola toko** — pemilik bisa membuat, mengubah, dan menghapus tokonya sendiri (maks. 3 foto per toko).
- **Deskripsi AI** — bantu tulis deskripsi profil UMKM otomatis dari data pemilik (mendukung Google Gemini atau Anthropic Claude).
- **Rekomendasi AI** — pengunjung mengetik apa yang dicari, AI memilih toko paling cocok dari direktori.
- **Keamanan bawaan** — rate limiting per IP/user, security headers (CSP, X-Frame-Options, dll.), validasi & normalisasi input.
- **Penyimpanan fleksibel** — otomatis pakai **Supabase** (Postgres + Storage) bila dikonfigurasi, atau **file JSON lokal** untuk pengembangan.

---

## Struktur proyek

```
avarith-umkm-deploy/
├── index.html          # halaman utama / direktori
├── daftar.html         # daftar akun
├── masuk.html          # masuk / login
├── kelola.html         # kelola toko milik sendiri
├── toko.html           # detail satu toko
├── privasi.html        # kebijakan privasi
├── server.js           # entry point (memanggil backend/server.js)
├── package.json
├── assets/             # logo & favicon
├── css/                # app.css, tokens.css
├── js/                 # config.js + skrip per halaman
└── backend/
    ├── server.js       # seluruh logika backend & API
    ├── config.json     # KUNCI RAHASIA (jangan di-commit)
    ├── users.json      # data user (dibuat otomatis)
    ├── sessions.json   # sesi login (dibuat otomatis)
    └── stores.json     # data toko (dibuat otomatis)
```

---

## Menjalankan secara lokal

Butuh **Node.js 18+**. Tanpa `npm install` karena tidak ada dependency.

```bash
node server.js
# atau
npm start
```

Buka http://localhost:8787

Server bisa jalan tanpa konfigurasi apa pun: data disimpan ke file JSON di `backend/` dan fitur AI nonaktif sampai diberi API key.

---

## Konfigurasi

Konfigurasi lewat **environment variable** (disarankan untuk produksi) atau file `backend/config.json`.

| Kunci | Kegunaan |
|-------|----------|
| `AI_API_KEY` | API key AI. Diawali `sk-ant` → dipakai Anthropic Claude, selain itu → Google Gemini. Kosongkan untuk menonaktifkan fitur AI. |
| `AI_MODEL` | Nama model (mis. `gemini-2.0-flash` atau `claude-haiku-4-5-20251001`). Opsional. |
| `SUPABASE_URL` | URL project Supabase. Kosongkan untuk pakai penyimpanan file JSON lokal. |
| `SUPABASE_API_KEY` | Service key Supabase. |
| `PORT` | Port server (default `8787`). |

Contoh `backend/config.json`:

```json
{
  "AI_API_KEY": "sk-ant-...",
  "AI_MODEL": "claude-haiku-4-5-20251001",
  "SUPABASE_URL": "https://xxxxx.supabase.co",
  "SUPABASE_API_KEY": "xxxxx"
}
```

> Environment variable selalu diutamakan di atas `config.json`.

### Supabase (opsional)

Bila `SUPABASE_URL` dan `SUPABASE_API_KEY` diisi, backend memakai tabel berikut lewat REST API:

- `av_users` — kolom: `id`, `name`, `wa`, `salt`, `hash`, `created_at`
- `av_stores` — kolom: `id`, `owner_id`, `created_at`, `data` (JSON)
- `av_sessions` — kolom: `token`, `user_id`, `exp`
- Bucket Storage publik bernama `photos` untuk foto toko.

Tanpa Supabase, semua data (termasuk foto di folder `uploads/`) disimpan lokal — **akan hilang saat redeploy** di platform yang ephemeral.

---

## Lisensi

Proyek privat (`"private": true`). Sesuaikan lisensi sesuai kebutuhanmu.
