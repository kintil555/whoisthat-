// Teman apartemen: model statis (T-pose) yang dipose ulang per vertex, plus pizza
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SCALE = 5.2, WALK_FRAMES = 24;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const AX = V(1, 0, 0);

// semua angka = koordinat asli model (tinggi 1.8, menghadap +z, pusat di x=0)
export const PIZZA_AT = V(0, 1.22, 0.34);   // titik pizza relatif Raka
const UPPER = 0.28, FORE = 0.22;            // panjang lengan atas & bawah

// target pergelangan, arah jari, arah telapak (ditulis untuk sisi +x, sisi lain dicerminkan)
const HOLD = {
  pizza: { wrist: [0.2, 1.175, 0.25], fingers: [-0.15, 0, 1], palm: [0, 1, 0] },    // menopang dari bawah
  phone: { wrist: [0.1, 1.1, 0.2], fingers: [-0.3, 0.5, 1], palm: [-1, 0.5, 0] },   // memegang dari samping
  rest: { wrist: [0.3, 0.98, -0.25], fingers: [0.3, -0.1, -1], palm: [0, -1, 0] },   // menopang badan di kasur
  bite: { wrist: [0.09, 1.45, 0.17], fingers: [-0.5, 0.6, 0.3], palm: [-0.5, 0, -1] },   // menyuap
};

// rotasi dari T-pose (lengan searah sumbu x, telapak ke bawah) ke arah baru
function aim(side, dir, palm) {
  const basis = (a, n) => {
    const t = n.clone().addScaledVector(a, -n.dot(a)).normalize();
    return new THREE.Matrix4().makeBasis(a, t, a.clone().cross(t));
  };
  return new THREE.Quaternion().setFromRotationMatrix(
    basis(dir.clone().normalize(), palm).multiply(basis(V(side, 0, 0), V(0, -1, 0)).transpose()));
}

// IK dua tulang: bahu -> siku -> pergelangan tepat di target
function rig(side, hold) {
  const mir = ([x, y, z]) => V(side * x, y, z);
  const S = V(side * 0.17, 1.44, -0.04), E0 = V(side * 0.45, 1.44, -0.04), W0 = V(side * 0.67, 1.44, -0.04);
  const reach = mir(hold.wrist).sub(S);
  const d = Math.min(reach.length(), UPPER + FORE - 0.001), n = reach.normalize();
  const along = (UPPER * UPPER - FORE * FORE + d * d) / (2 * d);
  const pole = V(side * 0.7, -1, -0.5);   // siku ke bawah-luar-belakang
  pole.addScaledVector(n, -pole.dot(n)).normalize();
  const E = S.clone().addScaledVector(n, along).addScaledVector(pole, Math.sqrt(Math.max(0, UPPER * UPPER - along * along)));
  const W = S.clone().addScaledVector(n, d);
  const inward = V(-side, 0, 0.3), palm = mir(hold.palm), fore = W.clone().sub(E);
  return {
    S, E, E0, W, W0,
    upper: aim(side, E.clone().sub(S), inward),
    elbow: aim(side, fore, inward),   // pergelangan memutar bertahap supaya kulit tidak terpelintir
    fore: aim(side, fore, palm),
    hand: aim(side, mir(hold.fingers), palm),
  };
}

// lengan bebas: menggantung santai, siku sedikit lentur, berayun berlawanan dengan kaki sesisi
function swingArm(side, step) {
  const c = step === undefined ? 0 : Math.cos(step + (side > 0 ? 0 : Math.PI) - 0.25);   // sedikit tertinggal dari kaki
  const swing = step === undefined ? 0.03 : -0.34 * c;          // positif = ke depan
  const lower = swing + 0.2 + 0.28 * Math.max(0, -c);           // siku menekuk lebih saat lengan di depan
  const down = (out, a) => V(side * out, -Math.cos(a), Math.sin(a)).normalize();
  const S = V(side * 0.17, 1.44, -0.04), E0 = V(side * 0.45, 1.44, -0.04), W0 = V(side * 0.67, 1.44, -0.04);
  const E = S.clone().addScaledVector(down(0.2, swing), UPPER);
  const W = E.clone().addScaledVector(down(0.04, lower), FORE);
  const inward = V(-side, 0, 0), fore = W.clone().sub(E);
  return {
    S, E, E0, W, W0, free: true,
    upper: aim(side, E.clone().sub(S), inward),
    elbow: aim(side, fore, inward),
    fore: aim(side, fore, inward),
    hand: aim(side, down(0, lower + 0.12), inward),
  };
}

