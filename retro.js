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

// Vertex "goyang" ala konsol PS1: posisi di layar dibulatkan ke grid kasar,
// sehingga tepi face bergeser sedikit setiap kamera bergerak.
export const snap = { value: new THREE.Vector2(160, 100) };   // setengah resolusi grid
export const SNAP_GLSL = `if(gl_Position.w>0.)
  gl_Position.xy=floor(gl_Position.xy/gl_Position.w*snapGrid+.5)/snapGrid*gl_Position.w;`;

export function jitter(root) {
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of [].concat(o.material)) {
      if (m.isShaderMaterial || m.userData.jitter) continue;
      m.userData.jitter = true;
      m.onBeforeCompile = shader => {
        shader.uniforms.snapGrid = snap;
        shader.vertexShader = 'uniform vec2 snapGrid;\n' +
          shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n' + SNAP_GLSL);
      };
      m.customProgramCacheKey = () => 'ps1';
      m.needsUpdate = true;
    }
  });
}
