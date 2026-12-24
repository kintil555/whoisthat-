// Keluar kamar, pindah ke koridor apartemen, lalu mengetuk pintu tetangga
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { playSound } from './sounds.js';
import { retroTextures, jitter } from './retro.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const OPEN_ANGLE = -1.75, FADE = 1.2, FLOOR = 1, EYE = 9;
const NEIGHBOR_DOOR = V(-49, 8, 72.6);

// koridor apartemen: scene terpisah supaya lampu dan benda kamar tidak ikut
async function loadOutside() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020204);
  scene.fog = new THREE.Fog(0x020204, 40, 170);
  scene.add(new THREE.HemisphereLight(0x6a7ca8, 0x1a120c, 0.9));
  for (const [x, z, power] of [[-79, 0, 30], [-25, 0, 30], [30, 0, 30], [84, 0, 30], [-49, 50, 22], [41, 50, 22]]) {
    const lamp = new THREE.PointLight(0xffd2a0, power, 60, 1);
    lamp.position.set(x, 20, z);
    scene.add(lamp);
  }
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('apart.glb');
  await retroTextures(gltf.scene).catch(e => console.warn('Tekstur retro dilewati:', e));
  scene.add(gltf.scene);
  jitter(scene);
  return scene;
}

export async function createLeave({ friend, door, pos, audio, say, talking, knock, fadeEl, enterOutside, done }) {
  const outside = await loadOutside();
  const look = { yaw: 0, pitch: 0, snap: false };
  let script = null, swing = 0, gaze = null, dt = 0;
  const walkers = [];

  const fade = value => { fadeEl.style.opacity = Math.min(1, Math.max(0, value)); };
  function* wait(time) { for (let t = 0; t < time; t += dt) yield; }
  function* fadeTo(to) {
    const from = Number(fadeEl.style.opacity) || 0;
    for (let t = 0; t < FADE; t += dt) { fade(from + (to - from) * t / FADE); yield; }
    fade(to);
  }
  function* speak(...pages) { say(...pages); while (talking()) yield; }

  // jalan mengikuti titik-titik; Raka memakai animasi langkah, Jason cukup posisi (bob dari game.js)
  function walkTo(who, path, speed) {
    const at = who === friend ? friend.position : pos;
    walkers.push({ who, at, path: path.map(([x, z]) => V(x, at.y, z)), speed, stride: 0 });
  }
  function moveWalkers() {
    for (let i = walkers.length - 1; i >= 0; i--) {
      const w = walkers[i], to = w.path[0], left = w.at.distanceTo(to), step = w.speed * dt;
      if (w.who === friend) {
        const before = w.stride;
        w.stride += step * Math.PI * 2 / 8.4;
        friend.walk(w.stride);
        friend.rotation.y = Math.atan2(to.x - w.at.x, to.z - w.at.z);
        if (Math.floor(w.stride / Math.PI) !== Math.floor(before / Math.PI)) playSound(audio(), 'walk');
      }
      if (left > step) { w.at.lerp(to, step / left); continue; }
      w.at.copy(to);
      w.path.shift();
      if (!w.path.length) {
        walkers.splice(i, 1);
        if (w.who === friend) friend.stand();
      }
    }
  }
  const face = point => { friend.rotation.y = Math.atan2(point.x - friend.position.x, point.z - friend.position.z); };
  function place(raka, jason, target) {
    walkers.length = 0;
    friend.stand();
    friend.position.set(raka[0], FLOOR, raka[1]);
    pos.set(jason[0], FLOOR + EYE, jason[1]);
    gaze = target;
    look.yaw = Math.atan2(jason[0] - target.x, jason[1] - target.z);
    look.pitch = 0;
    look.snap = true;
  }
  const rakaHead = () => V(friend.position.x, friend.position.y + 7, friend.position.z);

  function* story() {
    yield* speak('Raka|Ya udah, ayo kita cek bareng.', 'Jason|…Oke.');

    // keluar kamar: Raka turun dari kasur dan jalan duluan, Jason menyusul
    friend.stand();
    friend.position.set(16, 0, -40.8);
    gaze = rakaHead;
    walkTo(friend, [[20, -38], [23, -33], [24.3, -29], [24.3, -15]], 7);
    yield* wait(0.9);
    walkTo(pos, [[23.5, -37], [24.2, -31]], 6);
    swing = OPEN_ANGLE;
    playSound(audio(), 'door');
    while (walkers.length) yield;
    walkTo(pos, [[24.2, -21]], 5);
    yield* wait(0.8);
    yield* fadeTo(1);

    // koridor apartemen
    enterOutside(outside);
    swing = 0;
    door.rotation.y = 0;
    place([35, 5], [43, 11], V(35, 8, 5));
    gaze = rakaHead;
    face(pos);
    yield* fadeTo(0);
    yield* speak(
      'Raka|Jas, sekalian cek tetangga sebelah, yuk.',
      'Raka|Dari kemarin memang aneh.',
      'Jason|Iya. Aku juga pernah dengar suara kayak ritual dari sana.'
    );
    walkTo(friend, [[8, 5]], 8);
    walkTo(pos, [[17, 9]], 8);
    yield* wait(1.8);
    yield* fadeTo(1);

    // depan pintu tetangga
    place([-50.5, 65], [-44, 59], NEIGHBOR_DOOR);
    face(NEIGHBOR_DOOR);
    yield* fadeTo(0);
    yield* speak('Raka|Permisi…');
    knock(3, 0.8);
    yield* speak('Tok. Tok. Tok.');
    yield* wait(1.5);
    playSound(audio(), 'ritual');
    yield* wait(2.6);
    yield* speak('Jason|…Rak. Kamu dengar itu?');
    yield* fadeTo(1);
    done();
  }

  function start() {
    swing = door.rotation.y;
    script = story();
  }
  function update(delta) {
    dt = delta;
    look.snap = false;
    moveWalkers();
    door.rotation.y += (swing - door.rotation.y) * Math.min(1, dt * 2);
    if (script?.next().done) script = null;
    const target = typeof gaze === 'function' ? gaze() : gaze;
    if (target && !look.snap) {
      const k = Math.min(1, dt * 4), dx = target.x - pos.x, dz = target.z - pos.z;
      const yaw = Math.atan2(-dx, -dz);
      look.yaw += Math.atan2(Math.sin(yaw - look.yaw), Math.cos(yaw - look.yaw)) * k;
      look.pitch += (Math.atan2(target.y - pos.y, Math.hypot(dx, dz)) - look.pitch) * k;
    }
    return look;
  }

  return { start, update };
}
