/** The clunk and whirr of a video recorder, made with Web Audio. Call from a click or key press. */
export function recorderNoise(kind: "insert" | "eject") {
  let audio: AudioContext;
  try { audio = new AudioContext(); } catch { return; }
  void audio.resume().catch(() => {});
  const start = audio.currentTime + 0.02;
  const noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  /** Filtered noise that rises over `attack` seconds and is gone after `length`. */
  const puff = (at: number, frequency: number, level: number, length: number, attack = 0.002, q = 1.1) => {
    const source = audio.createBufferSource(); source.buffer = noise;
    const filter = audio.createBiquadFilter(); filter.type = "bandpass"; filter.frequency.value = frequency; filter.Q.value = q;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(audio.destination);
    source.start(at, Math.random()); source.stop(at + length);
  };
  const motor = (at: number, from: number, to: number, length: number) => {
    const source = audio.createOscillator(); source.type = "sawtooth";
    source.frequency.setValueAtTime(from, at); source.frequency.linearRampToValueAtTime(to, at + length);
    const filter = audio.createBiquadFilter(); filter.type = "lowpass"; filter.frequency.value = 700;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.05, at + 0.05);
    gain.gain.setValueAtTime(0.05, at + length - 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    source.connect(filter).connect(gain).connect(audio.destination);
    source.start(at); source.stop(at + length);
  };

  if (kind === "insert") {
    puff(start, 1400, 0.35, 0.05);                 // the flap
    motor(start + 0.12, 95, 120, 0.45);            // drawn in
    puff(start + 0.6, 180, 1.3, 0.14);             // dropped onto the spindles
    puff(start + 0.63, 2100, 0.4, 0.04);
    puff(start + 0.75, 5200, 0.07, 0.65, 0.08, 0.5); // snow until the picture locks
  } else {
    puff(start, 2000, 0.4, 0.04);
    motor(start + 0.08, 120, 88, 0.4);
    puff(start + 0.5, 240, 1, 0.12);
  }
  window.setTimeout(() => { void audio.close().catch(() => {}); }, 1800);
}
