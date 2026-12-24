// Dimensi backroom: terbangun setelah no clip, cari senter, temukan core di tengah, baca kertas (opsional).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { playSound } from './sounds.js';
import { retroTextures } from './retro.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SCALE = 5.2;              // 1 meter = 5.2 satuan (sama dengan karakter)
const EYE = 9, CEIL = 15.6;
const RADIUS = 1.3, CELL = 1.3; // radius pemain dan ukuran petak tabrakan
const CHUNK = 80, VIEW = 130;   // potongan peta & jarak gambar (sisanya tertutup kabut)
const SPAWN_PATH = 220;         // jarak jalan dari titik no clip ke core
const REACH = 7, WAKE = 8, LAMPS = 6;
const FOG = 0x0c0b04;

const NOTES = [
  '"Manusia sudah banyak merusak lingkungan setiap tahunnya, sekarang mereka yang akan dirusak."',
  '"Entitas entitas itu muncul dari dimensi lain yang sering disebut The Nowhere oleh sebuah kultus, mereka dapat dipanggil menggunakan material anomali bernama the core untuk menjembatani 2 dimensi."'
];

const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

// ---------- peta: potong mesh jadi petak & bangun grid tabrakan ----------
function buildWorld(model, scene) {
  model.scale.setScalar(SCALE);
  model.position.y = 1.5 * SCALE;   // lantai model (y = -1.5) jadi y = 0
  model.updateMatrixWorld(true);
  const meshes = [];
  model.traverse(o => { if (o.isMesh) meshes.push(o); });

  const bounds = new THREE.Box3().setFromObject(model);
  const cols = Math.ceil((bounds.max.x - bounds.min.x) / CELL) + 1;
  const rows = Math.ceil((bounds.max.z - bounds.min.z) / CELL) + 1;
  const wall = new Uint8Array(cols * rows);
  const mark = (x, z) => {
    const i = Math.floor((x - bounds.min.x) / CELL), j = Math.floor((z - bounds.min.z) / CELL);
    if (i >= 0 && j >= 0 && i < cols && j < rows) wall[j * cols + i] = 1;
  };
  const chunks = [], lampCells = new Map();
  const tri = [V(), V(), V()], cut = [V(), V()];

  for (const mesh of meshes) {
    const { geometry, material } = mesh;
    const position = geometry.attributes.position, index = geometry.index;
    const solid = /Wallpaper/.test(material.name), lamp = /Lamp Diffuser ON/.test(material.name);
    const groups = new Map();
    const count = index ? index.count : position.count;
    for (let t = 0; t < count; t += 3) {
      const ids = [0, 1, 2].map(k => index ? index.getX(t + k) : t + k);
      ids.forEach((id, k) => tri[k].fromBufferAttribute(position, id).applyMatrix4(mesh.matrixWorld));
      const cx = (tri[0].x + tri[1].x + tri[2].x) / 3, cz = (tri[0].z + tri[1].z + tri[2].z) / 3;
      const key = `${Math.floor(cx / CHUNK)},${Math.floor(cz / CHUNK)}`;
      let group = groups.get(key);
      if (!group) groups.set(key, group = { ids: [], box: new THREE.Box3() });
      group.ids.push(...ids);
      for (const id of ids) group.box.expandByPoint(cut[0].fromBufferAttribute(position, id));
      if (lamp) lampCells.set(`${Math.round(cx / 8)},${Math.round(cz / 8)}`, V(cx, CEIL - 1.2, cz));
      if (!solid) continue;
      // irisan segitiga dengan bidang setinggi pinggang-dada = garis tembok
      const Y = CEIL / 2;
      let n = 0;
      for (let k = 0; k < 3 && n < 2; k++) {
        const a = tri[k], b = tri[(k + 1) % 3];
        if ((a.y > Y) !== (b.y > Y)) cut[n++].lerpVectors(a, b, (Y - a.y) / (b.y - a.y));
      }
      if (n < 2) continue;
      const steps = Math.ceil(cut[0].distanceTo(cut[1]) / (CELL / 3)) || 1;
      for (let s = 0; s <= steps; s++)
        mark(cut[0].x + (cut[1].x - cut[0].x) * s / steps, cut[0].z + (cut[1].z - cut[0].z) * s / steps);
    }
    for (const { ids, box } of groups.values()) {
      const part = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
      part.setIndex(ids);
      part.boundingBox = box;
      part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const chunk = new THREE.Mesh(part, material);
      chunk.matrixAutoUpdate = false;
      chunk.matrix.copy(mesh.matrixWorld);
      chunk.userData.center = box.getCenter(V()).applyMatrix4(mesh.matrixWorld);
      scene.add(chunk);
      chunks.push(chunk);
    }
  }

  function free(x, z, radius = RADIUS) {
    if (x - radius < bounds.min.x || x + radius > bounds.max.x || z - radius < bounds.min.z || z + radius > bounds.max.z) return false;
    const i0 = Math.floor((x - radius - bounds.min.x) / CELL), i1 = Math.floor((x + radius - bounds.min.x) / CELL);
    const j0 = Math.floor((z - radius - bounds.min.z) / CELL), j1 = Math.floor((z + radius - bounds.min.z) / CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (!wall[j * cols + i]) continue;
      const dx = bounds.min.x + (i + 0.5) * CELL - x, dz = bounds.min.z + (j + 0.5) * CELL - z;
      if (Math.hypot(dx, dz) < radius + CELL * 0.35) return false;
    }
    return true;
  }
  const center = (i, j) => [bounds.min.x + (i + 0.5) * CELL, bounds.min.z + (j + 0.5) * CELL];
  return { chunks, lamps: [...lampCells.values()], free, center, cols, rows, bounds };
}

