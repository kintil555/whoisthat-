// Setelah ketukan: Jason membuka pintu, melihat sosok di kejauhan, menutup pintu, lalu cerita ke Raka
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const EYE = 9, OPEN_ANGLE = -1.75, PEEK_TIME = 1.5;
const AT_DOOR = V(24.2, EYE, -32);
const FIGURE = V(24.3, 0, -14), FIGURE_W = 4.6, FIGURE_H = 8.4;   // di luar pintu, di kejauhan
const RAKA_NEAR = V(17, EYE, -45.5), RAKA_REACH = 9.5;
const DOOR_YAW = Math.PI;

export function createAftermath({ scene, friend, door, pos, tone, audio, say, talking, nearDoor, done }) {
  // Gambar dipotong ke area sosoknya saja (sisanya transparan)
  const map = new THREE.TextureLoader().load('window_peek.png');
  map.colorSpace = THREE.SRGBColorSpace;
  map.offset.set(0.35, 0);
  map.repeat.set(0.325, 0.595);
  const figure = new THREE.Mesh(new THREE.PlaneGeometry(FIGURE_W, FIGURE_H),
    new THREE.MeshBasicMaterial({ map, transparent: true, fog: false, toneMapped: false }));
  figure.position.set(FIGURE.x, FIGURE.y + FIGURE_H / 2, FIGURE.z);
  figure.rotation.y = Math.PI;   // menghadap ke kamar
  figure.visible = false;
  scene.add(figure);

  const clip = fetch('peek.mp3').then(r => r.arrayBuffer());
  let sound;
  const loadSound = () => sound ??= clip.then(data => audio().decodeAudioData(data));
  function sting() {
    loadSound().then(buffer => {
      const ac = audio(), node = ac.createBufferSource();
      node.buffer = buffer;
      node.connect(ac.destination);
      node.start();
    }).catch(e => console.warn('Suara sosok gagal diputar:', e));
  }

  const look = { yaw: DOOR_YAW, pitch: 0 };
  let phase = 'off', t = 0, doorTarget = 0;
  const next = name => { phase = name; t = 0; };

  // fase saat kamera & langkah dikendalikan cerita
  const CINEMATIC = ['opening', 'ask', 'answer', 'back', 'peek', 'talk'];
  const locked = () => CINEMATIC.includes(phase);
  const prompt = () => phase === 'suggest' && nearDoor() ? 'Buka pintu (E)'
    : phase === 'close' && nearDoor() ? 'Tutup pintu (E)' : null;

  function start() {
    doorTarget = 0;
    loadSound().catch(() => {});
    say('Raka|Buka aja deh. Paling bocah kamar sebelah yang iseng.', 'Jason|…Iya, kali.');
    next('suggest');
  }

  function interact(yaw, pitch) {
    const action = prompt();
    if (!action) return;
    if (phase === 'suggest') {
      look.yaw = yaw;
      look.pitch = pitch;
      doorTarget = OPEN_ANGLE;
      tone(220, 1.6, 0.15, 0, 'sawtooth');   // derit
      say();
      next('opening');
    } else {
      doorTarget = 0;
      tone(75, 0.35, 0.6, 0.35);   // pintu menutup
      say();
      next('shut');
    }
  }

  // putar kamera halus ke sebuah titik
  function watch(x, y, z, dt) {
    const k = Math.min(1, dt * 4), dx = x - pos.x, dz = z - pos.z;
    const yaw = Math.atan2(-dx, -dz);
    look.yaw += Math.atan2(Math.sin(yaw - look.yaw), Math.cos(yaw - look.yaw)) * k;
    look.pitch += (Math.atan2(y - EYE, Math.hypot(dx, dz)) - look.pitch) * k;
  }
  const watchDoor = dt => watch(FIGURE.x, 7, FIGURE.z, dt);
  const watchRaka = dt => watch(friend.position.x, friend.position.y + 6, friend.position.z, dt);

  // Mengembalikan arah pandang saat adegan mengunci kamera, atau null saat pemain bebas
  function update(dt, yaw, pitch) {
    if (phase === 'off') return null;
    t += dt;
    door.rotation.y += (doorTarget - door.rotation.y) * Math.min(1, dt * (doorTarget ? 1.6 : 6));
    if (phase === 'opening') {
      pos.lerp(AT_DOOR, Math.min(1, dt * 3));
      watchDoor(dt);
      if (t > 2.6) { say('Raka|Gimana? Gak ada bocah?'); next('ask'); }
    } else if (phase === 'ask') {
      watchRaka(dt);
      if (t > 0.8 && !talking()) { say('Jason|Gak ada.'); next('answer'); }
    } else if (phase === 'answer') {
      watchRaka(dt);
      if (!talking()) { say('Jason|Ya udah, kututup aja.'); next('back'); }
    } else if (phase === 'back') {
      watchDoor(dt);
      if (t > 1 && !talking()) { figure.visible = true; sting(); next('peek'); }
    } else if (phase === 'peek') {
      watchDoor(dt);
      if (t >= PEEK_TIME) {
        figure.visible = false;
        say('Jason|…!', 'Jason|Tutup. Tutup pintunya sekarang.');
        look.yaw = DOOR_YAW;
        next('close');
        return { yaw: look.yaw, pitch: look.pitch };
      }
    } else if (phase === 'shut') {
      if (t > 0.8) { door.rotation.y = 0; say('Jason|Aku harus kasih tahu Raka.'); next('toRaka'); }
    } else if (phase === 'toRaka') {
      if (Math.hypot(pos.x - RAKA_NEAR.x, pos.z - RAKA_NEAR.z) < RAKA_REACH) {
        look.yaw = yaw;
        look.pitch = pitch;
        say(
          'Jason|Rak… tadi aku lihat sesuatu.',
          'Raka|Hah? Lihat apa?',
          'Jason|Ada yang berdiri jauh di depan pintu. Mukanya putih pucat.',
          'Jason|Matanya melotot, ngeliatin aku terus.',
          'Raka|Halah. Kamu kurang tidur kali.',
          'Jason|Aku serius, Rak.',
          'Raka|Gantian mau ngerjain aku, ya? Nggak mempan.',
          'Jason|…Aku tahu apa yang aku lihat.'
        );
        next('talk');
      }
    } else if (phase === 'talk') {
      watchRaka(dt);
      if (!talking()) { next('off'); done(); }
    }
    return locked() ? look : null;
  }

  return { start, update, interact, prompt, locked };
}
