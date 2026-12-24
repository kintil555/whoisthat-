// Semua rekaman diunduh & di-decode saat game dimuat, supaya bunyinya tidak pernah telat.
// from: detik awal pemutaran. peek.mp3 baru menghentak di detik 4,56, jadi bagian pelan di depannya dilewati.
const CLIPS = {
  door: { file: 'door_open.mp3', from: 0 },
  doorClose: { file: 'door_close.mp3', from: 0 },   // door_open.mp3 (0-0,58 dtk) yang dibalik
  jumpscare: { file: 'jumpscare.mp3', from: 0 },
  peek: { file: 'peek.mp3', from: 4.55 },
  eat: { file: 'eat_pizza.mp3', from: 0.4, gain: 6 },   // rekaman asli pelan, dikeraskan
  ritual: { file: 'ritual.mp3', from: 0, gain: 1.6 },   // dari balik pintu tetangga
  vhs: { file: 'vhs.mp3', from: 0, gain: 1.5 },
  walk: { file: 'walk.mp3', from: 0, gain: 2 }
};
const buffers = {};

export function loadSounds() {
  // OfflineAudioContext bisa decode sebelum ada klik pemain (AudioContext biasa belum boleh jalan)
  const decoder = new OfflineAudioContext(2, 1, 44100);
  return Promise.all(Object.entries(CLIPS).map(async ([name, { file }]) => {
    try {
      const response = await fetch(file);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      buffers[name] = await decoder.decodeAudioData(await response.arrayBuffer());
    } catch (error) {
      console.warn(`Suara ${file} gagal dimuat:`, error);
    }
  }));
}

export function playSound(ac, name) {
  if (!buffers[name]) return;
  const node = ac.createBufferSource();
  node.buffer = buffers[name];
  const amp = ac.createGain();
  amp.gain.value = CLIPS[name].gain ?? 1;
  node.connect(amp).connect(ac.destination);
  node.start(0, CLIPS[name].from);
}
