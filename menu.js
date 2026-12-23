// Menu utama: judul retak digambar di canvas, panel cara main, pilihan grafik.
const $ = id => document.getElementById(id);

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

export function initMenu(onQuality) {
  const title = $('title');
  crackedTitle(title, 'LEMBUR');
  document.fonts.load('900 150px Cinzel').then(() => crackedTitle(title, 'LEMBUR')).catch(() => {});
  let high = true;
  try { high = localStorage.getItem('quality') !== 'low'; } catch {}
  const apply = () => {
    $('quality').textContent = `Grafik: ${high ? 'Tinggi' : 'Rendah'}`;
    onQuality(high);
  };
  $('quality').addEventListener('click', () => {
    high = !high;
    try { localStorage.setItem('quality', high ? 'high' : 'low'); } catch {}
    apply();
  });
  $('help').addEventListener('click', () => {
    const open = $('how').hidden;
    $('how').hidden = !open;
    $('help').setAttribute('aria-expanded', open);
  });
  apply();
}
