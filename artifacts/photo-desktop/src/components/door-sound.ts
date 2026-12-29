export type DoorSound = { key: (n: number) => void; refuse: () => void; unlock: () => void; creak: () => void; close: () => void };

/** Keypad beeps, the bolt and the hinges, made with Web Audio. Start it from a click. */
export function doorSound(): DoorSound {
  let audio: AudioContext;
  try { audio = new AudioContext(); } catch { return { key() {}, refuse() {}, unlock() {}, creak() {}, close() {} }; }
  void audio.resume().catch(() => {});
  const master = audio.createGain();
  master.gain.value = 0.5;
  master.connect(audio.destination);

  const tone = (type: OscillatorType, from: number, to: number, wait: number, length: number, level: number) => {
    const at = audio.currentTime + wait;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + 0.006);
    gain.gain.setValueAtTime(level, at + length * 0.7);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain); gain.connect(master);
    osc.start(at); osc.stop(at + length + 0.02);
    osc.onended = () => gain.disconnect();
  };

  return {
    key: (n) => tone("square", 1180 + n * 22, 1180 + n * 22, 0, 0.07, 0.1),
    refuse() { for (const wait of [0, 0.2]) tone("sawtooth", 150, 140, wait, 0.16, 0.22); },
    unlock() {
      tone("square", 1500, 1500, 0, 0.09, 0.1); tone("square", 2000, 2000, 0.11, 0.16, 0.1);
      tone("triangle", 190, 55, 0.42, 0.12, 0.9); tone("square", 90, 45, 0.5, 0.07, 0.35); // the bolt
    },
    creak() { // a dry hinge: many tiny slips, rising and falling
      for (let i = 0; i < 34; i++) {
        const part = i / 34;
        const pitch = 210 + 170 * Math.sin(part * Math.PI) + Math.random() * 45;
        tone("sawtooth", pitch, pitch * 0.8, part * 1.05 + Math.random() * 0.012, 0.022, 0.09);
      }
      tone("triangle", 85, 40, 1.12, 0.2, 0.8);
    },
    close() { void audio.close().catch(() => {}); },
  };
}
