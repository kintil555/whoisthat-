// Baked global illumination di browser (WebGPU) memakai three-gpu-baker.
// Permukaan datar rumah diberi lightmap; benda detail diterangi probe dari hasil bake.
import * as THREE from 'three';

const q = new URLSearchParams(location.search);   // mis. ?size=1024&samples=128
const SIZE = +q.get('size') || 512, SAMPLES = +q.get('samples') || 128, BOUNCES = 2;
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

export async function bakeGI(renderer, scene, house, onProgress) {
  if (!navigator.gpu || !(await navigator.gpu.requestAdapter())) throw new Error('WebGPU tidak tersedia');
  const { LightmapBaker } = await import('three-gpu-baker');

  // Salinan sederhana (opaque diffuse) untuk dihitung baker
  const proxy = new THREE.Scene(), baked = new Map(), probed = [];
  lamps(proxy);
  house.traverse(o => {
    if (!o.isMesh || !o.visible) return;
    const m = o.material, g = o.geometry;
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    if (tris > MAX_TRIS || m.transparent || m.transmission > 0 || m.alphaTest > 0) { probed.push(o); return; }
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
    baked.set(copy.uuid, o);
    baked.set(src.uuid, o);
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

    // Hasil baker 3 kanal (RGB); tekstur WebGL butuh RGBA
    const texels = result.width * result.height, stride = result.lightmap.length / texels;
    const half = new Uint16Array(texels * 4).fill(THREE.DataUtils.toHalfFloat(1));
    for (let i = 0; i < texels; i++)
      for (let k = 0; k < 3; k++)
        half[i * 4 + k] = THREE.DataUtils.toHalfFloat(Math.min(result.lightmap[i * stride + k], 60000));
    const tex = new THREE.DataTexture(half, result.width, result.height, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.channel = 1;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;

    let applied = 0;
    model.traverse(n => {
      const original = n.isMesh && baked.get(n.name.split(':')[0]);
      if (!original) return;
      const material = original.material.clone();
      material.lightMap = tex;
      material.lightMapIntensity = Math.PI;
      const mesh = new THREE.Mesh(n.geometry.clone().applyMatrix4(n.matrixWorld), material);
      scene.add(mesh);
      original.visible = false;
      applied++;
    });
    if (applied !== baked.size / 2) throw new Error(`Lightmap terpasang ${applied}/${baked.size / 2}`);
  } finally {
    await baker.dispose();
  }
  return probed;
}

// Light probe: foto kubus dari ruangan yang sudah di-bake
export function probe(renderer, scene, x, y, z) {
  const target = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType });
  const cam = new THREE.CubeCamera(0.5, 200, target);
  cam.position.set(x, y, z);
  cam.update(renderer, scene);
  return target.texture;
}
