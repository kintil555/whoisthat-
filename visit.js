// Adegan pintu: hening menegang, Raka mengintip dari samping, menerjang, lalu jalan ke kasur
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const EYE = 9, PEEK_AT = 5.2, HOLD_AT = 6.8, LUNGE_AT = 7.8, LUNGE = 0.22, CLIMB = 1.2, WALK_SPEED = 5.5;
const HIDDEN = V(29.6, 0, -23.5), PEEK = V(27.8, 0, -23.5), FRONT = V(24.3, 0, -28.8);
const PATH = [FRONT, V(23, 0, -33), V(20, 0, -38), V(16, 0, -40.8)];
const BED = V(10, -0.4, -48), PIZZA_BED = V(17, 4.5, -45.5);
const DOLLY_FROM = V(24.2, EYE, -33), DOLLY_TO = V(24.2, EYE, -31.8), FLINCH = V(24.2, EYE, -33.6), ASIDE = V(27.6, EYE, -33.4);

const UPRIGHT = new THREE.Quaternion();

const clamp = x => Math.min(1, Math.max(0, x));
const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const turnTo = (from, to, k) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * clamp(k);

export function createVisit({ friend, pizza, door, pos, tone, audio, say, talking, done }) {
  const fx = { fear: 0, dim: 1, lens: 1, shake: 0 };
  const look = { yaw: Math.PI, pitch: 0 };
  let phase = 'off', t = 0, beat = 0, leg = 0, dist = 0, stride = 0;
  friend.rotation.order = 'YXZ';   // miring dihitung relatif arah hadap
  // cahaya redup di luar pintu supaya siluet Raka terbaca di gelap
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(12, 18), new THREE.MeshBasicMaterial({ color: 0x35415e }));
  glow.position.set(27, 8, -21);
  glow.rotation.y = Math.PI;
  glow.visible = false;
  door.parent.add(glow);
  const silhouette = on => { friend.silhouette(on); glow.visible = on; };

  // nada yang membesar pelan (dengung / gesekan), beda dengan tone() yang langsung memukul
  function swell(freq, to, dur, vol, type = 'sawtooth') {
    const ac = audio(), o = ac.createOscillator(), a = ac.createGain(), s = ac.currentTime;
    o.type = type;
    o.frequency.setValueAtTime(freq, s);
    o.frequency.linearRampToValueAtTime(to, s + dur);
    a.gain.setValueAtTime(0.001, s);
    a.gain.exponentialRampToValueAtTime(vol, s + dur * 0.9);
    a.gain.linearRampToValueAtTime(0, s + dur);
    o.connect(a).connect(ac.destination);
    o.start(s);
    o.stop(s + dur);
  }
  // hentakan kaget: rekaman jumpscare, di-decode sejak adegan mulai supaya siap tepat waktu
  const clip = fetch('jumpscare.mp3').then(r => r.arrayBuffer());
  let sound;
  const loadSound = () => sound ??= clip.then(data => audio().decodeAudioData(data));
  function stinger() {
    loadSound().then(buffer => {
      const ac = audio(), n = ac.createBufferSource();
      n.buffer = buffer;
      n.connect(ac.destination);
      n.start();
    }).catch(e => console.warn('Suara jumpscare gagal diputar:', e));
  }
  const heartbeat = vol => { tone(62, 0.16, vol); tone(52, 0.18, vol * 0.7, 0.17); };
  // kamera Jason mengikuti Raka dengan halus
  function watch(x, y, z, k) {
    const dx = x - pos.x, dz = z - pos.z;
    look.yaw = turnTo(look.yaw, Math.atan2(-dx, -dz), k);
    look.pitch += (THREE.MathUtils.clamp(Math.atan2(y - EYE, Math.hypot(dx, dz)), -0.6, 0.4) - look.pitch) * clamp(k);
  }

  function start() {
    phase = 'scare'; t = 0; beat = 1.2;
    look.yaw = Math.PI; look.pitch = 0;
    pos.copy(DOLLY_FROM);
    loadSound().catch(() => {});
    tone(220, 1.6, 0.15, 0, 'sawtooth');   // derit panjang
  }

  function scare(dt, passed) {
    if (passed(0.9)) say('Jason|…Tidak ada siapa-siapa.');
    if (passed(1)) swell(48, 62, 3.4, 0.14);
    // detak jantung makin cepat, lalu mendadak hening
    if (t > 1.2 && t < 4.4 && (beat -= dt) <= 0) { heartbeat(0.55); beat = 0.95 - (t - 1.2) * 0.16; }
    if (passed(4.4)) say();
    if (passed(PEEK_AT)) {
      friend.stand();
      silhouette(true);   // masih di luar pintu: hitam penuh
      friend.visible = pizza.visible = true;
      friend.position.copy(HIDDEN);
      friend.rotation.set(0, Math.PI, 0);
      swell(880, 1180, HOLD_AT - PEEK_AT, 0.05, 'triangle');   // gesekan biola tipis
    }
    if (passed(HOLD_AT + 0.35)) heartbeat(0.4);
    if (passed(LUNGE_AT)) {
      silhouette(false);   // nongol: warna normal
      stinger();
      say('Raka|DOR!!', 'Raka|Hahaha! Mukamu pucat banget, Jason.', 'Jason|Raka?! Bikin jantungan aja…', 'Raka|Nih, kubawain pizza. Aku numpang nemenin, ya.');
    }

    const tension = smooth((t - 1) / 3.4), hit = t - LUNGE_AT;
    if (hit < 0) {
      pos.lerpVectors(DOLLY_FROM, DOLLY_TO, tension);
      fx.fear = tension * 0.35;
      fx.lens = 1 + tension * 0.12;
      fx.dim = 1 - tension * 0.25 - (t > 3.5 && t < 4.4 && Math.sin(t * 47) > 0.55 ? 0.35 : 0);
      if (t >= PEEK_AT) {
        // meluncur keluar dari balik tembok, kepala duluan
        const k = smooth((t - PEEK_AT) / (HOLD_AT - PEEK_AT));
        friend.position.lerpVectors(HIDDEN, PEEK, k);
        friend.rotation.z = -0.24 * k;
        watch(friend.position.x - 0.8, 7.6, friend.position.z, dt * 2 * k);
        friend.carry();
      }
    } else {
      const k = 1 - (1 - clamp(hit / LUNGE)) ** 3, calm = smooth((hit - 0.5) / 1.5);
      friend.position.lerpVectors(PEEK, FRONT, k);
      friend.rotation.z = -0.24 * (1 - k);
      friend.rotation.x = 0.1 * Math.sin(Math.PI * 0.5 * k) * (1 - calm);
      pos.lerpVectors(DOLLY_TO, FLINCH, k);
      fx.fear = Math.max(0, 1 - hit * 0.8);
      fx.lens = 1 + 0.22 * Math.exp(-hit * 2.2);
      fx.shake = hit < 1 ? 0.09 * (1 - hit) ** 2 : 0;
      fx.dim = 1 + 0.6 * Math.exp(-hit * 6);
      watch(friend.position.x, 7, friend.position.z, dt * 14);
      friend.carry();
      if (hit > 0.6 && !talking()) {
        phase = 'walk'; leg = 0; dist = 0; stride = 0;
        friend.rotation.set(0, friend.rotation.y, 0);
        Object.assign(fx, { fear: 0, dim: 1, lens: 1, shake: 0 });
      }
    }
  }

  function walk(dt) {
    const from = PATH[leg], to = PATH[leg + 1], length = from.distanceTo(to);
    dist += dt * WALK_SPEED;
    const k = clamp(dist / length), before = stride;
    stride += dt * WALK_SPEED * Math.PI * 2 / 8.4;
    if (Math.floor(stride / Math.PI) !== Math.floor(before / Math.PI)) tone(85, 0.12, 0.3, 0, 'triangle');   // langkah
    friend.walk(stride);
    friend.position.lerpVectors(from, to, k);
    friend.rotation.y = turnTo(friend.rotation.y, Math.atan2(to.x - from.x, to.z - from.z), dt * 7);
    friend.carry();
    if (k >= 1) {
      dist = 0;
      if (++leg === PATH.length - 1) { phase = 'climb'; t = 0; friend.stand(); }
    }
  }

  // naik ke kasur: lompatan kecil, di puncak berganti pose duduk
  function climb(dt, passed) {
    const k = smooth(t / CLIMB), from = PATH[PATH.length - 1];
    if (passed(CLIMB * 0.5)) friend.sit();
    if (passed(CLIMB)) tone(55, 0.4, 0.7);   // kasur berdebum
    friend.position.lerpVectors(from, BED, k);
    friend.position.y += Math.sin(Math.PI * k) * 2.2;
    friend.rotation.y = turnTo(friend.rotation.y, Math.PI / 2, dt * 6);
    if (k < 0.5) friend.carry();
    else {
      pizza.position.lerp(PIZZA_BED, clamp(dt * 8));
      pizza.quaternion.slerp(UPRIGHT, clamp(dt * 8));
    }
    if (t > CLIMB + 0.6) {
      friend.position.copy(BED);
      friend.rotation.y = Math.PI / 2;
      pizza.position.copy(PIZZA_BED);
      pizza.quaternion.copy(UPRIGHT);
      door.rotation.y = 0;
      phase = 'off';
      done();
    }
  }

  function update(dt) {
    const before = t;
    t += dt;
    const passed = at => before < at && t >= at;
    // pintu terbuka pelan, ditutup lagi begitu Raka masuk
    door.rotation.y += ((phase === 'scare' ? -1.75 : 0) - door.rotation.y) * Math.min(1, dt * 1.6);
    if (phase === 'scare') scare(dt, passed);
    else {
      pos.lerp(ASIDE, clamp(dt * 3));   // Jason minggir memberi jalan
      if (phase === 'walk') walk(dt);
      else if (phase === 'climb') climb(dt, passed);
      watch(friend.position.x, friend.position.y + 6, friend.position.z, dt * 5);
    }
    return look;
  }

  return { start, update, fx };
}
