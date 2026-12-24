import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

import { loadLightmap, probe } from './lightmap.js';
import { createFX, createAtmosphere, OVERSCAN } from './fx.js';
import { initMenu, PRESETS } from './menu.js';
import { createDesktop } from './desktop.js';
import { createFriend } from './friend.js';
import { createVisit } from './visit.js';
import { createDinner } from './dinner.js';
import { touch, stick, showStick, goFullscreen, onModeChange } from './mobile.js';
import { createAftermath } from './aftermath.js';
import { createLeave } from './leave.js';
import { createBackroom } from './backroom.js';
import { loadSounds, playSound } from './sounds.js';
import { initDebug } from './debug.js';   // DEBUG
import { retroTextures } from './retro.js';

const $ = id => document.getElementById(id);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

const renderer = new THREE.WebGLRenderer({ antialias: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020204);
scene.add(new THREE.HemisphereLight(0x5a6c99, 0x140e0a, 0.22));
function light(color, power, pos, range) {
  const l = new THREE.PointLight(color, power, range, 1);
  l.position.copy(pos);
  scene.add(l);
  return l;
}
const deskLight = light(0xffb060, 14, V(6, 7, -38.8), 40);      // lampu meja
light(0x9fb8ff, 6, V(12, 5, -30), 14);        // pendar monitor
light(0x8899bb, 14, V(24, 17, -15), 45);      // ruang luar (terlihat CCTV)

// Kamera pemain (duduk di kursi)
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 300);
scene.add(camera);   // supaya benda di tangan (anak kamera) ikut dirender
const SEAT = V(12.3, 7.03, -34.8);
const SCREEN_VIEW = V(12.25, 5, -31.6);
let yaw = Math.PI, pitch = -0.28, zoom = 0;
let pc = false, hover = false, screen = null;

// Jalan & duduk. Kotak tabrakan: [minX, maxX, minZ, maxZ]
const ROOM = [2, 36, -55, -28];
const BLOCKS = [
  [5, 17, -32, -27],   // meja kerja
  [11, 15, -37, -33],  // kursi
  [5, 23, -54, -42],   // kasur
  [5, 7, -41, -37],    // meja lampu
  [23, 35, -56, -53]   // lemari
];
const RADIUS = 0.8, STAND_Y = 9, SPEED = 9;
const pos = V(17.5, STAND_Y, -35), eye = SEAT.clone(), keys = new Set();
let seated = true;
let move = null;   // transisi duduk/berdiri yang sedang berjalan
const ease = k => (k = Math.min(1, Math.max(0, k))) * k * (3 - 2 * k);
function startMove(to, toYaw, toPitch) {
  const turn = Math.atan2(Math.sin(toYaw - yaw), Math.cos(toYaw - yaw));   // putar lewat arah terdekat
  move = { from: eye.clone(), to: to.clone(), yaw, pitch, turn, tilt: toPitch - pitch, t: 0, time: 0.8 + 0.3 * Math.abs(turn) / Math.PI };
}
function stepMove(dt) {
  const k = Math.min(1, (move.t += dt) / move.time), flat = ease(k);
  // berdiri: naik dulu baru geser; duduk: geser dulu baru turun
  const rise = ease(move.to.y > move.from.y ? k * 1.4 : k * 1.4 - 0.4);
  eye.lerpVectors(move.from, move.to, flat);
  eye.y = move.from.y + (move.to.y - move.from.y) * rise;
  yaw = move.yaw + move.turn * flat;
  pitch = move.pitch + move.tilt * flat;
  if (k === 1) move = null;
}
const nearChair = () => Math.hypot(pos.x - 13, pos.z + 35) < 5;
const free = (x, z) => state === 'backroom' ? backroom.free(x, z) : state === 'leave' ? leave.free(x, z) : inRoom(x, z);
const inRoom = (x, z) => x >= ROOM[0] && x <= ROOM[1] && z >= ROOM[2] && z <= ROOM[3] &&
  !BLOCKS.some(([a, b, c, d]) => x > a - RADIUS && x < b + RADIUS && z > c - RADIUS && z < d + RADIUS);

function toggleSit() {
  if (move || state === 'visit' || state === 'dinner') return;
  if (state === 'leave') { leave.interact(); buttons(); return; }
  if (state === 'backroom') { backroom.interact(); buttons(); return; }
  if (state === 'check') { if (!pc) aftermath.interact(yaw, pitch); buttons(); return; }
  if (state === 'eat' && !pc && nearPizza()) return startDinner();
  if (state === 'door' && !pc && nearDoor()) return openDoor();
  if (state === 'intro' || state === 'end' || pc) return;
  if (seated) {
    seated = false;
    working = false;
    pos.set(17.5, STAND_Y, -35);
    startMove(pos, yaw, pitch);
  } else if (nearChair()) {
    seated = true;
    startMove(SEAT, Math.PI, -0.28);
  }
  buttons();
}

function walk(dt) {
  const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
  const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  let forward = f + stick.y, right = r + stick.x;
  const length = Math.hypot(forward, right);
  if (!length) return;
  if (length > 1) { forward /= length; right /= length; }   // joystick tetap analog
  const step = SPEED * dt;
  const x = pos.x + (-Math.sin(yaw) * forward + Math.cos(yaw) * right) * step;
  const z = pos.z + (-Math.cos(yaw) * forward - Math.sin(yaw) * right) * step;
  if (free(x, pos.z)) pos.x = x;   // per sumbu agar bisa meluncur di dinding
  if (free(pos.x, z)) pos.z = z;
}