function poseArm(v, x, arm) {
  const move = (q, from, to) => v.clone().sub(from).applyQuaternion(q).add(to);
  const upper = move(arm.upper, arm.S, arm.S);
  const q = arm.elbow.clone().slerp(arm.fore, smooth((x - 0.45) / 0.2));
  upper.lerp(move(q, arm.E0, arm.E), smooth((x - 0.41) / 0.08));
  upper.lerp(move(arm.hand, arm.W0, arm.W), smooth((x - 0.64) / 0.06));
  // bahu menyatu dengan badan; lengan bebas diputar bertahap supaya bahu tidak kempis
  if (arm.free && x < 0.3) v.sub(arm.S).applyQuaternion(new THREE.Quaternion().slerp(arm.upper, smooth((x - 0.14) / 0.16))).add(arm.S);
  else v.lerp(upper, smooth((x - 0.16) / 0.1));
}

// kaki: pergelangan, lutut, lalu pinggul (dari ujung ke pangkal). sudut positif = ke belakang
function poseLeg(v, hip, knee, ankle) {
  const y = v.y;
  const turn = (py, a) => { const p = V(v.x, py, 0); v.sub(p).applyAxisAngle(AX, a).add(p); };
  turn(0.11, ankle * smooth((0.15 - y) / 0.07));
  turn(0.5, knee * smooth((0.56 - y) / 0.12));
  turn(0.94, hip * smooth((0.98 - y) / 0.2));
}

// siklus jalan satu kaki. p=0 tumit menapak di depan, 0..PI menapak, PI..2PI berayun
function gait(p) {
  const s = Math.sin(p), c = Math.cos(p);
  const hip = -0.46 * c;
  const knee = 1.05 * Math.max(0, -s) ** 1.3 + 0.2 * Math.max(0, Math.sin(2 * p)) * (s > 0 ? 1 : 0);
  const roll = -0.2 * Math.max(0, c) ** 6 + 0.35 * Math.max(0, -c) ** 4;   // tumit dulu, lalu jinjit
  return [hip, knee, roll - (hip + knee)];
}

// duduk santai: bersandar ke belakang, satu lutut ditekuk, kaki satunya selonjor agak terbuka
const HIP_Y = 0.92, LEAN = -0.18;
const leanBack = (v, weight = 1) => v.sub(V(0, HIP_Y, 0)).applyAxisAngle(AX, LEAN * weight).add(V(0, HIP_Y, 0));
function relaxLeg(v, side) {
  if (v.y >= HIP_Y) return;
  const bent = side > 0, knee = V(v.x, 0.5, 0), hip = V(side * 0.08, HIP_Y, 0);
  if (bent) {   // telapak diratakan dulu, baru lutut ditekuk
    const ankle = V(v.x, 0.11, 0);
    v.sub(ankle).applyAxisAngle(AX, 1 * smooth((0.15 - v.y) / 0.07)).add(ankle);
    v.sub(knee).applyAxisAngle(AX, 1.15 * smooth((0.56 - v.y) / 0.12)).add(knee);
  }
  v.sub(hip).applyAxisAngle(AX, bent ? -2.1 : -Math.PI / 2).applyAxisAngle(V(0, 1, 0), side * 0.18).add(hip);
}

// bangun dari tengkurap: dorong dengan tangan, tumpu lutut, lalu berdiri
// pitch: kemiringan badan; l/r: [pinggul, lutut] kaki; wrist: pergelangan; null = mengikuti arah lantai
const GETUP = [
  { at: 0, pitch: 1.57, l: [0, 0], r: [0, 0], wrist: [0.36, 1.36, 0.06] },             // tengkurap, telapak di samping bahu
  { at: 0.14, pitch: 1.57, l: [0, 0], r: [0, 0], wrist: [0.34, 1.3, 0.1] },
  { at: 0.34, pitch: 1.2, l: [-0.25, 0.5], r: [-0.25, 0.5], wrist: [0.25, 1.23, 0.42] },   // mendorong badan
  { at: 0.52, pitch: 1.4, l: [-1.4, 1.57], r: [-1.4, 1.57], wrist: [0.23, 1.36, 0.43] },     // bertumpu di lutut
  { at: 0.74, pitch: 0.4, l: [-1.85, 1.75], r: [-0.4, 1.6], wrist: [0.12, 1.08, 0.42] },   // satu kaki maju
  { at: 0.88, pitch: 0.35, l: [-0.9, 1], r: [-0.3, 0.6], wrist: [0.2, 1.02, 0.2] },
  { at: 1, pitch: 0, l: [0, 0], r: [0, 0], wrist: [0.22, 0.97, 0] },
];
const GETUP_FRAMES = 40;
const mix = (a, b, k) => a.map((n, i) => n + (b[i] - n) * k);