// Titik-titik cerita: core di tengah, lalu rute jalan (BFS) menentukan titik no clip, senter, dan kertas.
function plan(world) {
  const { cols, rows, free, center, bounds } = world;
  const ci = Math.floor(-bounds.min.x / CELL), cj = Math.floor(-bounds.min.z / CELL);
  let core = null;
  for (let ring = 0; ring < 120 && !core; ring++)
    for (let dj = -ring; dj <= ring && !core; dj++)
      for (let di = -ring; di <= ring && !core; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
        const [x, z] = center(ci + di, cj + dj);
        if (free(x, z, 9)) core = { i: ci + di, j: cj + dj };
      }
  if (!core) throw new Error('Tidak ada ruang kosong di tengah backroom');

  const start = core.j * cols + core.i;
  const parent = new Int32Array(cols * rows).fill(-1), dist = new Float32Array(cols * rows);
  const queue = [start];
  parent[start] = start;
  let spawn = -1, farthest = start, best = Infinity;
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head], i = id % cols, j = (id / cols) | 0;
    farthest = id;
    // dari semua titik sejauh SPAWN_PATH, ambil yang rutenya paling berliku (paling dekat garis lurus)
    if (dist[id] >= SPAWN_PATH) {
      if (dist[id] > SPAWN_PATH + 3 * CELL) break;
      const straight = Math.hypot(i - core.i, j - core.j);
      if (straight < best && free(...center(i, j), 4)) { spawn = id; best = straight; }
      continue;
    }
    for (const [ni, nj] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) {
      const next = nj * cols + ni;
      if (ni < 0 || nj < 0 || ni >= cols || nj >= rows || parent[next] >= 0 || !free(...center(ni, nj))) continue;
      parent[next] = id;
      dist[next] = dist[id] + CELL;
      queue.push(next);
    }
  }
  if (spawn < 0) spawn = farthest;
  const path = [spawn];
  while (path[path.length - 1] !== start) path.push(parent[path[path.length - 1]]);
  const point = id => { const [x, z] = center(id % cols, (id / cols) | 0); return V(x, 0, z); };
  const along = d => point(path[Math.min(path.length - 1, Math.max(0, Math.round(d / CELL)))]);
  const length = (path.length - 1) * CELL;
  return { core: point(start), spawn: point(spawn), torch: along(16), notes: [along(length * 0.5), along(length - 16)] };
}

