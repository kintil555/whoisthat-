// Efek ringan: volumetrik analitik, bloom, grain/vignette, dan debu.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export const OVERSCAN = 1.25;  // margin di luar layar untuk bloom
// Tinggi render internal diatur preset grafik (menu.js); makin kecil makin kotak.

const Grade = {
  defines: { LEVELS: '12.0', OVERSCAN: OVERSCAN.toFixed(3) },
  uniforms: { tDiffuse: { value: null }, t: { value: 0 }, fear: { value: 0 }, glitch: { value: 0 }, dizzy: { value: 0 } },
  vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float t,fear,glitch,dizzy;varying vec2 v;
  float bayer2(vec2 a){a=floor(a);return fract(a.x/2.+a.y*a.y*.75);}
  float bayer4(vec2 a){return bayer2(.5*a)*.25+bayer2(a);}
  void main(){
    vec2 d=v-.5; float r=dot(d,d);
    vec2 u=d/OVERSCAN+.5;                             // potong margin overscan
    float step_=floor(t*24.);
    #define NOISE(p) fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453)
    float line=floor(v.y*240.);
    float bandY=fract(-t*.45);                                        // pita tracking merayap
    float band=smoothstep(.09,0.,abs(v.y-bandY));
    float head=smoothstep(.07,0.,v.y);                                // noise head-switching di bawah
    u.x+=glitch*((NOISE(vec2(line,step_))-.5)*.004+sin(v.y*9.+t*7.)*.003
      +band*(.018+(NOISE(vec2(line,step_+3.))-.5)*.02)+head*(.04+(NOISE(vec2(line,step_+7.))-.5)*.05));
    u+=dizzy*vec2(sin(v.y*7.+t*2.1),cos(v.x*6.+t*1.7))*.008;           // bergelombang
    vec2 o=d*r*(.008+fear*.05)+vec2(glitch*.006,0.);
    vec2 o=d*r*(.008+fear*.05)+vec2(glitch*.018,0.);                       // aberasi kromatik di tepi
    vec3 c=vec3(texture2D(tDiffuse,u+o).r,texture2D(tDiffuse,u).g,texture2D(tDiffuse,u-o).b);
    vec2 g=dizzy*vec2(cos(t*1.9),sin(t*1.3))*.025;                    // pandangan ganda
    c=mix(c,(texture2D(tDiffuse,u+g).rgb+texture2D(tDiffuse,u-g).rgb)*.5,min(dizzy,1.)*.6);
    vec3 bleed=(texture2D(tDiffuse,u-vec2(.008,0.)).rgb+texture2D(tDiffuse,u-vec2(.018,0.)).rgb)*.5;
    float y0=dot(c,vec3(.299,.587,.114));
    c=mix(c,vec3(y0)+(bleed-dot(bleed,vec3(.299,.587,.114)))*1.2,glitch*.8);   // warna luber ke kanan
    float snow=step(.93,NOISE(vec2(floor(v.x*90.+NOISE(vec2(line,step_))*9.),line+step_)));
    c+=glitch*snow*(band+head)*.6;
    c*=1.-glitch*.14*step(.5,fract(v.y*120.));                        // scanline
    float l=dot(c,vec3(.2126,.7152,.0722));
    c=mix(vec3(l),c,.82);                             // warna diredam
    c*=mix(vec3(.9,.98,1.12),vec3(1.06,1.,.92),smoothstep(.05,.6,l)); // bayangan dingin, terang hangat
    c*=1.-smoothstep(.1,.6,r)*(.75+fear*.2);          // vignette
    c+=(fract(sin(dot(v+fract(t),vec2(12.9898,78.233)))*43758.5453)-.5)*.01; // grain
    c=pow(max(c,0.),vec3(.7));                        // beri bayangan lebih banyak tingkat
    c=floor(c*LEVELS+mix(.5,bayer4(gl_FragCoord.xy),.45))/LEVELS; // posterize, dithering tipis
    c=pow(c,vec3(1./.7));
    gl_FragColor=vec4(c,1.);
  }`
};

// Volumetrik analitik (in-scattering lampu titik, cara Miles Macklin): integral sepanjang
// sinar pandang, dipotong di kedalaman scene sehingga menyatu lembut dengan dinding dan perabot.
const LIGHTS = [ // posisi, warna, kekuatan, radius
  // cincin plafon: empat titik mengikuti cincinnya, jadi pendar tetap ada walau hanya terlihat sebagian
  ...[[4.2, 0], [-4.2, 0], [0, 4.2], [0, -4.2]].map(([x, z]) => [[20.8 + x, 17, -40.1 + z], 0xffd9b0, 0.028, 11]),
  [[5.8, 6.9, -38.8], 0xffa050, 0.11, 9],    // lampu meja
  [[12.25, 5.2, -32.4], 0x8fa8ff, 0.035, 6], // monitor
  [[24, 16, -16], 0x8fa8d8, 0.07, 14]        // luar
];
const Volume = {
  defines: { COUNT: LIGHTS.length },
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null },
    invProjection: { value: new THREE.Matrix4() }, world: { value: new THREE.Matrix4() },
    lightPos: { value: LIGHTS.map(l => new THREE.Vector3(...l[0])) },
    lightColor: { value: LIGHTS.map(l => new THREE.Color(l[1]).multiplyScalar(l[2])) },
    radius: { value: LIGHTS.map(l => l[3]) },
    glow: { value: 1 }
  },
  vertexShader: Grade.vertexShader,
  fragmentShader: `uniform sampler2D tDiffuse,tDepth;uniform mat4 invProjection,world;
  uniform vec3 lightPos[COUNT],lightColor[COUNT];uniform float radius[COUNT],glow;varying vec2 v;
  void main(){
    vec3 c=texture2D(tDiffuse,v).rgb;
    // Piksel NaN/Inf akan disebar bloom hingga layar hitam total: buang dulu.
    c=any(isnan(c))||any(isinf(c))?vec3(0.):clamp(c,0.,30.);
    vec4 p=invProjection*vec4(vec3(v,texture2D(tDepth,v).r)*2.-1.,1.);
    p.xyz/=p.w;
    float dist=length(p.xyz);
    vec3 ro=world[3].xyz, rd=normalize(mat3(world)*p.xyz);
    for(int i=0;i<COUNT;i++){
      vec3 q=ro-lightPos[i];
      float b=dot(q,rd), h2=dot(q,q)-b*b, r2=radius[i]*radius[i];
      if(h2>=r2) continue;
      float half_=sqrt(r2-h2), t0=max(-b-half_,0.), t1=min(-b+half_,dist);
      if(t1<=t0) continue;
      float h=sqrt(h2+.8);
      // 1/d^2 dikurangi 1/r^2 agar pendar habis mulus di tepi radius
      float s=(atan((t1+b)/h)-atan((t0+b)/h))/h-(t1-t0)/(r2+.8);
      c+=lightColor[i]*max(s,0.)*glow;
    }
    gl_FragColor=vec4(c,1.);
  }`
};

class VolumePass extends ShaderPass {
  constructor(camera) {
    super(Volume);
    this.camera = camera;
    this.material.depthTest = this.material.depthWrite = false;
  }
  render(renderer, writeBuffer, readBuffer, ...rest) {
    this.uniforms.tDepth.value = readBuffer.depthTexture;
    this.uniforms.invProjection.value.copy(this.camera.projectionMatrixInverse);
    this.uniforms.world.value.copy(this.camera.matrixWorld);
    super.render(renderer, writeBuffer, readBuffer, ...rest);
  }
}

export function createFX(renderer, scene, camera) {
  const target = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1) });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.4, 0.9);
  const grade = new ShaderPass(Grade);
  const main = new RenderPass(scene, camera);
  composer.addPass(main);
  const volume = new VolumePass(camera);
  composer.addPass(volume);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  composer.addPass(grade);
  let preset = { pixel: 300, sharp: 720, bloom: true, volume: true }, sharp = false, indoor = true;
  const resize = () => {
    const ratio = Math.min(1, (sharp ? preset.sharp : preset.pixel) / Math.min(innerWidth, innerHeight));
    // Di komputer resolusinya naik: efek berat dimatikan kecuali di preset Tinggi
    const effects = !sharp || preset.sharpEffects;
    bloom.enabled = preset.bloom && effects;
    // pass ini juga membuang NaN/Inf, jadi wajib aktif selama bloom aktif (juga di koridor)
    volume.enabled = bloom.enabled || (preset.volume && effects && indoor);
    volume.uniforms.glow.value = preset.volume && indoor ? 1 : 0;
    renderer.setPixelRatio(ratio);
    renderer.setSize(innerWidth, innerHeight);
    composer.setPixelRatio(ratio);
    composer.setSize(Math.round(innerWidth * OVERSCAN), Math.round(innerHeight * OVERSCAN));
  };
  return {
    resize,
    // pindah lokasi: volumetrik hanya berlaku untuk lampu kamar
    setScene(next) { main.scene = next; indoor = false; resize(); },
    setSharp(value) { sharp = value; resize(); },
    setQuality(value) { preset = value; resize(); },
    render(t, fear, glitch = 0, dizzy = 0) {
      grade.uniforms.glitch.value = glitch;
      grade.uniforms.dizzy.value = dizzy;
      grade.uniforms.t.value = t;
      grade.uniforms.fear.value = fear;
      composer.render();
    }
  };
}

export function createAtmosphere(scene) {
  const COUNT = 300, points = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++)
    points.set([2 + Math.random() * 34, Math.random() * 16, -54 + Math.random() * 28], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(points, 3));
  // Debu bulat bertepi lembut, memudar bila dekat kamera (tanpa kotak-kotak)
  const dust = new THREE.Points(geo, new THREE.ShaderMaterial({
    vertexShader: `varying float a;
    void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;
      gl_PointSize=clamp(36./-p.z,1.,4.);a=smoothstep(3.,9.,-p.z);}`,
    fragmentShader: `varying float a;
    void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(.5,.4,.26),a*smoothstep(.5,.1,d)*.35);}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  const group = new THREE.Group();
  group.add(dust);
  scene.add(group);
  return { group, update(t) { dust.position.set(Math.sin(t * 0.13) * 0.6, Math.sin(t * 0.21) * 0.4, Math.cos(t * 0.11) * 0.6); } };
}