// View bob & tilt: hanya memengaruhi kamera, bukan posisi pemain / tabrakan
const BOB_Y = 0.22, BOB_X = 0.12, STRIDE = 4.5;   // STRIDE: jarak per langkah
const TILT_STRAFE = 0.03, TILT_TURN = 0.008, TILT_MAX = 0.045;   // radian
const lastEye = eye.clone();
let bobPhase = 0, bobAmount = 0, roll = 0, lastYaw = 0;
function sway(dt) {
  const dx = eye.x - lastEye.x, dz = eye.z - lastEye.z;
  const turn = Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw));
  lastEye.copy(eye);
  lastYaw = yaw;
  // Hanya saat berjalan sendiri atau digerakkan cutscene; tidak saat duduk / transisi / di komputer
  const free = !move && !pc && (!seated || state === 'visit' || state === 'dinner' || state === 'leave' || state === 'backroom');
  const distance = free && dt > 0 ? Math.hypot(dx, dz) : 0;
  const speed = dt > 0 ? Math.min(1, distance / (SPEED * dt)) : 0;
  const lastStep = Math.floor(bobPhase / Math.PI);
  bobPhase = (bobPhase + distance * Math.PI / STRIDE) % (Math.PI * 2);
  // bunyi langkah Jason: sekali tiap setengah siklus bob
  if (speed > 0.2 && Math.floor(bobPhase / Math.PI) !== lastStep) playSound(ac, 'walk');
  bobAmount += (speed - bobAmount) * Math.min(1, dt * 8);
  let target = 0;
  if (free && dt > 0) {
    const side = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / (SPEED * dt);   // + = geser ke kanan
    target = THREE.MathUtils.clamp(-side * TILT_STRAFE + turn / dt * TILT_TURN, -TILT_MAX, TILT_MAX);
  }
  roll += (target - roll) * Math.min(1, dt * 7);
}

// Kamera CCTV di posisi model Hikvision, mengarah ke pintu kamar
const cctv = new THREE.PerspectiveCamera(70, 16 / 10, 1.5, 200);
cctv.position.set(35, 19.5, -10.8);
cctv.lookAt(24, 3, -25);
cctv.updateMatrixWorld();
const feed = new THREE.WebGLRenderTarget(480, 300);
let feedTimer = 0, uiTimer = 0, frameTimer = 0;   // jeda update CCTV, desktop, dan frame saat di komputer
let paused = false, redraw = false;

// Layar iMac: aplikasi kerja (canvas) atau feed CCTV
const ui = document.createElement('canvas');
ui.width = 960; ui.height = 600;
const g = ui.getContext('2d');
const uiTex = new THREE.CanvasTexture(ui);
uiTex.magFilter = THREE.NearestFilter;
uiTex.colorSpace = THREE.SRGBColorSpace;
const cursorTex = new THREE.TextureLoader().load('mouse.png');
cursorTex.magFilter = THREE.NearestFilter;
cursorTex.colorSpace = THREE.SRGBColorSpace;
const screenMat = new THREE.ShaderMaterial({
  uniforms: { map: { value: uiTex }, feed: { value: feed.texture }, t: { value: 0 }, noise: { value: 0 }, cam: { value: 0 },
    cursor: { value: cursorTex }, mouse: { value: new THREE.Vector2(ui.width / 2, ui.height / 2) } },
  vertexShader: `varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D map,feed,cursor;uniform vec2 mouse;uniform float t,noise,cam;varying vec2 v;
  float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
  void main(){
    vec2 p=v; p.x+=noise*(h(vec2(floor(v.y*40.),t))-.5)*.15;
    vec3 c=texture2D(map,p).rgb;
    vec2 q=(v-vec2(.15,.19333))/.7;   // sama dengan CAM_RECT
    if(cam>.5 && q==clamp(q,0.,1.)){
      c=texture2D(feed,q+vec2(p.x-v.x,0.)).rgb;
      float l=dot(c,vec3(.3,.6,.1))*1.8;
      c=vec3(l*.8,l,l*.85)*(.9+.1*sin(v.y*600.))+(h(v+fract(t))-.5)*.05;
      c=mix(c,vec3(h(v*3.+fract(t))),noise);
      if(length((q-vec2(.04,.94))*vec2(1.6,1.))<.018&&mod(t,1.)<.6) c=vec3(1.,0.,0.);
    }
    // mouse virtual di atas desktop dan feed; (9,7) = ujung panah di mouse.png
    vec2 m=(vec2(v.x,1.-v.y)*vec2(960.,600.)-mouse+vec2(9.,7.))/32.;
    if(m==clamp(m,0.,1.)){ vec4 a=texture2D(cursor,vec2(m.x,1.-m.y)); c=mix(c,a.rgb,a.a); }
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb*=.8;   // layar ikut tone mapping di akhir: jaga teks tetap terbaca
  }`,
  toneMapped: false,
  polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4   // vertex goyang: cegah z-fighting
});

// Teman apartemen + pintu kamar
const { friend, pizza } = await createFriend();
scene.add(friend, pizza);
const door = new THREE.Group();   // engsel
door.position.set(22.1, 0, -26.75);
scene.add(door);
const nearDoor = () => !seated && pos.x > 19 && pos.z > -34;
function openDoor() {
  if (state !== 'door' || !nearDoor()) return;
  keys.clear();
  setState('visit');
  visit.start();
}
const nearPizza = () => !seated && Math.hypot(pos.x - 17, pos.z + 45.5) < 9;
function startDinner() {
  keys.clear();
  setState('dinner');
  dinner.start(yaw, pitch);
}
// Rekaman dimuat sejak awal; tombol Mulai menunggu sampai selesai
const soundsReady = loadSounds();
// Audio sintetis
let ac;
function tone(freq, dur, vol, when = 0, type = 'sine') {
  const o = ac.createOscillator(), a = ac.createGain(), s = ac.currentTime + when;
  o.type = type;
  o.frequency.setValueAtTime(freq, s);
  o.frequency.exponentialRampToValueAtTime(freq * 0.5, s + dur);
  a.gain.setValueAtTime(vol, s);
  a.gain.exponentialRampToValueAtTime(0.001, s + dur);
  o.connect(a).connect(ac.destination);
  o.start(s);
  o.stop(s + dur);
}
const knock = (n, vol) => { for (let i = 0; i < n; i++) { tone(130, 0.18, vol, i * 0.42); tone(70, 0.25, vol, i * 0.42, 'triangle'); } };

