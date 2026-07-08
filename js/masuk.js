const $ = id => document.getElementById(id);

const ALLOWED_NEXT = ['index.html', 'daftar.html', 'kelola.html'];
const nextRaw = new URLSearchParams(location.search).get('next') || '';
const NEXT = ALLOWED_NEXT.includes(nextRaw) ? nextRaw : 'index.html';

/* sudah login? langsung lanjut */
auth.load().then(user => { if (user) location.replace(NEXT); });

/* ---------- tab ---------- */
function showTab(login) {
  $('tabLogin').classList.toggle('on', login);
  $('tabReg').classList.toggle('on', !login);
  $('loginForm').classList.toggle('hide', !login);
  $('regForm').classList.toggle('hide', login);
}
$('tabLogin').addEventListener('click', () => showTab(true));
$('tabReg').addEventListener('click', () => showTab(false));
if (new URLSearchParams(location.search).get('tab') === 'daftar') showTab(false);

/* ---------- masuk ---------- */
$('loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('loginErr').textContent = '';
  const btn = $('btnLogin');
  btn.disabled = true; btn.textContent = 'Memeriksa…';
  try {
    await api.authLogin({ wa: $('lWa').value, password: $('lPass').value });
    location.replace(NEXT);
  } catch (err) {
    $('loginErr').textContent = err.message;
    btn.disabled = false; btn.textContent = 'Masuk';
  }
});

/* ---------- buat akun ---------- */
$('regForm').addEventListener('submit', async e => {
  e.preventDefault();
  $('regErr').textContent = '';
  if ($('rPass').value !== $('rPass2').value) {
    $('regErr').textContent = 'Password tidak sama. Periksa lagi.';
    return;
  }
  const btn = $('btnReg');
  btn.disabled = true; btn.textContent = 'Membuat akun…';
  try {
    await api.authRegister({
      name: $('rName').value.trim(),
      wa: $('rWa').value,
      password: $('rPass').value,
    });
    location.replace(NEXT);
  } catch (err) {
    $('regErr').textContent = err.message;
    btn.disabled = false; btn.textContent = 'Buat Akun';
  }
});
