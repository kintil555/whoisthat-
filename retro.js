// Gaya game jadul: tekstur diperkecil dan dikompres JPEG, lalu difilter nearest.
import * as THREE from 'three';

const MAX = 192, QUALITY = 0.3;

async function crush(image, jpeg) {
  const scale = Math.min(1, MAX / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const g = canvas.getContext('2d');
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (jpeg) {   // artefak blok khas kompresi
    const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', QUALITY));
    const small = await createImageBitmap(blob);
    g.drawImage(small, 0, 0);
    small.close();
  }
  return canvas;
}

export async function retroTextures(root) {
  const textures = new Map();   // tekstur -> boleh JPEG (hanya warna tanpa alpha)
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      for (const [key, value] of Object.entries(m)) {
        if (!value?.isTexture || !value.image?.width) continue;
        const jpeg = key === 'map' && !m.transparent && !m.alphaTest;
        textures.set(value, jpeg && textures.get(value) !== false);
      }
    }
  });
  const done = new Map();   // beberapa tekstur bisa berbagi satu gambar
  for (const [texture, jpeg] of textures) {
    const image = texture.image;
    if (!done.has(image)) done.set(image, await crush(image, jpeg));
    texture.dispose();
    texture.image = done.get(image);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestMipmapNearestFilter;
    texture.anisotropy = 1;
    texture.needsUpdate = true;
  }
}
