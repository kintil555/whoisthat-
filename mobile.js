// Kontrol HP: joystick nipplejs untuk jalan + layar penuh
const $ = id => document.getElementById(id);

// awalnya ditebak dari perangkat (HP/tablet tanpa hover), lalu mengikuti input yang benar-benar dipakai,
// jadi laptop layar sentuh tidak dipaksa memakai joystick
export let touch = matchMedia('(hover: none) and (pointer: coarse)').matches;
let onChange = () => {};
export const onModeChange = fn => { onChange = fn; };
function setTouch(value) {
  if (value === touch) return;
  touch = value;
  document.body.classList.toggle('touch', touch);
  onChange();
}
// capture: mode sudah benar sebelum handler game memproses input yang sama
for (const type of ['pointerdown', 'pointermove']) addEventListener(type, e => setTouch(e.pointerType === 'touch'), true);
addEventListener('keydown', () => setTouch(false), true);
export const stick = { x: 0, y: 0 };   // -1..1, y positif = maju

const root = document.documentElement;
const enter = root.requestFullscreen || root.webkitRequestFullscreen;
const exit = document.exitFullscreen || document.webkitExitFullscreen;
const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

// harus dipanggil dari ketukan pemain; iPhone Safari tidak mendukung dan dilewati
export async function goFullscreen() {
  if (!enter || isFull()) return;
  try {
    await enter.call(root, { navigationUI: 'hide' });
    await screen.orientation?.lock?.('landscape');
  } catch {}   // ditolak browser: game tetap jalan
}

let manager = null, visible = false;
const release = () => { stick.x = stick.y = 0; };
function destroy() {
  manager?.destroy();
  manager = null;
  release();
}
function create() {
  if (manager || !window.nipplejs) return;
  manager = window.nipplejs.create({
    zone: $('joystick'), mode: 'static', position: { left: '50%', top: '50%' },
    size: 110, color: 'white', restOpacity: 0.55
  });
  manager.on('move', (_, data) => {
    const power = Math.min(1, data.force);
    stick.x = data.vector.x * power;
    stick.y = data.vector.y * power;
  });
  manager.on('end', release);
}

export function showStick(on) {
  on = on && touch;
  if (on === visible) return;
  visible = on;
  $('joystick').hidden = !on;
  if (on) create();
  else destroy();
}

document.body.classList.toggle('touch', touch);
$('full').hidden = !enter;
$('full').addEventListener('click', e => {
  e.currentTarget.blur();
  if (isFull()) exit.call(document);
  else goFullscreen();
});
// ukuran layar berubah (putar HP / layar penuh): joystick dibuat ulang di posisi baru
addEventListener('resize', () => {
  if (!visible) return;
  destroy();
  create();
});