// kertas bercoretan di lantai
function paperMesh() {
  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 80;
  const g = canvas.getContext('2d');
  g.fillStyle = '#d8d2bc';
  g.fillRect(0, 0, 64, 80);
  g.fillStyle = '#3a3128';
  for (let y = 12; y < 70; y += 7) g.fillRect(8, y, 30 + (y * 13) % 18, 2);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2),
    new THREE.MeshStandardMaterial({ map, emissive: 0x6a6450, emissiveMap: map }));
  paper.rotation.set(-Math.PI / 2, 0, Math.random() * 6);
  return paper;
}

// penyangga + core: material transmisi (mahal) diganti material transparan biasa
function dressRelic(holder, core) {
  holder.traverse(o => {
    if (!o.isMesh) return;
    const name = o.material.name;
    o.material = /Bulb/.test(name) ? new THREE.MeshBasicMaterial({ color: 0xffd9a0 })
      : /Mirror/.test(name) ? new THREE.MeshStandardMaterial({ color: 0x20262a, metalness: 0.6, roughness: 0.15, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide })
      : new THREE.MeshStandardMaterial({ color: 0x9fd8c8, roughness: 0.05, transparent: true, opacity: 0.12, depthWrite: false });
  });
  core.traverse(o => {
    if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ color: 0x1f5a24, emissive: 0x3fe02c, emissiveIntensity: 0.75, roughness: 0.1, flatShading: true });
  });
}

