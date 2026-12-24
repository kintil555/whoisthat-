// Keluar kamar, pindah ke koridor apartemen, lalu mengetuk pintu tetangga.
// Pemain jalan dan melihat sendiri; cerita hanya menggerakkan Raka dan menunggu aksi pemain.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { playSound } from './sounds.js';
import { retroTextures } from './retro.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const OPEN_ANGLE = -1.75, FADE = 1.2, FLOOR = 1, EYE = 9;
const NEIGHBOR_DOOR = V(-49, 8, 72.6);
const FALL = 3.2;   // lama jatuh saat no clip
const RADIUS = 0.8, REACH = 11;
// tembok koridor apart.glb: [minX, maxX, minZ, maxZ]
const BOUNDS = [-106, 94, -25, 72];
const WALLS = [
  [-109, -84.4, 16.5, 21.5], [-84.5, -79.5, 16.4, 75.9], [-81.8, -21.6, 72.1, 77.2], [-23.5, -18.5, 16.4, 75.9],
  [-18.6, 6, 16.5, 21.5], [5.9, 10.9, 16.4, 75.9], [8.6, 68.9, 72.1, 77.2], [67, 72, 16.4, 75.9], [71.9, 96.5, 16.5, 21.5]
];

// Cahaya hanya keluar dari bohlam yang terlihat: bohlam bawaan model, plus salinannya di depan pintu unit.
// Semua bohlam bawaan tergabung dalam satu mesh, jadi dipisah per kelompok sumbu x.
function addLamps(scene, model) {
  model.updateMatrixWorld(true);
  let bulbs;
  model.traverse(o => { if (o.isMesh && /Light_Bulb/.test(o.name)) bulbs = o; });
  if (!bulbs) return console.warn('Mesh bohlam tidak ditemukan di apart.glb');
  const geometry = bulbs.geometry.index ? bulbs.geometry.toNonIndexed() : bulbs.geometry;
  const { position, uv } = geometry.attributes, v = V(0, 0, 0);
  const vertex = i => v.fromBufferAttribute(position, i).applyMatrix4(bulbs.matrixWorld);
  const triangles = Array.from({ length: position.count / 3 }, (_, t) => ({ t, x: vertex(t * 3).x })).sort((a, b) => a.x - b.x);
  const groups = [];
  let last = -Infinity;
  for (const triangle of triangles) {
    if (triangle.x - last > 5) groups.push([]);
    groups[groups.length - 1].push(triangle.t);
    last = triangle.x;
  }
  const light = (x, z, power) => {
    const lamp = new THREE.PointLight(0xffd2a0, power, 60, 1);
    lamp.position.set(x, 21, z);
    scene.add(lamp);
  };
  // satu bohlam sebagai cetakan, titik asalnya di tengah bohlam
  const points = [], uvs = [];
  for (const t of groups[0]) for (let k = 0; k < 3; k++) {
    points.push(...vertex(t * 3 + k).toArray());
    if (uv) uvs.push(uv.getX(t * 3 + k), uv.getY(t * 3 + k));
  }
  const bulb = new THREE.BufferGeometry();
  bulb.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  if (uv) bulb.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  bulb.computeVertexNormals();
  bulb.computeBoundingBox();
  const center = bulb.boundingBox.getCenter(V(0, 0, 0));
  for (const group of groups) {
    const box = new THREE.Box3();
    for (const t of group) for (let k = 0; k < 3; k++) box.expandByPoint(vertex(t * 3 + k));
    const at = box.getCenter(V(0, 0, 0));
    light(at.x, at.z, 30);
  }
  bulb.translate(-center.x, -center.y, -center.z);
  for (const x of [41.5, NEIGHBOR_DOOR.x]) {   // depan unit Jason dan tetangga
    const extra = new THREE.Mesh(bulb, bulbs.material);
    extra.position.set(x, center.y, 68);
    scene.add(extra);
    light(x, 68, 22);
  }
}

// koridor apartemen: scene terpisah supaya lampu dan benda kamar tidak ikut
async function loadOutside() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020204);
  scene.fog = new THREE.Fog(0x020204, 40, 170);
  scene.add(new THREE.HemisphereLight(0x6a7ca8, 0x1a120c, 0.9));
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('apart.glb');
  await retroTextures(gltf.scene).catch(e => console.warn('Tekstur retro dilewati:', e));
  scene.add(gltf.scene);
  addLamps(scene, gltf.scene);
  return scene;
}