function getUpKey(at) {
  const i = Math.max(1, GETUP.findIndex(key => key.at >= at));
  const a = GETUP[i - 1], b = GETUP[i], k = smooth((at - a.at) / (b.at - a.at));
  const pitch = a.pitch + (b.pitch - a.pitch) * k;
  const down = [0, -Math.cos(pitch), Math.sin(pitch)], ahead = [0, Math.sin(pitch), Math.cos(pitch)];
  return { pitch, legs: [mix(a.l, b.l, k), mix(a.r, b.r, k)], hold: { wrist: mix(a.wrist, b.wrist, k), fingers: ahead, palm: down } };
}

function getUpPose(base, { pitch, legs, hold }) {
  const out = base.clone(), p = out.attributes.position, v = new THREE.Vector3();
  const arms = [-1, 1].map(side => rig(side, hold));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const side = v.x < 0 ? -1 : 1, x = Math.abs(v.x);
    if (x > 0.16 && v.y > 1.27) poseArm(v, x, arms[side > 0 ? 1 : 0]);
    else if (v.y < 0.98) poseLeg(v, ...legs[side > 0 ? 0 : 1], 0);
    bend(v, V(0, 0.94, 0), AX, pitch);   // condongkan seluruh badan dari pinggul
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return out;
}

// step: fase langkah (radian), tanpa nilai = berdiri diam; free: tangan kosong (tidak membawa apa-apa)
function pose(base, sit, step, bite, free) {
  const out = base.clone(), p = out.attributes.position, v = new THREE.Vector3();
  const arms = [-1, 1].map(side => free ? swingArm(side, step) :
    rig(side, bite && side < 0 ? HOLD.bite : !sit ? HOLD.pizza : side < 0 ? HOLD.phone : HOLD.rest));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const side = v.x < 0 ? -1 : 1, x = Math.abs(v.x);
    if (x > 0.16 && v.y > 1.27) {
      poseArm(v, x, arms[side > 0 ? 1 : 0]);
      if (sit) leanBack(v);
    } else if (sit) {
      if (v.y < HIP_Y) relaxLeg(v, side);
      else leanBack(v, smooth((v.y - HIP_Y) / 0.12));
    } else if (v.y < 0.98) {
      if (step !== undefined) poseLeg(v, ...gait(step + (side > 0 ? 0 : Math.PI)));
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  out.computeVertexNormals();
  return out;
}

// pose janggal untuk adegan mengintip: kepala patah ke samping, badan bungkuk, lengan kepanjangan terjuntai
const NECK = V(0, 1.5, -0.03), WAIST = V(0, 0.98, -0.03), HEAD_TILT = 0.7, HUNCH = 0.22, STRETCH = 1.35;
const AZ = V(0, 0, 1);
const bend = (v, pivot, axis, angle) => v.sub(pivot).applyAxisAngle(axis, angle).add(pivot);
function creepPose(base) {
  const out = base.clone(), p = out.attributes.position, v = new THREE.Vector3();
  const arms = [-1, 1].map(side => ({
    S: V(side * 0.17, 1.44, -0.04),
    q: aim(side, side < 0 ? V(-0.75, -0.7, 0.2) : V(0.2, -1, 0.1), V(-side, 0, 0))
  }));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const side = v.x < 0 ? -1 : 1, x = Math.abs(v.x), y = v.y;
    if (x > 0.16 && y > 1.27) {
      const { S, q } = arms[side > 0 ? 1 : 0];
      const hang = v.clone().sub(S);
      hang.x *= STRETCH;
      v.lerp(hang.applyQuaternion(q).add(S), smooth((x - 0.16) / 0.1));
    } else if (y > 1.48) bend(v, NECK, AZ, HEAD_TILT * smooth((y - 1.48) / 0.08));
    if (y > 0.98) bend(v, WAIST, AX, HUNCH * smooth((y - 0.98) / 0.2));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  out.computeVertexNormals();
  return out;
}

// sepasang mata menyala, mengikuti posisi kepala pada pose janggal
function glowingEyes() {
  const core = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, toneMapped: false });
  const halo = new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.35,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false });
  const eyes = new THREE.Group();
  for (const side of [-1, 1]) {
    const at = V(side * 0.035, 1.66, 0.12);
    bend(at, NECK, AZ, HEAD_TILT);
    bend(at, WAIST, AX, HUNCH);
    for (const [radius, material] of [[0.014, core], [0.035, halo]]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(radius, 8, 6), material);
      eye.position.copy(at);
      eye.userData.keepMaterial = true;   // tidak ikut dihitamkan oleh silhouette()
      eyes.add(eye);
    }
  }
  eyes.visible = false;
  return eyes;
}

const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);

