// Efek ringan: bloom, grain/vignette, cahaya volumetrik palsu (kerucut aditif) dan debu.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const Grade = {
  uniforms: { tDiffuse: { value: null }, t: { value: 0 }, fear: { value: 0 } },
  vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float t,fear;varying vec2 v;
  void main(){
    vec2 d=v-.5; float r=dot(d,d);
    vec2 o=d*r*(.008+fear*.05);                       // aberasi kromatik di tepi
    vec3 c=vec3(texture2D(tDiffuse,v+o).r,texture2D(tDiffuse,v).g,texture2D(tDiffuse,v-o).b);
    float l=dot(c,vec3(.2126,.7152,.0722));
    c=mix(vec3(l),c,.82);                             // warna diredam
    c*=mix(vec3(.9,.98,1.12),vec3(1.06,1.,.92),smoothstep(.05,.6,l)); // bayangan dingin, terang hangat
    c*=1.-smoothstep(.1,.6,r)*(.75+fear*.2);          // vignette
    c+=(fract(sin(dot(v+fract(t),vec2(12.9898,78.233)))*43758.5453)-.5)*.045; // grain
    gl_FragColor=vec4(c,1.);
  }`
};

// Satu piksel NaN/Inf (material glossy) akan disebar bloom hingga layar hitam total: buang dulu.
const Sanitize = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: Grade.vertexShader,
  fragmentShader: `uniform sampler2D tDiffuse;varying vec2 v;
  void main(){
    vec3 c=texture2D(tDiffuse,v).rgb;
    gl_FragColor=vec4(any(isnan(c))||any(isinf(c))?vec3(0.):clamp(c,0.,30.),1.);
  }`
};

export function createFX(renderer, scene, camera) {
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.4, 0.9);
  const grade = new ShaderPass(Grade);
  composer.addPass(new RenderPass(scene, camera));
  const sanitize = new ShaderPass(Sanitize);
  composer.addPass(sanitize);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(grade);
  let high = true;
  const resize = () => {
    const ratio = Math.min(devicePixelRatio, high ? 1.5 : 1);
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight);
    composer.setPixelRatio(ratio);
    composer.setSize(innerWidth, innerHeight);
  };
  return {
    resize,
    get high() { return high; },
    setQuality(value) { high = value; bloom.enabled = sanitize.enabled = value; resize(); },
    render(t, fear) {
      grade.uniforms.t.value = t;
      grade.uniforms.fear.value = fear;
      composer.render();
    }
  };
}

// Berkas cahaya: kerucut terbuka yang memudar di ujung dan tepinya. Tanpa raymarching.
function beam(color, strength, from, to, r0, r1) {
  const dir = to.clone().sub(from), length = dir.length();
  const geo = new THREE.CylinderGeometry(r0, r1, length, 32, 1, true);
  const mat = new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(color) }, strength: { value: strength } },
    vertexShader: `varying vec2 v;varying vec3 n,e;
    void main(){v=uv;n=normalize(normalMatrix*normal);vec4 p=modelViewMatrix*vec4(position,1.);e=-p.xyz;gl_Position=projectionMatrix*p;}`,
    fragmentShader: `uniform vec3 color;uniform float strength;varying vec2 v;varying vec3 n,e;
    void main(){
      float edge=pow(abs(dot(normalize(n),normalize(e))),2.5);
      float fade=pow(v.y,1.6)*smoothstep(0.,.25,v.y);
      float near=smoothstep(.5,6.,length(e));
      gl_FragColor=vec4(color*strength*edge*fade*near,1.);
    }`,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
  return mesh;
}

export function createAtmosphere(scene) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const group = new THREE.Group();
  group.add(
    beam(0xffd9b0, 0.14, V(20.8, 18, -40.1), V(20.8, 0, -40.1), 3.2, 8),     // lampu plafon
    beam(0xffa050, 0.24, V(5.8, 6.4, -38.8), V(5.8, 3.9, -38.8), 0.9, 2.4),  // lampu meja ke bawah
    beam(0xffa050, 0.16, V(5.8, 7.5, -38.8), V(5.8, 12, -38.8), 0.8, 2.6),   // lampu meja ke atas
    beam(0x7d96d8, 0.18, V(38, 7, -41.5), V(26, 0.2, -38), 1.6, 4.5),        // celah pintu
    beam(0x8fa8d8, 0.14, V(24, 19, -15), V(25, 0, -20), 1, 9)                // luar (CCTV)
  );
  const COUNT = 350, points = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++)
    points.set([2 + Math.random() * 34, Math.random() * 16, -54 + Math.random() * 28], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(points, 3));
  const dust = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xbfa98a, size: 0.045, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  group.add(dust);
  scene.add(group);
  return { group, update(t) { dust.position.set(Math.sin(t * 0.13) * 0.6, Math.sin(t * 0.21) * 0.4, Math.cos(t * 0.11) * 0.6); } };
}
