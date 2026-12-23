// Teman apartemen: model statis (T-pose) yang dipose ulang per vertex, plus pizza
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const SCALE = 5.2, WALK_FRAMES = 16, X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);

// base: koordinat asli (tinggi ±1.75, menghadap +z, pusat di x=0)
// step: fase langkah (radian), tanpa nilai = berdiri diam
function pose(base, sit, step) {
  const out = base.clone(), p = out.attributes.position, v = new THREE.Vector3();
  const turn = (pivot, axis, a) => v.sub(pivot).applyAxisAngle(axis, a).add(pivot);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const side = Math.sign(v.x), x = Math.abs(v.x);
    if (x > 0.2 && v.y > 1.1) {
      // lengan: turun dari bahu, lalu lengan bawah maju ke depan
      const down = -side * 1.35, shoulder = new THREE.Vector3(side * 0.2, 1.42, 0);
      turn(shoulder, Z, down);
      if (x > 0.48) turn(new THREE.Vector3(side * 0.28, 0, 0).setY(1.15), X, -1.35);
    } else if (sit && v.y < 0.92) turn(new THREE.Vector3(v.x, 0.92, 0), X, -Math.PI / 2);   // kaki selonjor
    else if (step !== undefined && v.y < 0.92) {
      // lutut menekuk saat kaki berayun ke depan, lalu seluruh kaki berayun dari pinggul
      const bend = Math.max(0, -side * Math.cos(step)) * 0.9, y = v.y;
      if (y < 0.5) turn(new THREE.Vector3(v.x, 0.5, 0), X, bend * Math.min(1, (0.5 - y) / 0.1));
      turn(new THREE.Vector3(v.x, 0.92, 0), X, side * Math.sin(step) * 0.5 * Math.min(1, (0.92 - y) / 0.15));
    }
    p.setXYZ(i, v.x, v.y, v.z);
  }
  out.computeVertexNormals();
  return out;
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

  const friend = new THREE.Group(), meshes = parts.map(([g, m]) => new THREE.Mesh(pose(g, false), m));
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
  phone.position.set(0, 1.17, 0.3);
  phone.rotation.x = -0.5;
  phone.visible = false;
  friend.add(phone);

  // frame jalan dipanggang sekali: ganti geometri saja, patah-patah ala PS1
  const stand = meshes.map(m => m.geometry);
  const frames = Array.from({ length: WALK_FRAMES }, (_, f) =>
    parts.map(([g]) => pose(g, false, f / WALK_FRAMES * Math.PI * 2)));
  const use = set => meshes.forEach((m, i) => { m.geometry = set[i]; });
  let sitting;
  friend.stand = () => { use(stand); phone.visible = false; };
  friend.walk = phase => use(frames[Math.floor(phase / (Math.PI * 2) * WALK_FRAMES) % WALK_FRAMES]);
  friend.sit = () => { use(sitting ??= parts.map(([g]) => pose(g, true))); phone.visible = true; };
  friend.visible = pizza.visible = false;
  return { friend, pizza };
}
