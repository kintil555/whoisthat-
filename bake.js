// Alat pembuat lightmap.dat (hanya untuk developer, butuh WebGPU): buka index.html?bake
// Pemain tidak menjalankan ini; game memuat hasilnya lewat lightmap.js.
import * as THREE from 'three';

const q = new URLSearchParams(location.search);   // mis. ?size=1024&samples=128
const SIZE = +q.get('size') || 512, SAMPLES = +q.get('samples') || 512, BOUNCES = 2;
const MAX_TRIS = 1000;                       // di atas ini dipakai probe, bukan lightmap
const OCCLUDERS = /sofa|Cube\.002|Plane\.001|dining table/i;

function lamps(scene) {
  const add = (color, power, x, y, z) => {
    const l = new THREE.PointLight(color, power, 0, 2);
    l.position.set(x, y, z);
    scene.add(l);
  };
  add(0xffb060, 260, 6, 8.6, -38.8);   // lampu meja
  add(0x9fb8ff, 45, 12.25, 5.2, -31.6); // monitor
  add(0xffd9b0, 140, 21, 19, -40);      // lampu plafon redup
  add(0x7a90c8, 420, 24, 17, -15);      // ruang luar
}

export async function bakeLightmap(house, onProgress) {
  if (!navigator.gpu || !(await navigator.gpu.requestAdapter())) throw new Error('WebGPU tidak tersedia');
  const { LightmapBaker } = await import('three-gpu-baker');

  // Salinan sederhana (opaque diffuse) untuk dihitung baker
  const proxy = new THREE.Scene(), baked = new Map();
  let id = -1;   // nomor urut mesh, sama dengan yang dipakai lightmap.js
  lamps(proxy);
  house.traverse(o => {
    if (!o.isMesh) return;
    id++;
    if (!o.visible) return;
    const m = o.material, g = o.geometry;
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (tris > MAX_TRIS || m.transparent || m.transmission > 0 || m.alphaTest > 0) return;
    const src = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'uv']) {
      const a = g.attributes[n];
      if (!a) continue;
      const out = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++)
        for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
      src.setAttribute(n, new THREE.BufferAttribute(out, a.itemSize));
    }
    if (g.index) src.setIndex(g.index.clone());
    src.applyMatrix4(o.matrixWorld);
    const mat = new THREE.MeshStandardMaterial({ color: m.color });
    if (m.map && src.attributes.uv) mat.map = m.map;
    const copy = new THREE.Mesh(src, mat);
    baked.set(copy.uuid, { id, o });
    baked.set(src.uuid, { id, o });
    proxy.add(copy);
  });
  // Kotak penghalang agar perabot besar tetap menjatuhkan bayangan
  for (const node of house.children) {
    if (!OCCLUDERS.test(node.userData.name || node.name)) continue;
    const box = new THREE.Box3().setFromObject(node), s = box.getSize(new THREE.Vector3());
    if (/table/i.test(node.userData.name || node.name)) { box.min.y = box.max.y - 0.4; s.y = 0.4; }
    const b = new THREE.Mesh(new THREE.BoxGeometry(s.x * 0.9, s.y * 0.8, s.z * 0.9),
      new THREE.MeshStandardMaterial({ color: 0x444444 }));
    box.getCenter(b.position);
    proxy.add(b);
  }
  proxy.updateMatrixWorld(true);

  const baker = new LightmapBaker({ backend: 'tsl', width: SIZE, height: SIZE, samples: SAMPLES,
    bounces: BOUNCES, uvMode: 'generate', padding: 3, rayBias: 0.01, maxRadiance: 8 });
  try {
    await baker.prepare(proxy);
    await baker.bake({ onProgress: p => { onProgress(p.fraction); } });
    const result = await baker.getResult({ denoise: 'atrous', padding: true });
    const model = await baker.createModel();
    model.updateMatrixWorld(true);

    // Susun berkas: [panjang header][header JSON][data biner], lalu gzip
    const chunks = [];
    let offset = 0;
    const put = array => {
      const ref = { offset, length: array.length };
      const bytes = new Uint8Array(Math.ceil(array.byteLength / 4) * 4);
      bytes.set(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
      chunks.push(bytes);
      offset += bytes.length;
      return ref;
    };
    const texels = result.width * result.height, stride = result.lightmap.length / texels;
    const half = new Uint16Array(texels * 3);
    for (let i = 0; i < texels; i++)
      for (let k = 0; k < 3; k++)
        half[i * 3 + k] = THREE.DataUtils.toHalfFloat(Math.min(result.lightmap[i * stride + k], 60000));
    const header = { width: result.width, height: result.height, lightmap: put(half), meshes: [] };

    model.traverse(n => {
      const original = n.isMesh && baked.get(n.name.split(':')[0]);
      if (!original) return;
      const g = n.geometry.clone().applyMatrix4(n.matrixWorld);
      const entry = { id: original.id, attributes: {} };
      for (const [name, a] of Object.entries(g.attributes)) {
        const data = new Float32Array(a.count * a.itemSize);
        for (let i = 0; i < a.count; i++)
          for (let k = 0; k < a.itemSize; k++) data[i * a.itemSize + k] = a.getComponent(i, k);
        entry.attributes[name] = { ...put(data), itemSize: a.itemSize };
      }
      if (g.index) entry.index = put(new Uint32Array(g.index.array));
      header.meshes.push(entry);
    });
    if (header.meshes.length !== baked.size / 2)
      throw new Error(`Lightmap terpasang ${header.meshes.length}/${baked.size / 2}`);

    const json = new TextEncoder().encode(JSON.stringify(header));
    const head = new Uint8Array(4 + Math.ceil(json.length / 4) * 4).fill(32);
    new DataView(head.buffer).setUint32(0, head.length - 4, true);
    head.set(json, 4);
    const stream = new Blob([head, ...chunks]).stream().pipeThrough(new CompressionStream('gzip'));
    return await new Response(stream).blob();
  } finally {
    await baker.dispose();
  }
}