// Adegan teman muncul (visit.js)
const visit = createVisit({
  friend, pizza, door, pos, tone,
  audio: () => ac,
  say: (...text) => say(...text),
  talking: () => talking(),
  done() {
    setState('work3');
  }
});
// Adegan makan pizza bareng (dinner.js)
const dinner = createDinner({
  friend, camera, pos, audio: () => ac, knock: (n, vol) => knock(n, vol),
  say: (...text) => say(...text),
  talking: () => talking(),
  done() { startAftermath(); }
});

// Setelah makan (aftermath.js)
const aftermath = createAftermath({
  scene, friend, door, pos, tone, nearDoor,
  audio: () => ac,
  say: (...text) => say(...text),
  talking: () => talking(),
  done() { startLeave(); }
});

// Keluar kamar ke apartemen (leave.js)
const leave = await createLeave({
  friend, door, pos,
  roomFree: (x, z) => inRoom(x, z),
  audio: () => ac,
  say: (...text) => say(...text),
  talking: () => talking(),
  knock: (n, vol) => knock(n, vol),
  fadeEl: $('fade'),
  enterOutside(outside) {
    outside.add(friend, camera);   // kamera harus anak scene yang dirender, kalau tidak matrixWorld-nya beku
    fx.setScene(outside);
  },
  ready: () => backroomReady,
  done() {
    setState('backroom');
    backroom.start();
  }
});

// Dimensi backroom (backroom.js): dimuat di latar belakang saat keluar kamar
const backroom = createBackroom({
  renderer, camera, friend, pos, tone,
  audio: () => ac,
  say: (...text) => say(...text),
  talking: () => talking(),
  fadeEl: $('fade'),
  noteEl: $('note'),
  onScene: next => fx.setScene(next),
  done() { setState('end'); }
});
let backroomReady = false;
function startLeave(skipToNeighbor) {
  setState('leave');
  backroom.load().then(() => { backroomReady = true; }).catch(error => {
    console.error('Backroom gagal dimuat:', error);
    say('Gagal memuat area berikutnya. Muat ulang halaman.');
  });
  leave.start(skipToNeighbor);
}
function startAftermath() {
  keys.clear();
  setState('check');
  aftermath.start();
  pos.set(20, STAND_Y, -35);   // berdiri dari kasur, di lantai yang bisa dilalui
  startMove(pos, yaw, 0);
}

// Cerita
let state = 'intro', progress = 0, working = false, watching = false, watched = 0, keyT = 0;
// Dialog gaya novel: satu halaman per argumen, Spasi / ketuk kotak untuk lanjut
let pages = [], line = '', shown = 0, spaceUsed = false;
const talking = () => !$('sub').hidden;
function showPage() {
  const page = pages.shift() ?? '';
  const cut = page.indexOf('|');   // "Nama|ucapan"; tanpa nama = narasi
  line = page.slice(cut + 1);
  $('sub').dataset.who = cut < 0 ? '' : page.slice(0, cut);
  shown = 0;
  $('sub').textContent = '';
  $('sub').classList.remove('done');
  $('sub').hidden = !line;
}
const say = (...text) => { pages = text; showPage(); };
function advance() {
  if (shown < line.length) shown = line.length;
  else showPage();
  typeDialog(0);
  buttons();
}
function typeDialog(dt) {
  if (!talking()) return;
  shown = Math.min(line.length, shown + dt * 45);
  $('sub').textContent = line.slice(0, Math.floor(shown));
  $('sub').classList.toggle('done', shown >= line.length);
}

// Prolog: layar hitam sebelum game, satu halaman per baris
const PROLOG = [
  'Jakarta, 2020.',
  'Pandemi tahun ini bikin aku susah beraktivitas.',
  'Kukira pandemi ini nggak bakal menyebar secepat itu. Eh, ternyata sampai lockdown begini.',
  'Aku tinggal sendirian di apartemen. Untungnya, ada teman kerja di lantai atas.',
  'Hari ini, 20 November, aku disuruh kerja lembur buat bikin laporan.',
  'Akhir-akhir ini, tetangga apartemenku bertingkah aneh, nggak seperti biasanya.',
  'Pernah waktu bikin kopi, aku dengar suara kayak ritual dari kamar sebelah.',
  'Kucing yang biasanya ada di depan pintu juga nggak pernah ke sini lagi.',
  'Ah, mungkin itu cuma perasaanku saja karena kurang tidur.'
];

// auto save: tiap masuk adegan checkpoint disimpan; tamat = hapus
const SAVE = 'checkpoint';
const CHECKPOINTS = ['work1', 'knock1', 'work2', 'knock2', 'door', 'visit', 'eat', 'dinner', 'check', 'leave', 'backroom'];
const debugging = new URLSearchParams(location.search).has('debug');
function autosave(s) {
  if (debugging) return;
  try {
    if (s === 'end') localStorage.removeItem(SAVE);
    else if (CHECKPOINTS.includes(s)) localStorage.setItem(SAVE, s);
  } catch {}   // penyimpanan diblokir: main tanpa auto save
}
function loadSave() {
  try {
    const s = localStorage.getItem(SAVE);
    return CHECKPOINTS.includes(s) ? s : null;
  } catch { return null; }
}

