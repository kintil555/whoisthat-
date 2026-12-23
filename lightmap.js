// Memuat cahaya hasil bake (lightmap.dat). Jalan di semua perangkat WebGL, tanpa WebGPU.
import * as THREE from 'three';

export async function loadLightmap(url, scene, house) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
  const buffer = await new Response(stream).arrayBuffer();
  const length = new DataView(buffer).getUint32(0, true), start = 4 + length;
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  const view = (Type, ref) => new Type(buffer, start + ref.offset, ref.length);

  // Tekstur WebGL butuh RGBA
  const rgb = view(Uint16Array, header.lightmap), texels = header.width * header.height;
  const rgba = new Uint16Array(texels * 4).fill(THREE.DataUtils.toHalfFloat(1));
  for (let i = 0; i < texels; i++) rgba.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
  const texture = new THREE.DataTexture(rgba, header.width, header.height, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.channel = 1;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const meshes = [];
  house.traverse(o => { if (o.isMesh) meshes.push(o); });
  const baked = new Set(header.meshes.map(entry => meshes[entry.id]));
  if (baked.has(undefined)) throw new Error('lightmap.dat tidak cocok dengan house.glb');
  for (const entry of header.meshes) {
    const original = meshes[entry.id];
    const geometry = new THREE.BufferGeometry();
    for (const [name, ref] of Object.entries(entry.attributes))
      geometry.setAttribute(name, new THREE.BufferAttribute(view(Float32Array, ref), ref.itemSize));
    if (entry.index) geometry.setIndex(new THREE.BufferAttribute(view(Uint32Array, entry.index), 1));
    const material = original.material.clone();
    material.lightMap = texture;
    material.lightMapIntensity = Math.PI;
    scene.add(new THREE.Mesh(geometry, material));
  }
  const probed = meshes.filter(o => o.visible && !baked.has(o));   // diterangi probe
  baked.forEach(o => { o.visible = false; });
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
