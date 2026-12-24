// Desktop ala Mac di layar komputer, digambar ke canvas 960x600.
const W = 960, H = 600, BAR = 30, TITLE = 32;
export const CAM_RECT = { x: 144, y: 64, w: 672, h: 420 };   // feed CCTV ditempel shader di sini
const APPS = [
  { id: 'doc', name: 'Laporan', icon: 'W', color: '#2f6fe0' },
  { id: 'cam', name: 'CCTV', icon: '●', color: '#2b2f3a' },
  { id: 'note', name: 'Catatan', icon: '✎', color: '#e0a82f' }
];
const inside = (x, y, a, b, w, h) => x >= a && x <= a + w && y >= b && y <= b + h;
const ICON = 52, GROW = 34, GAP = 14, REACH = 150;

export function createDesktop(g, { progress, onCamOpen, onCamClose, locked, alert }) {
  const size = {
    doc: { x: 110, y: 60, w: 640, h: 440 },
    cam: { x: CAM_RECT.x, y: CAM_RECT.y - TITLE, w: CAM_RECT.w, h: CAM_RECT.h + TITLE },
    note: { x: 470, y: 90, w: 420, h: 300 }
  };
  const tasks = [['Selesaikan Laporan_Q4', false], ['Cek CCTV kalau ada suara', false], ['Tidur sebelum jam 2', false]];
  let order = ['doc'], drag = null, mx = -1, my = -1, holding = false;
  const cursor = { x: W / 2, y: H / 2 };   // mouse virtual: tetap di tempat terakhir
  const front = () => order[order.length - 1];
  const sizes = APPS.map(() => ICON);
  let last = performance.now();

  // Posisi ikon dihitung dari ukuran saat ini, jadi ikon tetangga ikut bergeser
  function dockLayout() {
    let x = W / 2 - (sizes.reduce((a, b) => a + b) + GAP * (sizes.length - 1)) / 2;
    return sizes.map(s => { const r = { x, y: H - 12 - s, s }; x += s + GAP; return r; });
  }
  function animateDock() {
    const now = performance.now(), k = 1 - Math.exp(-(now - last) / 60);
    last = now;
    const near = my > H - 100 && my <= H;
    APPS.forEach((_, i) => {
      // jarak dari posisi diam ikon, supaya ukuran tidak bergetar
      const rest = W / 2 + (i - (APPS.length - 1) / 2) * (ICON + GAP);
      const d = Math.abs(mx - rest);
      const target = ICON + (near && d < REACH ? GROW * (1 + Math.cos(Math.PI * d / REACH)) / 2 : 0);
      sizes[i] += (target - sizes[i]) * k;
    });
  }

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
    move(x, y);   // ketukan HP memindahkan kursor ke jari
    const dock = dockLayout().findIndex(r => inside(x, y, r.x, r.y, r.s, r.s));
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
    mx = cursor.x = x; my = cursor.y = y;
    if (!drag) return;
    drag.w.x = Math.max(0, Math.min(W - drag.w.w, x - drag.dx));
    drag.w.y = Math.max(BAR, Math.min(H - 100, y - drag.dy));
  }
  const up = () => { drag = null; holding = false; };
  const leave = () => { mx = my = -1; };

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
    if (id === 'note') tasks.forEach(([label, checked], i) => {
      const done = checked || (i === 0 && progress() >= 100);
      const y = w.y + TITLE + 26 + i * 48;
      box(w.x + 20, y, 28, 28, 6, done ? '#2f7cf6' : '#ccc');
      if (done) text('✓', w.x + 24, y + 23, 24, '#fff', 'bold');
      text(label, w.x + 62, y + 22, 22, done ? '#888' : '#222');
    });
  }

  function drawDock() {
    animateDock();
    const icons = dockLayout(), first = icons[0], end = icons[icons.length - 1];
    box(first.x - 12, H - 76, end.x + end.s - first.x + 24, 72, 18, '#fff5');
    APPS.forEach((a, i) => {
      const { x, y, s } = icons[i], call = a.id === 'cam' && alert() && !order.includes('cam');
      const top = y - (call ? Math.abs(Math.sin(performance.now() / 220)) * 20 : 0);
      box(x, top, s, s, s / 4, a.color);
      g.textAlign = 'center';
      text(a.icon, x + s / 2, top + s * .7, s * .56, a.id === 'cam' ? '#f44' : '#fff', 'bold');
      if (call) { box(x + s - 14, top - 6, 20, 20, 10, '#ff3b30'); text('!', x + s - 4, top + 10, 17, '#fff', 'bold'); }
      if (inside(mx, my, x, y, s, s)) text(a.name, x + s / 2, y - 14, 18, '#fff', 'bold');
      g.textAlign = 'left';
      if (order.includes(a.id)) box(x + s / 2 - 3, H - 9, 6, 4, 2, '#fff');
    });
  }

  function draw() {
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#1d2b64'); bg.addColorStop(1, '#8a4f7d');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = '#eceef2'; g.fillRect(0, 0, W, BAR);
    text('●  ' + (APPS.find(a => a.id === front())?.name ?? 'Finder'), 14, 22, 18, '#111', 'bold');
    text('Rab 23:47', W - 108, 22, 18, '#111');
    order.forEach(drawWindow);
    drawDock();   // dock selalu di atas jendela
  }

  return { cursor, draw, down, move, up, leave, open, close, get front() { return front(); }, get holding() { return holding && front() === 'doc'; } };
}