function setState(s) {
  autosave(s);
  state = s;
  if (s === 'work1') say('Jason|Laporan_Q4 belum kelar juga.', 'Jason|Harus selesai sebelum pagi.');
  if (s === 'knock1') { knock(3, 0.7); say('Tok. Tok. Tok.', 'Jason|…Dari luar kamar?', 'Jason|Padahal aku sendirian di apartemen.'); }
  if (s === 'work2') say('Jason|Tidak ada siapa-siapa. Mungkin cuma suara bangunan.', 'Jason|Laporannya masih nunggu.');
  if (s === 'knock2') { knock(5, 1); say('Jason|Ketukan lagi.', 'Jason|Lebih keras.'); }
  if (s === 'door') say('Jason|CCTV juga kosong.', 'Jason|Aku harus lihat pintunya langsung.');
  if (s === 'work3') say('Raka rebahan di kasur sambil main hp.', 'Raka|Santai, kelarin dulu kerjaanmu. Pizzanya aku jagain.', 'Jason|Oke. Tinggal dikit lagi.');
  if (s === 'eat') {
    leavePC();
    say('Jason|Selesai! Laporan_Q4 akhirnya kelar.', 'Raka|Nah, gitu dong. Sini, makan pizzanya keburu dingin.');
  }
  if (s === 'end') {
    say();
    pc = false;
    canvas.style.cursor = '';
    document.exitPointerLock?.();
    $('lockhint').hidden = true;
    setTimeout(() => {
      $('ov').className = 'center';
      $('ov').innerHTML = '<h1>BERSAMBUNG…</h1><button onclick="location.reload()">Ulangi</button>';
      $('ov').hidden = false;
    }, 600);
  }
  buttons();
}
function buttons() {
  const over = state === 'intro' || state === 'end';
  const walking = !(seated || over || state === 'visit' || state === 'dinner');
  $('walk').hidden = touch || !walking;
  showStick(walking);
  $('sit').hidden = over || state === 'visit' || state === 'dinner' || pc ||
    !(seated || (state === 'check' ? aftermath.prompt() : state === 'leave' ? leave.prompt() : state === 'backroom' ? backroom.prompt() : nearChair()) || (state === 'door' && nearDoor()) || (state === 'eat' && nearPizza()));
  $('sit').textContent = state === 'check' ? aftermath.prompt() : state === 'leave' ? leave.prompt() : state === 'backroom' ? backroom.prompt() : state === 'eat' && nearPizza() ? 'Makan pizza (E)' : seated ? 'Berdiri (E)' : state === 'door' && nearDoor() ? 'Buka pintu (E)' : 'Duduk (E)';
  $('work').hidden = !canWork();
  $('cam').hidden = !pc || watching || over;
  $('leave').hidden = !pc || over;
  $('cross').hidden = pc || over;
  $('torch').hidden = state !== 'backroom' || !backroom.hasTorch;
  if (state === 'end') $('pause').hidden = true;
  document.body.classList.toggle('pc', pc);
}
const canWork = () => pc && desktop.front === 'doc' && (state === 'work1' || state === 'work2' || state === 'work3');

// Komputer: kamera pindah ke depan monitor, kursor bebas untuk klik desktop
const desktop = createDesktop(g, {
  progress: () => progress,
  locked: () => state === 'end',
  alert: () => state === 'knock1' || state === 'knock2',
  onCamOpen() { feedTimer = 0; watching = true; watched = 0; say('CAM 01 — depan pintu kamar.'); tone(900, 0.08, 0.1); buttons(); },
  onCamClose() { watching = false; if (state === 'knock1' && watched >= 4) setState('work2');
    else if (state === 'knock2' && watched >= 4) setState('door');
    buttons(); }   // tujuan: benar-benar memeriksa
});
function enterPC() {
  if (pc || move || !seated || state === 'intro' || state === 'end') return;
  pc = true; hover = false; working = false; uiTimer = 0;
  keys.clear();
  document.exitPointerLock?.();
  fx.setSharp(true);
  lockHint();
  buttons();
}
function leavePC() {
  if (!pc) return;
  padEnd(false);
  desktop.close('cam');
  desktop.up();
  pc = false; working = false;
  canvas.style.cursor = '';
  fx.setSharp(false);
  lockCursor();
  lockHint();
  buttons();
}
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
// x, y: piksel layar; tanpa argumen = crosshair di tengah
function aim(x, y) {
  if (!screen) return null;
  if (x === undefined) ndc.set(0, 0);
  else ndc.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2).divideScalar(OVERSCAN);
  camera.updateMatrixWorld();
  ray.setFromCamera(ndc, camera);
  return ray.intersectObject(screen)[0] ?? null;
}
const toDesktop = hit => [hit.uv.x * ui.width, (1 - hit.uv.y) * ui.height];
// Outline digambar di atas canvas (SVG), jadi tidak kena bloom
const corner = V();
function drawOutline() {
  $('outline').style.display = hover ? 'block' : 'none';
  if (!hover) return;
  const { width, height } = screen.geometry.parameters;
  $('outline').firstElementChild.setAttribute('points', [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
    corner.set(x * width / 2, y * height / 2, 0).applyMatrix4(screen.matrixWorld).project(camera);
    return `${(corner.x * OVERSCAN + 1) / 2 * innerWidth},${(1 - corner.y * OVERSCAN) / 2 * innerHeight}`;
  }).join(' '));
}
function fitScreen() {
  if (!screen) return;
  const { width, height } = screen.geometry.parameters;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / OVERSCAN;
  const dist = Math.max(height, width / camera.aspect) * 1.3 / (2 * tan);
  SCREEN_VIEW.set(screen.position.x, screen.position.y, screen.position.z - dist);
}