export async function createLeave({ friend, door, pos, roomFree, audio, say, talking, knock, fadeEl, enterOutside, ready, done }) {
  const outside = await loadOutside();
  let script = null, swing = 0, dt = 0, snap = null;
  const fx = { lens: 1, shake: 0, fear: 0 };
  // pintu tetangga: daun pintunya punya engsel sendiri, di baliknya gelap total
  const neighborLeaf = outside.getObjectByName('Animated_Interior_Door001')?.children.find(o => /^Door\d*$/.test(o.name));
  const voidPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 11.4), new THREE.MeshBasicMaterial({ color: 0x000000, fog: false }));
  voidPlane.position.set(NEIGHBOR_DOOR.x, FLOOR + 5.7, 71.9);
  voidPlane.rotation.y = Math.PI;
  voidPlane.visible = false;
  outside.add(voidPlane);
  let neighborSwing = 0;
  let inCorridor = false, frozen = false, action = null, pressed = false;
  const walkers = [];

  const fade = value => { fadeEl.style.opacity = Math.min(1, Math.max(0, value)); };
  function* wait(time) { for (let t = 0; t < time; t += dt) yield; }
  function* fadeTo(to) {
    const from = Number(fadeEl.style.opacity) || 0;
    for (let t = 0; t < FADE; t += dt) { fade(from + (to - from) * t / FADE); yield; }
    fade(to);
  }
  function* speak(...pages) { say(...pages); while (talking()) yield; }
  // tunggu pemain mendekat lalu menekan E / tombol
  function* press(label, near) {
    pressed = false;
    while (!(pressed && near())) { action = near() ? label : null; pressed = false; yield; }
    action = null;
    pressed = false;
  }
  const distance = (x, z) => Math.hypot(pos.x - x, pos.z - z);

  // Raka jalan mengikuti titik-titik; leash: berhenti menunggu bila Jason tertinggal
  function walkTo(path, speed, leash = Infinity) {
    walkers.length = 0;
    walkers.push({ path: path.map(([x, z]) => V(x, friend.position.y, z)), speed, leash, stride: 0, waiting: false });
  }
  function moveWalkers() {
    const w = walkers[0];
    if (!w) return;
    const at = friend.position, to = w.path[0], left = at.distanceTo(to), step = w.speed * dt;
    if (distance(at.x, at.z) > w.leash) {
      if (!w.waiting) friend.stand(true);
      w.waiting = true;
      face(pos);
      return;
    }
    w.waiting = false;
    const before = w.stride;
    w.stride += step * Math.PI * 2 / 8.4;
    friend.walk(w.stride, true);
    face(to);
    if (Math.floor(w.stride / Math.PI) !== Math.floor(before / Math.PI)) playSound(audio(), 'walk');
    if (left > step) return void at.lerp(to, step / left);
    at.copy(to);
    w.path.shift();
    if (!w.path.length) {
      walkers.length = 0;
      friend.stand(true);
    }
  }
  const face = point => { friend.rotation.y = Math.atan2(point.x - friend.position.x, point.z - friend.position.z); };

  // Jason tidak bisa menembus tembok; di kamar, ambang pintu baru terbuka setelah pintu dibuka
  function free(x, z) {
    if (frozen) return false;
    if (!inCorridor) return roomFree(x, z) || (swing !== 0 && x >= 23.2 && x <= 25.6 && z >= -30 && z <= -16);
    const [minX, maxX, minZ, maxZ] = BOUNDS;
    return x >= minX && x <= maxX && z >= minZ && z <= maxZ &&
      !WALLS.some(([a, b, c, d]) => x > a - RADIUS && x < b + RADIUS && z > c - RADIUS && z < d + RADIUS);
  }

  const ease = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

  // lampu koridor: level 1 = normal, 0 = padam
  const lamps = [], glows = new Set();
  outside.traverse(o => {
    if (o.isLight) lamps.push([o, o.intensity]);
    if (o.isMesh && /Light_Bulb/.test(o.name)) glows.add(o.material);
  });
  const baseGlow = [...glows].map(m => [m, m.emissiveIntensity]);
  const dim = level => {
    lamps.forEach(([l, base]) => { l.intensity = base * level; });
    baseGlow.forEach(([m, base]) => { m.emissiveIntensity = base * level; });
  };

  // 1) lampu kedip-kedip, makin cepat
  function* flicker() {
    const LEVELS = [1, .15, 1, 1, .1, .9, .05, 1, .2, .1, 1, .05, .8, .05, 1, .1, .6, .05];
    for (let t = 0; t < 2.4; t += dt) {
      dim(LEVELS[Math.floor((t / 2.4) ** 1.5 * LEVELS.length)] ?? .3);
      yield;
    }
    dim(.45);
  }

  // 2) VHS muncul perlahan, 3) lantai tembus: miring dulu, baru berputar
  function* fall() {
    let next = 0;
    for (let t = 0; t < 1.6; t += dt) {
      if (t >= next) { playSound(audio(), 'vhs'); next += 0.85; }
      fx.glitch = 0.65 * ease(t / 1.6);
      fx.fear = 0.3 * ease(t / 1.6);
      fx.roll = 0.04 * Math.sin(t * 3) * ease(t / 1.6);
      snap = { yaw: Math.PI, pitch: -0.12 * ease(t / 1.6) };
      yield;
    }
    const from = pos.y, friendFrom = friend.position.y, lean = fx.roll;
    playSound(audio(), 'jumpscare');
    for (let t = 0; t < FALL; t += dt) {
      const k = t / FALL;
      if (t >= next) { playSound(audio(), 'vhs'); next += 0.85; }
      fx.glitch = 0.65 + 0.15 * k;
      // oleng pelan lalu makin cepat; total tepat satu putaran
      fx.roll = lean * (1 - ease(k * 3)) + 0.35 * ease(k / 0.4) + (Math.PI * 2 - 0.35) * k ** 3;
      friend.rotation.z = fx.roll * 0.5;
      pos.y = from - 30 * k * k;
      friend.position.y = friendFrom - 30 * k * k;
      fx.lens = 1 - 0.25 * ease(k);
      fade(ease((k - 0.8) / 0.2));
      snap = { yaw: Math.PI, pitch: -0.12 - 0.45 * ease(k / 0.4) + 1.1 * k * k };
      yield;
    }
    fade(1);
    dim(1);
    fx.shake = fx.fear = fx.glitch = fx.roll = 0;
    friend.rotation.z = 0;
    fx.lens = 1;
  }

  function* enterNeighbor() {
    yield* speak('Raka|Jas… pintunya nggak dikunci.', 'Jason|Jangan asal masuk.', 'Raka|Kalau ada yang butuh tolong gimana? Kita cek sebentar aja.');
    yield* press('Masuk (E)', () => distance(NEIGHBOR_DOOR.x, NEIGHBOR_DOOR.z) < REACH);
    frozen = true;
    walkers.length = 0;
    voidPlane.visible = true;
    neighborSwing = 1.6;
    playSound(audio(), 'door');
    friend.position.set(NEIGHBOR_DOOR.x + 1.6, FLOOR, 66);
    face(NEIGHBOR_DOOR);
    const from = pos.clone();
    for (let t = 0; t < 1.6; t += dt) {
      const k = t / 1.6;
      pos.set(from.x + (NEIGHBOR_DOOR.x - 0.8 - from.x) * k, from.y, from.z + (68 - from.z) * k);
      snap = { yaw: Math.PI, pitch: 0 };
      yield;
    }
    while (!ready()) yield;
    yield* flicker();
    yield* fall();
    done();
  }

  function* story(skipToNeighbor) {
    if (skipToNeighbor) {
      enterOutside(outside);
      inCorridor = true;
      pos.set(NEIGHBOR_DOOR.x, FLOOR + EYE, 64);
      snap = { yaw: Math.PI, pitch: 0 };
      friend.visible = true;
      friend.stand(true);
      friend.position.set(NEIGHBOR_DOOR.x + 4, FLOOR, 66);
      face(NEIGHBOR_DOOR);
      fade(0);
      yield* enterNeighbor();
      return;
    }
    say('Raka|Ya udah, ayo kita cek bareng.', 'Jason|…Oke.');
    friend.stand(true);
    friend.position.set(16, FLOOR, -40.8);
    walkTo([[20, -38], [21, -31.5]], 7);
    yield* press('Buka pintu (E)', () => distance(24.3, -29) < 6);
    swing = OPEN_ANGLE;
    playSound(audio(), 'door');
    yield* wait(0.8);
    walkTo([[24.3, -29], [24.3, -15]], 7);
    while (pos.z < -21) yield;
    frozen = true;
    yield* fadeTo(1);

    // koridor apartemen: keluar dari pintu unit Jason
    enterOutside(outside);
    inCorridor = true;
    swing = door.rotation.y = 0;
    pos.set(41.5, FLOOR + EYE, 66);
    snap = { yaw: 0, pitch: 0 };   // menghadap ke lorong
    friend.stand(true);
    friend.position.set(37, FLOOR, 55);
    face(pos);
    say('Raka|Jas, sekalian cek tetangga sebelah, yuk.', 'Raka|Dari kemarin memang aneh.',
      'Jason|Iya. Aku juga pernah dengar suara kayak ritual dari sana.');
    yield* fadeTo(0);
    frozen = false;
    walkTo([[33, 20], [28, 6], [-44, 6], [-52, 30], [-54, 64]], 9, 24);

    yield* press('Ketuk pintu (E)', () => !walkers.length && distance(NEIGHBOR_DOOR.x, NEIGHBOR_DOOR.z) < REACH);
    face(NEIGHBOR_DOOR);
    yield* speak('Raka|Permisi…');
    knock(3, 0.8);
    yield* speak('Tok. Tok. Tok.');
    yield* wait(1.5);
    playSound(audio(), 'ritual');
    yield* wait(2.6);
    yield* speak('Jason|…Rak. Kamu dengar itu?');
    yield* enterNeighbor();
  }

  function start(skipToNeighbor = false) {
    swing = door.rotation.y;
    script = story(skipToNeighbor);
  }
  // Mengembalikan arah pandang baru hanya saat pindah lokasi, selain itu null
  function update(delta) {
    dt = delta;
    moveWalkers();
    door.rotation.y += (swing - door.rotation.y) * Math.min(1, dt * 2);
    if (neighborLeaf) neighborLeaf.rotation.y += (neighborSwing - neighborLeaf.rotation.y) * Math.min(1, dt * 2);
    if (script?.next().done) script = null;
    const view = snap;
    snap = null;
    return view;
  }

  return { start, update, free, fx, prompt: () => action, interact: () => { pressed = true; } };
}
