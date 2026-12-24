// Adegan makan: Jason duduk di kasur, makan pizza bareng Raka, ngobrol, lalu ada ketukan
import * as THREE from 'three';
import { playSound } from './sounds.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const SEAT = V(20.5, 9, -41.5), DOOR = V(24.3, 6, -26.75), TABLE = V(11.5, 5.8, -47.8);
const SETTLE = 1.6, BITE = 2.2, BITES = 3;
const LEFT = [0.68, 0.38];   // sisa potongan setelah gigitan 1 dan 2
const HAND = V(0.55, -0.6, -1.9), MOUTH = V(0.1, -0.5, -1.25);   // relatif kamera

const clamp = x => Math.min(1, Math.max(0, x));

// potongan pizza: pinggiran di z = 0, ujung runcing ke +z
function slice() {
  const mat = color => new THREE.MeshBasicMaterial({ color });
  const shape = new THREE.Shape([new THREE.Vector2(-0.28, 0), new THREE.Vector2(0.28, 0), new THREE.Vector2(0, -0.75)]);
  const top = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false }), mat(0x9a6a22));
  top.rotation.x = -Math.PI / 2;
  const body = new THREE.Group();   // bagian yang termakan
  body.add(top);
  for (const [x, z] of [[-0.08, 0.16], [0.09, 0.26], [-0.01, 0.44]]) {
    const pepperoni = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 8), mat(0x6e1c12));
    pepperoni.position.set(x, 0.06, z);
    body.add(pepperoni);
  }
  const crust = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.1), mat(0x6b3f17));
  crust.position.y = 0.04;
  const group = new THREE.Group();
  group.add(body, crust);
  group.visible = false;
  return { group, body };
}

export function createDinner({ friend, camera, pos, audio, knock, say, talking, done }) {
  const fx = { dim: 1 };
  const mine = slice(), his = slice();
  camera.add(mine.group);
  his.group.scale.setScalar(1 / friend.scale.x);   // Raka diskalakan, potongannya tidak ikut membesar
  his.group.rotation.x = -0.3;
  friend.add(his.group);
  const from = V(0, 0, 0), look = { yaw: 0, pitch: 0 }, begin = { yaw: 0, pitch: 0 };
  let phase = 'off', t = 0, bites = 0, raised = false;

  const angles = target => ({
    yaw: Math.atan2(SEAT.x - target.x, SEAT.z - target.z),
    pitch: Math.atan2(target.y - SEAT.y, Math.hypot(target.x - SEAT.x, target.z - SEAT.z))
  });
  function turn(to, k) {
    look.yaw += Math.atan2(Math.sin(to.yaw - look.yaw), Math.cos(to.yaw - look.yaw)) * k;
    look.pitch += (to.pitch - look.pitch) * k;
  }
  const munch = () => playSound(audio(), 'eat');
  const next = name => { phase = name; t = 0; };

  function start(yaw, pitch) {
    from.copy(pos);
    look.yaw = begin.yaw = yaw;
    look.pitch = begin.pitch = pitch;
    bites = 0; raised = false;
    say();
    next('settle');
  }

  function update(dt) {
    t += dt;
    if (phase === 'settle') {
      const k = THREE.MathUtils.smoothstep(t / SETTLE, 0, 1), to = angles(TABLE);
      pos.lerpVectors(from, SEAT, k);
      look.yaw = begin.yaw;
      look.pitch = begin.pitch;
      turn(to, k);
      if (t >= SETTLE) {
        mine.group.visible = his.group.visible = true;
        mine.body.scale.z = his.body.scale.z = 1;
        say('Raka|Akhirnya kelar. Nih, masih anget… dikit.');
        next('eat');
      }
    } else if (phase === 'eat') {
      turn(angles(TABLE), clamp(dt * 4));
      const u = (t % BITE) / BITE, lift = Math.sin(Math.PI * clamp(u / 0.8)) ** 0.6 || 0;
      mine.group.position.lerpVectors(HAND, MOUTH, lift);
      mine.group.rotation.set(0.35 * lift, 0.25 * (1 - lift), 0);
      if ((lift > 0.5) !== raised) {
        raised = lift > 0.5;
        if (raised) friend.bite(); else friend.sit(false);
      }
      friend.lean(his.group.position.set(-0.07, raised ? 1.5 : 1.14, raised ? 0.17 : 0.26));
      // tiap puncak angkatan = satu gigitan
      if (bites < BITES && t >= (bites + 0.45) * BITE) {
        munch();
        if (bites < LEFT.length) mine.body.scale.z = his.body.scale.z = LEFT[bites];
        else mine.body.scale.z = his.body.scale.z = 0.001;
        bites++;
      }
      if (t >= BITES * BITE && !talking()) {
        mine.group.visible = his.group.visible = false;
        friend.sit();
        say(
          'Jason|Enak juga. Aku sampai lupa belum makan dari siang.',
          'Raka|Pantes. Mukamu udah kayak Laporan_Q4 berjalan.',
          'Jason|Hahaha. Sejak pandemi, baru kali ini aku makan bareng orang.',
          'Raka|Sama. Di kamarku sepi banget, makanya aku turun.',
          'Jason|Oh iya, tadi kamu iseng banget ngetuk pintu dua kali.',
          'Raka|…Ngetuk?',
          'Raka|Aku nggak ngetuk, Jason. Aku baru sampai, terus pintunya kamu buka.',
          'Jason|Jangan bercanda.',
          'Raka|Aku serius.'
        );
        next('chat');
      }
    } else if (phase === 'chat') {
      turn(angles(TABLE), clamp(dt * 4));
      if (!talking()) {
        knock(3, 0.9);
        say('TOK. TOK. TOK.');
        next('knock');
      }
    } else if (phase === 'knock') {
      turn(angles(DOOR), clamp(dt * 3));
      fx.dim = t < 1.4 && Math.sin(t * 37) > 0.4 ? 0.4 : 0.85;
      if (t > 1.8 && !talking()) {
        say('Raka|…Itu bukan aku.', 'Jason|Terus… siapa?');
        next('after');
      }
    } else if (phase === 'after') {
      turn(angles(DOOR), clamp(dt * 3));
      if (!talking()) { next('off'); done(); }
    }
    return look;
  }

  return { start, update, fx };
}
