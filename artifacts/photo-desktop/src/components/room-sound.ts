/**
 * The noise of an old PC being switched on, made with Web Audio so there are no
 * sound files to load. Must be started from a click or key press, because
 * browsers block audio before that.
 */
export type PcSound = { beep: () => void; seek: () => void; stop: (seconds: number) => void };

const SILENT: PcSound = { beep() {}, seek() {}, stop() {} };

export function startPc(): PcSound {
  let audio: AudioContext;
  try { audio = new AudioContext(); } catch { return SILENT; }
  void audio.resume().catch(() => {});
  const now = audio.currentTime + 0.03;

  const master = audio.createGain();
  master.gain.value = 1;
  master.connect(audio.destination);

  const noise = audio.createBuffer(1, audio.sampleRate * 3, audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  const gain = (value: number, to: AudioNode = master) => {
    const node = audio.createGain();
    node.gain.value = value;
    node.connect(to);
    return node;
  };
  const filter = (type: BiquadFilterType, frequency: number, q: number, to: AudioNode) => {
    const node = audio.createBiquadFilter();
    node.type = type; node.frequency.value = frequency; node.Q.value = q;
    node.connect(to);
    return node;
  };
  const hiss = (to: AudioNode) => {
    const source = audio.createBufferSource();
    source.buffer = noise; source.loop = true;
    source.connect(to);
    return source;
  };
  /** A short knock: filtered noise that dies away at once. */
  const knock = (at: number, frequency: number, level: number, length: number) => {
    const out = gain(0);
    out.gain.setValueAtTime(level, at);
    out.gain.exponentialRampToValueAtTime(0.0001, at + length);
    const source = hiss(filter("bandpass", frequency, 1.2, out));
    source.start(at, Math.random() * 2); source.stop(at + length);
  };

  // Power switch: a heavy clack, then the supply thumping on.
  knock(now, 1900, 0.9, 0.035);
  knock(now + 0.05, 160, 1.6, 0.16);

  // Fans: rushing air plus the whine of the blades, both climbing to speed.
  const fan = gain(0);
  fan.gain.setValueAtTime(0.0001, now + 0.08);
  fan.gain.exponentialRampToValueAtTime(0.12, now + 0.7);
  fan.gain.linearRampToValueAtTime(0.5, now + 2.8);
  fan.gain.linearRampToValueAtTime(0.4, now + 4.5);
  const running: { source: AudioScheduledSourceNode; pitch?: AudioParam }[] = [];
  const air = filter("lowpass", 180, 0.4, gain(0.42, fan));
  air.frequency.exponentialRampToValueAtTime(1150, now + 3);
  running.push({ source: hiss(air), pitch: air.frequency });
  for (const [type, low, high, level] of [
    ["triangle", 24, 118, 0.2], ["sawtooth", 31, 236, 0.022], ["sine", 70, 587, 0.02], ["sine", 90, 604, 0.014],
  ] as const) {
    const blade = audio.createOscillator();
    blade.type = type;
    blade.frequency.setValueAtTime(low, now);
    blade.frequency.exponentialRampToValueAtTime(high, now + 3.1);
    blade.connect(gain(level, fan));
    running.push({ source: blade, pitch: blade.frequency });
  }
  running.forEach(({ source }) => source.start(now));

  let stopped = false;
  return {
    beep() {
      if (stopped) return;
      const at = audio.currentTime + 0.01;
      const out = gain(0);
      out.gain.setValueAtTime(0, at);
      out.gain.linearRampToValueAtTime(0.14, at + 0.004);
      out.gain.setValueAtTime(0.14, at + 0.2);
      out.gain.linearRampToValueAtTime(0, at + 0.208);
      const speaker = audio.createOscillator(); // a bare square wave through a tiny speaker
      speaker.type = "square"; speaker.frequency.value = 1000;
      speaker.connect(filter("bandpass", 1500, 0.6, out));
      speaker.start(at); speaker.stop(at + 0.22);
    },
    seek() {
      if (stopped) return;
      let at = audio.currentTime + 0.01;
      for (let i = 0; i < 9; i++) {
        knock(at, 900 + Math.random() * 900, 0.22, 0.022);
        at += 0.03 + Math.random() * 0.07;
      }
    },
    stop(seconds) {
      if (stopped) return;
      stopped = true;
      const at = audio.currentTime;
      const fade = (param: AudioParam, to: number) => {
        const value = Math.max(param.value, 0.0001);
        param.cancelScheduledValues(at);
        param.setValueAtTime(value, at);
        param.exponentialRampToValueAtTime(to, at + seconds);
      };
      fade(fan.gain, 0.0001);
      running.forEach(({ pitch }) => pitch && fade(pitch, Math.max(pitch.value * 0.3, 15)));
      window.setTimeout(() => { void audio.close().catch(() => {}); }, seconds * 1000 + 120);
    },
  };
}
