// Semua rekaman diunduh & di-decode saat game dimuat, supaya bunyinya tidak pernah telat.
// from: detik awal pemutaran. peek.mp3 baru menghentak di detik 4,56, jadi bagian pelan di depannya dilewati.
const CLIPS = {
  door: { file: 'door_open.mp3', from: 0 },
  doorClose: { file: 'door_open.mp3', from: 0, dur: 0.58 },   // rekaman sama, ekor setelah bantingan dipotong
  jumpscare: { file: 'jumpscare.mp3', from: 0 },
  peek: { file: 'peek.mp3', from: 4.55 },
  eat: { file: 'eat_pizza.mp3', from: 0.4, gain: 6 },   // rekaman asli pelan, dikeraskan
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
  const { from, dur } = CLIPS[name];
  if (dur) {   // fade pendek supaya potongannya tidak berbunyi "klik"
    const end = ac.currentTime + dur;
    amp.gain.setValueAtTime(amp.gain.value, end - 0.05);
    amp.gain.linearRampToValueAtTime(0, end);
  }
  node.start(0, from, dur);
}