export async function createFriend() {
  const loader = new GLTFLoader();
  const [npc, pie] = await Promise.all([loader.loadAsync('friend.glb'), loader.loadAsync('pizza.glb')]);
  npc.scene.updateMatrixWorld(true);
  const parts = [];
  npc.scene.traverse(o => { if (o.isMesh) parts.push([o.geometry.clone().applyMatrix4(o.matrixWorld), o.material]); });
  const all = new THREE.Box3();
  parts.forEach(([g]) => { g.computeBoundingBox(); all.union(g.boundingBox); });
  const c = all.getCenter(new THREE.Vector3());
  parts.forEach(([g]) => g.translate(-c.x, -all.min.y, -c.z));

  const friend = new THREE.Group(), meshes = parts.map(([g, m]) => new THREE.Mesh(g, m));
  friend.add(...meshes);
  friend.scale.setScalar(SCALE);

  // pizza: model diperkecil ke lebar 2.4 unit dunia
  const pizza = new THREE.Group();
  const size = new THREE.Box3().setFromObject(pie.scene).getSize(new THREE.Vector3());
  pie.scene.scale.multiplyScalar(2.4 / size.x);
  const at = new THREE.Box3().setFromObject(pie.scene).getCenter(new THREE.Vector3());
  pie.scene.position.sub(at);
  pizza.add(pie.scene);

  const phone = box(0.09, 0.15, 0.015, new THREE.MeshBasicMaterial({ color: 0x8fb7ff }));
  phone.position.set(0, 1.15, 0.27);
  phone.rotation.x = -0.5;
  phone.visible = false;
  friend.add(phone);

  const eyes = glowingEyes();
  friend.add(eyes);

  // frame jalan dipanggang sekali: ganti geometri saja, patah-patah ala PS1
  // dua set: membawa pizza (false) dan tangan kosong (true)
  const [stand, relaxed] = [false, true].map(free => parts.map(([g]) => pose(g, false, undefined, false, free)));
  meshes.forEach((m, i) => { m.geometry = stand[i]; });
  const [carrying, swinging] = [false, true].map(free => Array.from({ length: WALK_FRAMES }, (_, f) => {
    const set = parts.map(([g]) => pose(g, false, f / WALK_FRAMES * Math.PI * 2, false, free));
    // telapak terendah selalu menyentuh lantai: naik-turun badan muncul dengan sendirinya
    const floor = Math.min(...set.map(g => { g.computeBoundingBox(); return g.boundingBox.min.y; }));
    set.forEach(g => g.translate(0, -floor, 0));
    return { set, bob: -floor };
  }));
  let bob = 0, getting, sitting, biting, creeping;
  const use = (set, y = 0) => { bob = y; eyes.visible = false; meshes.forEach((m, i) => { m.geometry = set[i]; }); };
  friend.stand = free => { use(free ? relaxed : stand); phone.visible = false; };
  friend.creep = () => { use(creeping ??= parts.map(([g]) => creepPose(g))); eyes.visible = true; phone.visible = false; };
  // k: 0 = tengkurap, 1 = berdiri
  friend.getUp = k => {
    getting ??= Array.from({ length: GETUP_FRAMES }, (_, f) => {
      const key = getUpKey(f / (GETUP_FRAMES - 1));
      const set = parts.map(([g]) => getUpPose(g, key));
      const floor = Math.min(...set.map(g => { g.computeBoundingBox(); return g.boundingBox.min.y; }));
      set.forEach(g => { g.translate(0, -floor, 0); g.computeVertexNormals(); g.computeBoundingSphere(); });
      return set;
    });
    use(getting[Math.round(Math.min(1, Math.max(0, k)) * (GETUP_FRAMES - 1))]);
    phone.visible = false;
  };
  friend.walk = (phase, free) => {
    const frames = free ? swinging : carrying;
    const f = frames[Math.floor(phase / (Math.PI * 2) * WALK_FRAMES) % WALK_FRAMES];
    use(f.set, f.bob);
  };
  friend.sit = (holdPhone = true) => { leanBack(phone.position.set(0, 1.15, 0.27)); use(sitting ??= parts.map(([g]) => pose(g, true))); phone.visible = holdPhone; };
  friend.bite = () => { use(biting ??= parts.map(([g]) => pose(g, true, undefined, true))); phone.visible = false; };
  friend.lean = leanBack;   // untuk benda di tangan saat duduk
  // pizza ikut posisi, arah, kemiringan, dan ayunan badan Raka
  friend.carry = () => {
    friend.updateMatrixWorld();
    friend.localToWorld(pizza.position.copy(PIZZA_AT).setY(PIZZA_AT.y + bob));
    pizza.quaternion.copy(friend.quaternion);
  };
  // siluet hitam penuh (badan + pizza); material asli dikembalikan saat dimatikan
  const black = new THREE.MeshBasicMaterial({ color: 0x000000 });
  friend.silhouette = on => [friend, pizza].forEach(root => root.traverse(o => {
    if (!o.isMesh || o.userData.keepMaterial) return;
    o.userData.material ??= o.material;
    o.material = on ? black : o.userData.material;
  }));
  friend.visible = pizza.visible = false;
  return { friend, pizza };
}