function update(dt, t) {
  typeDialog(dt);
  // Kerja terkunci sampai sumber ketukan diperiksa
  if ((working || desktop.holding) && pc && desktop.front === 'doc' && (state === 'knock1' || state === 'knock2')) {
    working = false; desktop.up();
    say('Jason|Nggak bisa fokus…', 'Jason|Suara tadi masih kepikiran.');
  }
  if ((working || desktop.holding) && canWork()) {
    progress = Math.min(100, progress + dt * 6);
    if ((keyT -= dt) < 0) { tone(1500 + Math.random() * 700, 0.025, 0.03, 0, 'square'); keyT = 0.09 + Math.random() * 0.12; }
    if (state === 'work1' && progress >= 40) { working = false; desktop.up(); setState('knock1'); }
    else if (state === 'work2' && progress >= 75) { working = false; desktop.up(); setState('knock2'); }
    else if (state === 'work3' && progress >= 100) { working = false; desktop.up(); setState('eat'); }
  }
  if (watching) {
    watched += dt;
    if (state === 'knock1' && watched > 4 && watched - dt <= 4) say('Jason|Kosong. Tidak ada apa-apa.');
    if (state === 'knock2' && watched > 4 && watched - dt <= 4) say('Jason|Kosong lagi…');
  }
  const glitch = 0;
  screenMat.uniforms.noise.value = glitch;
  screenMat.uniforms.cam.value = watching ? 1 : 0;
  screenMat.uniforms.t.value = t;
  screenMat.uniforms.mouse.value.copy(desktop.cursor);

  zoom += ((pc ? 1 : 0) - zoom) * Math.min(1, dt * 4);
  if (state === 'visit') ({ yaw, pitch } = visit.update(dt));
  else if (state === 'dinner') ({ yaw, pitch } = dinner.update(dt));
  else if (state === 'backroom') {
    const view = backroom.update(dt, yaw, pitch);
    if (view) ({ yaw, pitch } = view);
    else if (!backroom.reading) walk(dt);
    buttons();
  }
  else if (state === 'leave') {
    const view = leave.update(dt, yaw, pitch);
    if (view) {   // pindah lokasi: kamera langsung menghadap arah baru, sesudahnya bebas
      ({ yaw, pitch } = view);
      move = null; eye.copy(pos); lastEye.copy(eye); lastYaw = yaw;
    } else if (!move) walk(dt);
    buttons();
  }
  else if (!seated && !move) {
    const forced = state === 'check' ? aftermath.update(dt, yaw, pitch) : null;
    if (forced) ({ yaw, pitch } = forced);
    else walk(dt);
    buttons();
  }
  if (move) stepMove(dt);
  else eye.lerp(seated ? SEAT : pos, Math.min(1, dt * 10));
  sway(dt);
  camera.position.lerpVectors(eye, SCREEN_VIEW, zoom);
  const calm = 1 - zoom, side = Math.sin(bobPhase) * BOB_X * bobAmount * calm;
  camera.position.x += Math.cos(yaw) * side;
  camera.position.z -= Math.sin(yaw) * side;
  camera.position.y += (Math.abs(Math.sin(bobPhase)) - 0.5) * BOB_Y * bobAmount * calm;
  const y = yaw + Math.atan2(Math.sin(Math.PI - yaw), Math.cos(Math.PI - yaw)) * zoom;
  const p = THREE.MathUtils.lerp(pitch, 0, zoom);
  const { shake, lens, roll: spin = 0 } = state === 'backroom' ? backroom.fx : state === 'leave' ? leave.fx : visit.fx;
  camera.rotation.set(p + (Math.random() - 0.5) * shake, y + (Math.random() - 0.5) * shake, roll * calm + spin + (Math.random() - 0.5) * shake, 'YXZ');
  if (camera.zoom !== lens) { camera.zoom = lens; camera.updateProjectionMatrix(); }
  hover = !pc && !move && seated && state !== 'intro' && state !== 'end' && !!aim();
  drawOutline();
  $('work').hidden = !canWork();
}

