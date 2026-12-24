// Menu utama & jeda: judul retak digambar di canvas, panel cara main, pengaturan.
const $ = id => document.getElementById(id);

// pixel/sharp: tinggi render biasa / saat di komputer; feed: ukuran render CCTV
export const PRESETS = {
  low: { pixel: 240, sharp: 480, bloom: false, volume: false, sharpEffects: false, dust: false, feed: [384, 240], feedFps: 10, uiFps: 20, pcFps: 30 },
  medium: { pixel: 300, sharp: 600, bloom: false, volume: true, sharpEffects: false, dust: true, feed: [480, 300], feedFps: 15, uiFps: 30, pcFps: 30 },
  high: { pixel: 300, sharp: 720, bloom: true, volume: true, sharpEffects: true, dust: true, feed: [672, 420], feedFps: 20, uiFps: 30, pcFps: 0 }
};

function random(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

export function crackedTitle(canvas, text) {
  const w = canvas.width = 900, h = canvas.height = 220;
  const g = canvas.getContext('2d'), rnd = random(23);
  g.font = '900 150px Cinzel, "Times New Roman", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#e8e6e1';
  g.fillText(text, w / 2, h / 2, w - 40);
  g.globalCompositeOperation = 'destination-out';
  g.lineCap = 'round';
  const crack = (x, y, angle, steps, width) => {
    for (let i = 0; i < steps; i++) {
      const nx = x + Math.cos(angle) * (8 + rnd() * 12), ny = y + Math.sin(angle) * (8 + rnd() * 12);
      g.lineWidth = width * (1 - i / steps) + 0.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
      x = nx; y = ny;
      angle += (rnd() - 0.5) * 1.3;
      if (width > 2 && rnd() < 0.25) crack(x, y, angle + (rnd() < 0.5 ? 1 : -1), 4, width / 2);
    }
  };
  for (let i = 0; i < 11; i++)
    crack(90 + i * 72 + rnd() * 30, i % 2 ? 40 : h - 40, (i % 2 ? 1 : -1) * Math.PI / 2 + (rnd() - 0.5), 11, 4.5);
  crack(60, h * 0.55, 0.05, 30, 2.5);
  g.globalCompositeOperation = 'source-over';
}

function load(touch) {
  const settings = { fov: 65, sens: 1, quality: touch ? 'medium' : 'high' };
  try {
    const fov = Number(localStorage.getItem('fov')), sens = Number(localStorage.getItem('sens'));
    const quality = localStorage.getItem('quality');
    if (fov >= 50 && fov <= 90) settings.fov = fov;
    if (sens >= 0.2 && sens <= 3) settings.sens = sens;
    if (Object.hasOwn(PRESETS, quality)) settings.quality = quality;
  } catch {}   // penyimpanan diblokir: pakai bawaan
  return settings;
}

export function initMenu({ touch, onChange, onResume }) {
  // Sentuh tidak punya hover: tandai tombol yang ada di bawah jari (:active tidak andal di HP)
  let held = null;
  const hold = e => {
    if (e.pointerType !== 'touch') return;
    const next = e.type === 'pointerup' || e.type === 'pointercancel' ? null
      : document.elementFromPoint(e.clientX, e.clientY)?.closest('button') ?? null;
    if (next === held) return;
    held?.classList.remove('tekan');
    next?.classList.add('tekan');
    held = next;
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) addEventListener(type, hold, true);

  const title = $('title');
  crackedTitle(title, 'LEMBUR');
  document.fonts.load('900 150px Cinzel').then(() => crackedTitle(title, 'LEMBUR')).catch(() => {});

  const settings = load(touch);
  const label = () => {
    $('fovValue').textContent = `${settings.fov}\u00b0`;
    $('sensValue').textContent = `${settings.sens.toFixed(1)}x`;
  };
  for (const key of ['fov', 'sens', 'quality']) {
    const input = $(key);
    input.value = settings[key];
    input.addEventListener('input', () => {
      settings[key] = key === 'quality' ? input.value : Number(input.value);
      try { localStorage.setItem(key, input.value); } catch {}
      label();
      onChange({ ...settings });
    });
  }

  let from = 'title';   // tujuan tombol Kembali
  const show = view => {
    $('menuTitle').textContent = view === 'pause' ? 'Jeda' : 'Pengaturan';
    $('pauseNav').hidden = view !== 'pause';
    $('settings').hidden = view !== 'settings';
  };
  const open = view => {
    from = view === 'pause' ? 'pause' : 'title';
    show(view);
    $('menu').hidden = false;
  };
  const close = () => { $('menu').hidden = true; };

  $('options').addEventListener('click', e => { e.currentTarget.blur(); open('settings'); });
  $('pauseOptions').addEventListener('click', () => show('settings'));
  $('back').addEventListener('click', e => { e.currentTarget.blur(); from === 'pause' ? show('pause') : close(); });
  $('resume').addEventListener('click', e => { e.currentTarget.blur(); onResume(); });
  $('quit').addEventListener('click', () => location.reload());
  $('help').addEventListener('click', () => {
    const openHelp = $('how').hidden;
    $('how').hidden = !openHelp;
    $('help').setAttribute('aria-expanded', openHelp);
  });

  label();
  onChange({ ...settings });
  return { open, close };
}
