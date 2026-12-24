// DEBUG (sementara): buka dengan ?debug untuk melompat ke adegan tertentu.
// Menghapusnya: buang file ini dan bagian bertanda DEBUG di game.js.
const STATES = {
  work1: 'Mulai kerja', knock1: 'Ketukan 1', work2: 'Kerja lagi', knock2: 'Ketukan 2',
  door: 'Cek pintu', visit: 'Raka datang', eat: 'Makan pizza (siap)', dinner: 'Adegan makan',
  check: 'Ketukan saat makan (buka pintu)', leave: 'Keluar ke apartemen',
  neighbor: 'Masuk pintu tetangga (no clip)', backroom: 'Backroom'
};

export function initDebug() {
  const params = new URLSearchParams(location.search);
  if (!params.has('debug')) return null;
  const skip = Object.hasOwn(STATES, params.get('skip')) ? params.get('skip') : null;
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Lompat ke adegan');
  select.style.cssText = 'position:fixed;left:8px;top:8px;z-index:5;padding:6px;font:13px monospace;background:#111;color:#ffd35a;border:1px solid #ffd35a';
  select.add(new Option('DEBUG: dari awal', ''));
  for (const [value, text] of Object.entries(STATES)) select.add(new Option(`DEBUG: ${text}`, value));
  select.value = skip ?? '';
  // muat ulang agar dunia bersih, lalu tekan Mulai
  select.addEventListener('change', () => {
    select.value ? params.set('skip', select.value) : params.delete('skip');
    location.search = params;
  });
  document.body.append(select);
  return { skip };
}