// Input: mouse memakai pointer lock, layar sentuh digeser
const canvas = renderer.domElement;
const locked = () => document.pointerLockElement === canvas;
function lockCursor() {
  if (!touch && !locked()) canvas.requestPointerLock()?.catch(() => {});   // gagal: pemain bisa klik lagi
}
function lockHint() {
  $('lockhint').hidden = touch || locked() || pc || state === 'intro' || state === 'end';
}
// ganti mouse <-> sentuh: tombol, joystick, dan petunjuk kursor ikut menyesuaikan
onModeChange(() => { buttons(); lockHint(); });
function look(dx, dy) {
  if (pc || move || (state === 'check' && aftermath.locked()) || (state === 'backroom' && backroom.locked())) return;
  const speed = 0.0025 * settings.sens;
  yaw -= dx * speed;
  pitch = THREE.MathUtils.clamp(pitch - dy * speed, -0.8, 0.8);
}
document.addEventListener('pointerlockchange', () => {
  if (!locked()) {
    keys.clear(); working = false;
    if (!pc && !touch) pause();   // Esc melepas kursor: buka menu jeda
  }
  lockHint();
});
let drag = null, tap = null, dragId = null;
// HP di komputer: seluruh layar jadi touchpad. Geser = gerakkan kursor, ketuk = klik,
// tahan diam lalu geser = tekan dan seret
let pad = null;
const PAD_SPEED = 1.4, SLOP = 10, HOLD_MS = 350;
function padStart(e) {
  if (pad || zoom <= 0.9) return;
  pad = { id: e.pointerId, x: e.clientX, y: e.clientY, last: [e.clientX, e.clientY], far: 0, held: false };
  pad.timer = setTimeout(() => {
    if (pad.far >= SLOP) return;
    pad.held = true;
    desktop.down(desktop.cursor.x, desktop.cursor.y); buttons();
  }, HOLD_MS);
}
function padMove(e) {
  if (!pad || e.pointerId !== pad.id) return;
  pad.far = Math.max(pad.far, Math.hypot(e.clientX - pad.x, e.clientY - pad.y));
  const k = PAD_SPEED * ui.width / innerWidth, clamp = THREE.MathUtils.clamp;
  desktop.move(clamp(desktop.cursor.x + (e.clientX - pad.last[0]) * k, 0, ui.width - 1),
    clamp(desktop.cursor.y + (e.clientY - pad.last[1]) * k, 0, ui.height - 1));
  pad.last = [e.clientX, e.clientY];
}
function padEnd(click) {
  if (!pad) return;
  clearTimeout(pad.timer);
  if (click && !pad.held && pad.far < SLOP) { desktop.down(desktop.cursor.x, desktop.cursor.y); buttons(); }
  pad = null;
  desktop.up();
}
canvas.addEventListener('pointerdown', e => {
  if (pc) {
    if (e.pointerType !== 'mouse') return padStart(e);
    const hit = e.button === 0 && zoom > 0.9 && aim(e.clientX, e.clientY);
    if (hit) { desktop.down(...toDesktop(hit)); buttons(); }
    return;
  }
  if (e.pointerType !== 'mouse') {
    if (!drag) { dragId = e.pointerId; drag = [e.clientX, e.clientY]; tap = [...drag]; }
    return;
  }
  if (locked()) { if (e.button === 0 && hover) enterPC(); }
  else if (state !== 'intro') lockCursor();
});
addEventListener('pointerup', e => {
  if (pad && e.pointerId === pad.id) return padEnd(pc);
  if (e.pointerType !== 'mouse' && (e.target === $('joystick') || $('joystick').contains(e.target))) return;
  if (drag && e.pointerType !== 'mouse' && e.pointerId !== dragId) { keys.delete('KeyW'); working = false; desktop.up(); return; }
  if (tap && Math.hypot(e.clientX - tap[0], e.clientY - tap[1]) < 10 && seated && aim(e.clientX, e.clientY)) enterPC();
  keys.delete('KeyW'); drag = tap = null; working = false; desktop.up();
});
addEventListener('pointercancel', e => {
  if (pad && e.pointerId === pad.id) return padEnd(false);
  if (drag && e.pointerId !== dragId) return;
  keys.delete('KeyW'); drag = tap = null; working = false; desktop.up(); });
addEventListener('pointermove', e => {
  if (paused) return;
  if (pc) {
    if (e.pointerType !== 'mouse') return padMove(e);
    const hit = aim(e.clientX, e.clientY);
    canvas.style.cursor = hit ? 'none' : '';   // di atas layar, diganti mouse virtual
    if (hit) desktop.move(...toDesktop(hit));
    else desktop.leave();
    return;
  }
  if (locked()) { look(e.movementX, e.movementY); return; }
  if (!drag || e.pointerId !== dragId) return;
  look(e.clientX - drag[0], e.clientY - drag[1]);   // sentuh: geser kiri = lihat kiri, seperti mouse
  drag = [e.clientX, e.clientY];
});
$('sub').addEventListener('pointerdown', advance);
$('torch').addEventListener('click', e => { e.currentTarget.blur(); backroom.toggleTorch(); });
$('note').addEventListener('click', () => { backroom.closeNote(); buttons(); });
$('work').addEventListener('pointerdown', () => { working = true; });
$('walk').addEventListener('pointerdown', () => { keys.add('KeyW'); });
$('sit').addEventListener('click', e => { e.currentTarget.blur(); toggleSit(); });
$('cam').addEventListener('click', e => { e.currentTarget.blur(); desktop.open('cam'); });
$('leave').addEventListener('click', e => { e.currentTarget.blur(); leavePC(); });
addEventListener('keydown', e => {
  if (!$('prolog').hidden && !$('prolog').classList.contains('out')) {
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); if (!e.repeat) nextProlog(); }
    return;
  }
  if (paused) { if (e.code === 'KeyP' && !e.repeat) resume(); return; }   // panah tetap bisa menggeser slider
  if (!e.repeat && (e.code === 'KeyP' || (e.code === 'Escape' && !pc))) return pause();
  keys.add(e.code);
  if (e.code.startsWith('Arrow')) e.preventDefault();
  if (e.code === 'KeyE' && !e.repeat) pc ? leavePC() : toggleSit();
  if (e.code === 'Escape') leavePC();
  if (state === 'backroom') {
    if (e.code === 'KeyF' && !e.repeat) backroom.toggleTorch();
    if (e.code === 'Space' && !e.repeat && backroom.reading) { e.preventDefault(); backroom.closeNote(); buttons(); return; }
  }
  if (e.code === 'Space' && state !== 'intro') {
    e.preventDefault();
    if (!e.repeat) { spaceUsed = talking(); if (spaceUsed) advance(); }
    if (!spaceUsed) working = true;   // Spasi penutup dialog tidak ikut mengetik
  }
  if (e.code === 'KeyC' && !e.repeat && pc) { desktop.front === 'cam' ? desktop.close('cam') : desktop.open('cam'); buttons(); }
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'Space') working = false; });
addEventListener('blur', () => { keys.clear(); working = false; });
const playing = () => $('ov').hidden && state !== 'intro' && state !== 'end';
function pause() {
  if (paused || !playing()) return;
  paused = true;
  keys.clear(); working = false; drag = tap = null; padEnd(false); desktop.up();
  showStick(false);
  ac?.suspend();   // suara terjadwal (ketukan dll.) ikut berhenti
  document.exitPointerLock?.();
  menu.open('pause');
}
function resume() {
  if (!paused) return;
  paused = false;
  menu.close();
  ac?.resume();
  buttons();
  if (!pc) lockCursor();
  lockHint();
}
$('pause').addEventListener('click', e => { e.currentTarget.blur(); pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function resize() {
  camera.aspect = innerWidth / innerHeight;
  // Render sedikit lebih lebar dari layar agar bloom lampu di tepi tidak hilang (dipotong di fx.js)
  const fov = camera.aspect < 1 ? settings.fov + 20 : settings.fov;
  camera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * OVERSCAN));
  camera.updateProjectionMatrix();
  fitScreen();
  fx.resize();
  redraw = true;
}
addEventListener('resize', resize);
const fx = createFX(renderer, scene, camera);
const air = createAtmosphere(scene);
let settings, quality;
const menu = initMenu({
  touch,
  onResume: () => resume(),
  onChange(next) {
    settings = next;
    if (quality !== next.quality) {
      quality = next.quality;
      const preset = PRESETS[quality];
      fx.setQuality(preset);
      air.group.visible = preset.dust;
      feed.setSize(...preset.feed);
      feedTimer = uiTimer = 0;
    }
    resize();
  }
});

