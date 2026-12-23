// Desktop ala Mac di layar komputer, digambar ke canvas 960x600.
const W = 960, H = 600, BAR = 30, TITLE = 32;
export const CAM_RECT = { x: 96, y: 60, w: 768, h: 480 };   // feed CCTV ditempel shader di sini
const APPS = [
  { id: 'doc', name: 'Laporan', icon: 'W', color: '#2f6fe0' },
  { id: 'cam', name: 'CCTV', icon: '●', color: '#2b2f3a' },
  { id: 'note', name: 'Catatan', icon: '✎', color: '#e0a82f' }
];
const inside = (x, y, a, b, w, h) => x >= a && x <= a + w && y >= b && y <= b + h;
const dockX = i => W / 2 - APPS.length * 36 + i * 72 + 8;

export function createDesktop(g, { progress, onCamOpen, onCamClose, locked }) {
  const size = {
    doc: { x: 110, y: 60, w: 640, h: 440 },
    cam: { x: CAM_RECT.x, y: CAM_RECT.y - TITLE, w: CAM_RECT.w, h: CAM_RECT.h + TITLE },
    note: { x: 470, y: 90, w: 420, h: 300 }
  };
  const tasks = [['Selesaikan Laporan_Q4', false], ['Cek CCTV kalau ada suara', false], ['Tidur sebelum jam 2', false]];
  let order = ['doc'], drag = null, mx = -1, my = -1, holding = false;
  const front = () => order[order.length - 1];

  function close(id) {
    if (!order.includes(id) || (id === 'cam' && locked())) return;
    order = order.filter(o => o !== id);
    if (id === 'cam') onCamClose();
  }
  function open(id) {
    if (front() === id || locked()) return;
    if (id !== 'cam') close('cam');   // feed selalu paling atas, jadi ditutup dulu
    order = [...order.filter(o => o !== id), id];
    if (id === 'cam') onCamOpen();
  }

  function down(x, y) {
    const dock = APPS.findIndex((_, i) => inside(x, y, dockX(i), H - 66, 56, 56));
    if (dock >= 0) return open(APPS[dock].id);
    for (let i = order.length - 1; i >= 0; i--) {
      const id = order[i], w = size[id];
      if (!inside(x, y, w.x, w.y, w.w, w.h)) continue;
      if (inside(x, y, w.x + 6, w.y + 6, 24, 22)) return close(id);
      open(id);
      if (y < w.y + TITLE) { if (id !== 'cam') drag = { w, dx: x - w.x, dy: y - w.y }; }
      else if (id === 'doc') holding = true;
      else if (id === 'note') {
        const n = Math.floor((y - w.y - TITLE - 16) / 48);
        if (tasks[n]) tasks[n][1] = !tasks[n][1];
      }
      return;
    }
  }
  function move(x, y) {
    mx = x; my = y;
    if (!drag) return;
    drag.w.x = Math.max(0, Math.min(W - drag.w.w, x - drag.dx));
    drag.w.y = Math.max(BAR, Math.min(H - 100, y - drag.dy));
  }
  const up = () => { drag = null; holding = false; };

  function box(x, y, w, h, r, fill) {
    g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill();
  }
  function text(s, x, y, px, color = '#222', weight = '') {
    g.fillStyle = color; g.font = `${weight} ${px}px system-ui,sans-serif`; g.fillText(s, x, y);
  }
  function drawWindow(id) {
    const w = size[id];
    box(w.x - 2, w.y - 2, w.w + 4, w.h + 6, 12, '#0006');
    box(w.x, w.y, w.w, w.h, 10, id === 'cam' ? '#111' : '#f4f4f6');
    box(w.x, w.y, w.w, TITLE, [10, 10, 0, 0], '#d9dae0');
    ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => box(w.x + 10 + i * 24, w.y + 8, 16, 16, 8, c));
    const title = { doc: 'Laporan_Q4.docx', cam: 'CAM 01 — Depan Pintu', note: 'Catatan' }[id];
    text(title, w.x + 96, w.y + 22, 18, '#333', 'bold');
    if (id === 'doc') {
      const p = progress();
      for (let i = 0; i < Math.floor(p / 100 * 12); i++)
        box(w.x + 40, w.y + 60 + i * 24, 300 + (i * 137) % 260, 10, 3, '#777');
      box(w.x + 40, w.y + w.h - 80, w.w - 80, 16, 8, '#ccc');
      if (p > 0) box(w.x + 40, w.y + w.h - 80, (w.w - 80) * p / 100, 16, 8, '#2f7cf6');
      text(`${Math.floor(p)}%  —  tahan klik / Spasi untuk mengetik`, w.x + 40, w.y + w.h - 26, 22);
    }
    if (id === 'note') tasks.forEach(([label, done], i) => {
      const y = w.y + TITLE + 26 + i * 48;
      box(w.x + 20, y, 28, 28, 6, done ? '#2f7cf6' : '#ccc');
      if (done) text('✓', w.x + 24, y + 23, 24, '#fff', 'bold');
      text(label, w.x + 62, y + 22, 22, done ? '#888' : '#222');
    });
  }

  function draw() {
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#1d2b64'); bg.addColorStop(1, '#8a4f7d');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = '#eceef2'; g.fillRect(0, 0, W, BAR);
    text('●  ' + (APPS.find(a => a.id === front())?.name ?? 'Finder'), 14, 22, 18, '#111', 'bold');
    text('Rab 23:47', W - 108, 22, 18, '#111');
    box(W / 2 - APPS.length * 36 - 4, H - 76, APPS.length * 72 + 8, 72, 18, '#fff4');
    APPS.forEach((a, i) => {
      const x = dockX(i), hover = inside(mx, my, x, H - 66, 56, 56), lift = hover ? 8 : 0;
      box(x, H - 66 - lift, 56, 56, 14, a.color);
      text(a.icon, x + 15, H - 27 - lift, 32, a.id === 'cam' ? '#f44' : '#fff', 'bold');
      if (order.includes(a.id)) box(x + 25, H - 9, 6, 4, 2, '#fff');
      if (hover) text(a.name, x + 2, H - 84, 18, '#fff', 'bold');
    });
    order.forEach(drawWindow);
  }

  return { draw, down, move, up, open, close, get front() { return front(); }, get holding() { return holding && front() === 'doc'; } };
}