export function createBackroom({ renderer, camera, friend, pos, tone, audio, say, talking, fadeEl, noteEl, onScene, done }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG);
  scene.fog = new THREE.Fog(FOG, 25, VIEW - 15);
  scene.add(new THREE.HemisphereLight(0xa6a35c, 0x5a5228, 0.75));
  const fx = { dim: 1, lens: 1, shake: 0, fear: 0.2 };
  const look = { yaw: 0, pitch: 0 };

  let world, spots, coreGroup, holder, torchProp, loading = null;
  let phase = 'off', t = 0, time = 0, reading = -1, hasTorch = false, torchOn = false;
  let blackout = 0, nextBlackout = 25, nextThud = 12, lampTimer = 0;
  const read = [false, false], crumbs = [], papers = [], lampMaterials = [];
  const pool = Array.from({ length: LAMPS }, () => {
    const light = new THREE.PointLight(0xd9cf72, 0, 75, 1);
    scene.add(light);
    return light;
  });
  const coreLight = new THREE.PointLight(0x6dff5c, 14, 75, 1);
  const torchGlint = new THREE.PointLight(0xfff0c0, 4, 10, 1);
  scene.add(coreLight, torchGlint);
  // senter: selalu ada di scene dengan intensitas 0, supaya shader tidak dikompilasi ulang saat dinyalakan
  const beam = new THREE.SpotLight(0xfff2d8, 0, 110, 0.46, 0.55, 0.8);
  beam.position.set(0.4, -0.4, 0);
  beam.target.position.set(0, 0, -12);
  const held = new THREE.Group();
  held.position.set(0.55, -0.45, -1.1);
  held.visible = false;

  function load() {
    return loading ??= (async () => {
      const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      const [map, stand, relic, torch] = await Promise.all(
        ['backroom.glb', 'core_holder.glb', 'core.glb', 'flashlight.glb'].map(file => loader.loadAsync(file)));
      await Promise.all([map, torch].map(g => retroTextures(g.scene).catch(e => console.warn('Tekstur retro dilewati:', e))));
      world = buildWorld(map.scene, scene);
      // karpet: tanpa normal map, plus sedikit cahaya sendiri agar lantai tidak hitam
      world.chunks.forEach(({ material: m }) => {
        if (m.name !== 'Carpet') return;
        m.normalMap = null;
        m.emissive.set(0x606060);
        m.emissiveMap = m.map;
        m.needsUpdate = true;
      });
      world.chunks.forEach(c => { if (/Lamp Diffuser ON/.test(c.material.name) && !lampMaterials.includes(c.material)) lampMaterials.push(c.material); });
      spots = plan(world);

      holder = stand.scene;
      holder.scale.setScalar(2);
      holder.position.set(spots.core.x, -0.4, spots.core.z);
      coreGroup = relic.scene;
      coreGroup.scale.setScalar(1.3);
      dressRelic(holder, coreGroup);
      coreLight.position.set(spots.core.x, 13.5, spots.core.z);
      scene.add(holder, coreGroup);

      // model senter: panjang 2 sepanjang sumbu x, lensa di +x
      torchProp = torch.scene;
      const inHand = torchProp.clone();
      inHand.scale.setScalar(0.32);
      inHand.rotation.y = Math.PI / 2;   // lensa menghadap depan
      held.add(inHand);
      torchProp.scale.setScalar(0.7);
      torchProp.position.set(spots.torch.x, 0.18, spots.torch.z);
      torchProp.rotation.y = 0.7;
      torchGlint.position.set(spots.torch.x, 2, spots.torch.z);
      scene.add(torchProp);

      spots.notes.forEach(at => {
        const paper = paperMesh();
        paper.position.set(at.x, 0.08, at.z);
        scene.add(paper);
        papers.push(paper);
      });
    })();
  }

  // ---------- suara sintetis ----------
  let sound = null;
  function startSound() {
    const ac = audio(), master = ac.createGain();
    master.gain.value = 1;
    master.connect(ac.destination);
    const voice = (freq, type, gain, out) => {
      const o = ac.createOscillator(), a = ac.createGain();
      o.type = type; o.frequency.value = freq; a.gain.value = gain;
      o.connect(a).connect(out);
      o.start();
      return { o, a };
    };
    const voices = [voice(100, 'sawtooth', 0.012, master), voice(100.7, 'square', 0.006, master), voice(47, 'sine', 0.09, master)];
    const pan = ac.createStereoPanner(), drone = ac.createGain();
    drone.gain.value = 0;
    drone.connect(pan).connect(master);
    voices.push(voice(73, 'triangle', 0.6, drone), voice(110.5, 'sine', 0.35, drone));
    sound = { master, pan, drone, voices };
  }
  function stopSound() {
    if (!sound) return;
    const ac = audio();
    sound.master.gain.setTargetAtTime(0, ac.currentTime, 0.8);
    sound.voices.forEach(({ o }) => o.stop(ac.currentTime + 4));
    sound = null;
  }

  // kelopak mata: dua bidang gelap bertepi lembut; open 0 = terpejam
  const BLINK = [[0, 0], [0.9, 0], [1.7, 0.45], [2.2, 0], [3.1, 0.7], [3.6, 0.05], [4.6, 1], [5.6, 1], [6, 0.2], [6.6, 1]];
  const lie = V(0, 0, 0);
  let lids = null;
  function eyelids() {
    const list = ['top', 'bottom'].map(edge => {
      const el = document.createElement('div');
      el.style.cssText = `position:fixed;left:-10%;width:120%;height:75%;${edge}:0;pointer-events:none;` +
        `background:linear-gradient(to ${edge},transparent,#000 22%)`;
      fadeEl.after(el);
      return el;
    });
    const set = open => list.forEach((el, i) => { el.style.transform = `translateY(${(i ? 1 : -1) * open * 100}%)`; });
    set(0);
    return { set, remove: () => list.forEach(el => el.remove()) };
  }
  function blink(at) {
    const i = BLINK.findIndex(k => k[0] > at);
    if (i < 0) return 1;
    const [a, from] = BLINK[i - 1], [b, to] = BLINK[i];
    return from + (to - from) * smooth((at - a) / (b - a));
  }

  function start() {
    scene.add(camera, friend);
    onScene(scene);
    // karakter memakai probe kamar: lepas supaya diterangi lampu backroom saja
    friend.traverse(o => { if (o.isMesh && o.material.envMap) { o.material.envMap = null; o.material.needsUpdate = true; } });
    camera.add(beam, beam.target, held);

    const { spawn, torch } = spots;
    pos.set(spawn.x, 1.8, spawn.z);
    look.yaw = Math.atan2(spawn.x - torch.x, spawn.z - torch.z);
    look.pitch = 1;
    const side = [[5, 0], [-5, 0], [0, 5], [0, -5], [3, 3], [-3, -3], [3, -3], [-3, 3]]
      .find(([x, z]) => world.free(spawn.x + x, spawn.z + z)) ?? [0, 0];
    friend.stand(true);
    friend.visible = true;
    friend.position.set(spawn.x + side[0], 0, spawn.z + side[1]);
    friend.rotation.set(0, Math.atan2(-side[0], -side[1]), 0);
    crumbs.length = 0;
    startSound();
    tone(45, 0.7, 0.9);   // jatuh berdebum
    // Raka tengkurap melintang di depan Jason
    const dx = side[0], dz = side[1], len = Math.hypot(dx, dz) || 1;
    lie.set(spawn.x + dx, 0, spawn.z + dz);
    look.yaw = Math.atan2(-dx, -dz);
    friend.rotation.set(0, look.yaw + Math.PI / 2, 0);
    friend.position.copy(lie);
    friend.getUp(0);
    lids = eyelids();
    phase = 'wake'; t = 0;
    renderer.compile(scene, camera);
  }

  // ---------- interaksi ----------
  const near = at => Math.hypot(pos.x - at.x, pos.z - at.z) < REACH;
  function target() {
    if (phase !== 'explore' || talking()) return null;
    if (!hasTorch && near(spots.torch)) return 'torch';
    const note = spots.notes.findIndex(near);
    if (note >= 0) return note;
    return Math.hypot(pos.x - spots.core.x, pos.z - spots.core.z) < 13 ? 'core' : null;
  }
  function prompt() {
    if (reading >= 0) return 'Tutup kertas (E)';
    const at = target();
    return at === null ? null : at === 'torch' ? 'Ambil senter (E)' : at === 'core' ? 'Periksa benda (E)' : 'Baca kertas (E)';
  }
  function closeNote() {
    reading = -1;
    noteEl.hidden = true;
  }
  function interact() {
    if (reading >= 0) return closeNote();
    const at = target();
    if (at === null) return;
    if (at === 'torch') {
      hasTorch = true;
      scene.remove(torchProp);
      torchGlint.intensity = 0;
      held.visible = true;
      tone(700, 0.08, 0.2, 0, 'square');
      say('Jason|Senter. Masih nyala nggak, ya…', 'Tekan F untuk menyalakan / mematikan senter.');
    } else if (at === 'core') {
      phase = 'core'; t = 0;
      say(
        'Jason|…Benda apa ini?',
        'Raka|Melayang, Jas. Nggak ada talinya sama sekali.',
        ...(read[0] ? ['Jason|Kertas tadi bilang… sekarang giliran manusia yang dirusak.'] : []),
        ...(read[1] ? ['Jason|"The core". Jembatan ke The Nowhere.', 'Raka|Berarti entitas-entitas itu dipanggil pakai benda ini.']
          : ['Raka|Rasanya benda ini yang bikin tempat ini ada.']),
        'Raka|Hancurin aja. Sekarang, selagi bisa.',
        'Jason|Kalau ini yang bawa kita ke sini… terus kita pulang lewat mana?',
        'Raka|Kalau dibiarin, entah apa lagi yang bisa lewat.',
        'Jason|Atau malah semuanya lepas begitu kita pecahin.',
        'Raka|…Jadi gimana, Jas?',
        'Jason|Aku… belum tahu.'
      );
    } else {
      read[at] = true;
      reading = at;
      noteEl.textContent = NOTES[at];
      noteEl.hidden = false;
      tone(2200, 0.06, 0.05, 0, 'square');
    }
  }
  function toggleTorch() {
    if (!hasTorch || phase === 'off') return;
    torchOn = !torchOn;
    beam.intensity = torchOn ? 70 : 0;
    tone(torchOn ? 1800 : 1100, 0.04, 0.15, 0, 'square');
  }

  // ---------- Raka mengikuti jejak Jason ----------
  let stride = 0;
  function follow(dt) {
    const last = crumbs[crumbs.length - 1];
    if (!last || Math.hypot(pos.x - last.x, pos.z - last.z) > 1.5) crumbs.push(V(pos.x, 0, pos.z));
    const at = friend.position;
    const gap = Math.hypot(pos.x - at.x, pos.z - at.z);
    const face = p => { friend.rotation.y = Math.atan2(p.x - at.x, p.z - at.z); };
    if (gap < 7 || !crumbs.length) {
      if (gap < 7) crumbs.splice(0, crumbs.length - 1);
      friend.stand(true);
      face(pos);
      return;
    }
    let step = (gap > 25 ? 13 : 9) * dt;
    const before = stride;
    stride += step * Math.PI * 2 / 8.4;
    while (step > 0 && crumbs.length) {
      const to = crumbs[0], left = at.distanceTo(to);
      if (left > 0.01) face(to);
      if (left > step) { at.lerp(to, step / left); break; }
      at.copy(to);
      step -= left;
      crumbs.shift();
    }
    friend.walk(stride, true);
    if (Math.floor(stride / Math.PI) !== Math.floor(before / Math.PI) && gap < 30) playSound(audio(), 'walk');
  }

  // lampu "salah": kedip, warna bergeser, sesekali padam total
  function lights(dt) {
    if ((lampTimer -= dt) <= 0) {
      lampTimer = 0.4;
      const sorted = world.lamps.map(p => [p, (p.x - pos.x) ** 2 + (p.z - pos.z) ** 2]).sort((a, b) => a[1] - b[1]);
      pool.forEach((light, i) => { if (sorted[i]) light.position.copy(sorted[i][0]); });
      for (const chunk of world.chunks) {
        const c = chunk.userData.center;
        chunk.visible = Math.hypot(c.x - pos.x, c.z - pos.z) < VIEW + CHUNK * 0.75;
      }
    }
    if (hasTorch && phase === 'explore' && !talking() && (nextBlackout -= dt) <= 0) {
      nextBlackout = 25 + Math.random() * 20;
      blackout = 2.2;
      tone(90, 0.9, 0.5, 0, 'sawtooth');
    }
    if (blackout > 0) blackout -= dt;
    const flick = i => Math.sin(time * (13 + i * 3.7)) * Math.sin(time * (3.1 + i)) > 0.6 ? 0.25 : 1;
    const on = blackout > 0 ? 0 : 1;
    const hue = 0.15 + Math.sin(time * 0.07) * 0.05;
    pool.forEach((light, i) => {
      light.color.setHSL(hue, 0.62, 0.6);
      light.intensity = 34 * on * (i < 3 ? flick(i) : 1);
    });
    lampMaterials.forEach(m => { m.emissiveIntensity = 2.2 * on * flick(1); });
    if ((nextThud -= dt) <= 0) {
      nextThud = 9 + Math.random() * 16;
      tone(70, 0.5, 0.25);
      tone(55, 0.6, 0.18, 0.55);
    }
  }

  function relic() {
    const { core } = spots;
    coreGroup.position.set(core.x, 5.2 + Math.sin(time * 1.3) * 0.6, core.z);
    coreGroup.rotation.y = time * 0.7;
    coreLight.intensity = 14 + Math.sin(time * 2.4) * 6;
    if (!sound) return;
    const dx = core.x - pos.x, dz = core.z - pos.z, d = Math.hypot(dx, dz);
    const ac = audio();
    // dengung core makin keras saat dekat dan condong ke arahnya: petunjuk jalan
    sound.drone.gain.setTargetAtTime(0.012 + 0.16 * Math.max(0, 1 - d / 190) ** 2, ac.currentTime, 0.2);
    sound.pan.pan.setTargetAtTime(d < 0.1 ? 0 : (dx * Math.cos(look.yaw) - dz * Math.sin(look.yaw)) / d * 0.85, ac.currentTime, 0.1);
  }

  function watch(at, y, dt) {
    const dx = at.x - pos.x, dz = at.z - pos.z, k = Math.min(1, dt * 3);
    const yaw = Math.atan2(-dx, -dz);
    look.yaw += Math.atan2(Math.sin(yaw - look.yaw), Math.cos(yaw - look.yaw)) * k;
    look.pitch += (Math.atan2(y - EYE, Math.hypot(dx, dz)) - look.pitch) * k;
  }

  // Mengembalikan arah pandang saat adegan mengunci kamera, atau null saat pemain bebas
  function update(dt, yaw, pitch) {
    if (phase === 'off') return null;
    t += dt;
    time += dt;
    const free = phase === 'explore';
    if (free) { look.yaw = yaw; look.pitch = pitch; }
    lights(dt);
    relic();
    fx.fear = 0.2 + (blackout > 0 ? 0.3 : 0);
    fx.lens = 1 + Math.sin(time * 0.6) * 0.025;   // ruang terasa "bernapas"
    fx.dim = 1.7;
    fx.dizzy = Math.max(0, (fx.dizzy ?? 0) - dt / 5);
    fx.roll = Math.sin(time * 1.6) * 0.12 * fx.dizzy;
    if (phase === 'wake') {
      fadeEl.style.opacity = 0;
      lids.set(blink(t));
      const push = smooth((t - 3.6) / 1.6), rise = smooth((t - 5.4) / 2.4);   // topang badan, lalu berdiri
      pos.y = 1 + 2.5 * push + (EYE - 3.5) * rise;
      look.pitch = -0.05 - 0.45 * push * (1 - rise);
      fx.dizzy = 1 - 0.35 * rise;
      fx.roll = 1.25 * (1 - push) + Math.sin(t * 1.6) * 0.16 * (1 - rise * 0.4);   // pipi menempel lantai
      fx.shake = 0.03 * Math.max(0, 1 - t);
      friend.getUp((t - 3) / 4.8);
      if (t >= WAKE) {
        lids.remove();
        friend.stand(true);
        look.pitch = 0;
        pos.y = EYE;
        fx.shake = 0;
        say(
          'Jason|Ugh… Rak? Kamu nggak apa-apa?',
          'Raka|Ini di mana? Tadi kita masuk kamar tetangga, kan?',
          'Jason|Lantainya… tembus begitu saja.',
          'Raka|Lampunya aneh. Di sini rasanya ada yang nggak benar.',
          'Raka|Itu, di depan. Kayaknya ada senter.'
        );
        phase = 'intro';
      }
    } else if (phase === 'intro') {
      watch(talking() ? friend.position : spots.torch, talking() ? 7 : 4, dt);
      friend.rotation.y = Math.atan2(pos.x - friend.position.x, pos.z - friend.position.z);
      if (!talking()) phase = 'explore';
    } else if (phase === 'explore') {
      follow(dt);
      return null;
    } else if (phase === 'core') {
      follow(dt);
      watch(spots.core, 2, dt);
      if (!talking()) {
        phase = 'done';
        stopSound();
        done();
      }
    }
    return look;
  }

  return {
    load, start, update, interact, prompt, toggleTorch, closeNote,
    free: (x, z) => !!world && world.free(x, z) && Math.hypot(x - spots.core.x, z - spots.core.z) > 4,
    locked: () => phase !== 'explore' || reading >= 0,
    get reading() { return reading >= 0; },
    get hasTorch() { return hasTorch; },
    get spots() { return spots; },
    fx
  };
}