// Layar komputer hanya diperbarui bila memang terlihat
const frustum = new THREE.Frustum(), viewProjection = new THREE.Matrix4();
function screenInView() {
  if (pc) return true;
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  return frustum.intersectsObject(screen);
}
function renderFeed() {
  screen.visible = false;
  renderer.setRenderTarget(feed);
  renderer.render(scene, cctv);
  renderer.setRenderTarget(null);
  screen.visible = true;
}

// Muat rumah
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load('house.glb', async gltf => {
  await retroTextures(gltf.scene).catch(e => console.warn('Tekstur retro dilewati:', e));
  scene.add(gltf.scene);
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  gltf.scene.traverse(o => {
    if (o.isMesh && o.material.name === 'display') { box.expandByObject(o); o.visible = false; }
  });
  const size = box.getSize(V()), center = box.getCenter(V());
  screen = new THREE.Mesh(new THREE.PlaneGeometry(size.x, size.y), screenMat);
  screen.position.set(center.x, center.y, box.min.z - 0.1);
  screen.rotation.y = Math.PI;
  scene.add(screen);
  fitScreen();
  const realtime = scene.children.filter(o => o.isLight);
  let note = '';
  try {
    $('start').textContent = 'Memuat cahaya…';
    let file = 'lightmap.dat';
    if (new URLSearchParams(location.search).has('bake')) {   // khusus developer
      const { bakeLightmap } = await import('./bake.js');
      file = URL.createObjectURL(await bakeLightmap(gltf.scene,
        f => { $('start').textContent = `Baking cahaya ${Math.round(f * 100)}%`; }));
      Object.assign(document.createElement('a'), { href: file, download: 'lightmap.dat' }).click();
    }
    const probed = await loadLightmap(file, scene, gltf.scene);
    realtime.forEach(l => { l.visible = false; });
    air.group.visible = false;   // efek tidak ikut terekam probe
    renderer.toneMappingExposure = 0.45;   // suasana horor
    screen.visible = false;
    const inside = probe(renderer, scene, 18, 10, -36), outside = probe(renderer, scene, 27, 10, -17);
    screen.visible = true;
    air.group.visible = true;
    const useProbe = (mesh, map) => {
      mesh.material = mesh.material.clone();
      mesh.material.envMap = map;
    };
    const center3 = V();
    probed.forEach(o => useProbe(o, new THREE.Box3().setFromObject(o).getCenter(center3).z < -26 ? inside : outside));
    [friend, pizza].forEach(g => g.traverse(o => { if (o.isMesh && o.material.isMeshStandardMaterial) useProbe(o, inside); }));
  } catch (error) {
    console.warn('Cahaya bake gagal dimuat, memakai lampu real-time:', error);
    note = ' (tanpa bake)';
    // Tanpa bake: satu bayangan statis dari lampu meja, dirender sekali saja
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    deskLight.castShadow = true;
    deskLight.shadow.mapSize.set(512, 512);
    deskLight.shadow.bias = -0.004;
    gltf.scene.traverse(o => {
      if (!o.isMesh) return;
      const lamp = new THREE.Box3().setFromObject(o).distanceToPoint(deskLight.position) < 1.5;
      o.castShadow = !lamp;
      o.receiveShadow = true;
    });
    renderer.shadowMap.needsUpdate = true;
  }
  // daun pintu + gagangnya (bukan kusen) dipindah ke engsel
  const leaf = [];
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse(o => {
    if (!o.isMesh || /frame/i.test(o.name + o.parent.name)) return;
    const b = new THREE.Box3().setFromObject(o);
    if (b.min.x > 22 && b.max.x < 26.7 && b.min.z > -27.3 && b.max.z < -26.3 && b.max.y < 11) leaf.push(o);
  });
  leaf.forEach(o => door.attach(o));
  air.group.visible = PRESETS[quality].dust;
  renderFeed();    // pemanasan: tekstur & shader CCTV diunggah sekarang, bukan saat pertama dibuka
  window.game = { backroom, baked: !note, pos, camera, screen, scene, get state() { return state; }, size, center };
  $('start').textContent = 'Memuat suara…';
  await soundsReady;
  $('start').textContent = 'Mulai' + note;
  $('start').disabled = false;
  $('load').hidden = !loadSave();
  const clock = new THREE.Clock();
  const exposure = renderer.toneMappingExposure;
  let fear = 0;
  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.1);
    const t = clock.elapsedTime;
    if (paused) {   // hemat baterai: gambar ulang hanya bila pengaturan / ukuran berubah
      if (redraw) {
        redraw = false;
        camera.position.lerpVectors(eye, SCREEN_VIEW, zoom);
        fx.render(t, fear);
      }
      return;
    }
    update(dt, t);
    air.update(t);
    // Lampu berkedip saat ada ketukan; di menu kamera bergoyang pelan
    const tense = state === 'knock2';
    const flicker = (tense || state === 'knock1') && Math.sin(t * 31) * Math.sin(t * 7.3) > (tense ? 0.45 : 0.75);
    renderer.toneMappingExposure = exposure * (flicker ? 0.45 : 1) * visit.fx.dim * dinner.fx.dim * (camera.parent !== scene && state !== 'leave' ? backroom.fx.dim : 1);
    if (state === 'intro') camera.rotation.set(-0.12 + Math.sin(t * 0.23) * 0.04, Math.PI - 0.35 + Math.sin(t * 0.11) * 0.25, 0, 'YXZ');
    const preset = PRESETS[quality];
    uiTimer -= dt;
    feedTimer -= dt;
    if (state !== 'leave' && state !== 'backroom' && state !== 'end' && (uiTimer <= 0 || (watching && feedTimer <= 0)) && screenInView()) {
      if (uiTimer <= 0) {   // unggah canvas ke GPU mahal: batasi, lebih jarang bila tidak dipakai
        uiTimer = pc ? 1 / preset.uiFps : 0.2;
        desktop.draw();
        uiTex.needsUpdate = true;
      }
      if (watching && feedTimer <= 0) {
        feedTimer = 1 / preset.feedFps;
        renderFeed();
      }
    }
    fear = tense && state !== 'door' ? 0.4 : state === 'backroom' ? backroom.fx.fear : state === 'leave' ? leave.fx.fear : visit.fx.fear;
    // Di depan komputer gambar hampir diam: batasi frame agar HP tidak panas
    frameTimer -= dt;
    if (pc && zoom > 0.98 && preset.pcFps && !redraw) {
      if (frameTimer > 0.004) return;
      frameTimer = Math.max(0, frameTimer + 1 / preset.pcFps);
    }
    redraw = false;
    const cine = state === 'backroom' ? backroom.fx : state === 'leave' ? leave.fx : {};
    fx.render(t, fear, cine.glitch, cine.dizzy);
  });
}, e => { if (e.total) $('start').textContent = `Memuat ${Math.round(e.loaded / e.total * 100)}%`; },
() => { $('start').textContent = 'Gagal memuat model. Jalankan lewat web server.'; });

// DEBUG: susun dunia seperti saat adegan tersebut dicapai secara normal
const debug = initDebug();
function jumpTo(target) {
  const stand = (x, z) => { seated = false; pos.set(x, STAND_Y, z); eye.copy(pos); };
  progress = { work1: 0, knock1: 40, work2: 40, knock2: 75, door: 75, visit: 75 }[target] ?? 100;
  if (target === 'neighbor' || target === 'backroom') {
    stand(17, -40);
    friend.visible = true;
    if (target === 'neighbor') startLeave(true);
    else backroom.load().then(() => { backroomReady = true; setState('backroom'); backroom.start(); });
    buttons();
    return;
  }
  if (target === 'door' || target === 'visit') {
    stand(24.2, -32);
    yaw = Math.PI; pitch = 0;
    setState('door');
    if (target === 'visit') openDoor();
  } else if (['eat', 'dinner', 'check', 'leave'].includes(target)) {
    friend.visible = pizza.visible = true;
    friend.sit();
    friend.position.set(10, -0.4, -48);   // sama dengan akhir adegan visit.js
    friend.rotation.set(0, Math.PI / 2, 0);
    pizza.position.set(17, 4.5, -45.5);
    pizza.quaternion.identity();
    stand(17, -40);
    yaw = 0.8; pitch = -0.3;
    setState('eat');
    if (target === 'dinner') startDinner();
    if (target === 'check') { eye.set(20.5, STAND_Y, -41.5); startAftermath(); }
    if (target === 'leave') startLeave();
  } else setState(target);
  buttons();
}

function begin(target) {
  ac = new AudioContext();
  if (touch) goFullscreen();
  $('ov').hidden = true;
  if (target) {   // lanjut dari checkpoint / DEBUG: lewati prolog
    $('pause').hidden = false;
    jumpTo(target);
    lockCursor();
    lockHint();
    return;
  }
  nextProlog();
  $('prolog').hidden = false;
}
$('start').addEventListener('click', e => { e.currentTarget.blur(); begin(debug?.skip); });
$('load').addEventListener('click', e => { e.currentTarget.blur(); begin(loadSave()); });

let prologPage = 0;
function nextProlog() {
  const el = $('prolog');
  if (el.classList.contains('out')) return;   // sedang memudar
  if (prologPage < PROLOG.length) {
    el.textContent = PROLOG[prologPage++];
    return;
  }
  el.classList.add('out');
  el.addEventListener('transitionend', () => { el.hidden = true; }, { once: true });
  $('pause').hidden = false;
  setState('work1');
  lockCursor();
  lockHint();
}
$('prolog').addEventListener('click', nextProlog);
