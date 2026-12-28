/** Flames for the hidden room, drawn on the graphics card, and the sound of them. */

const VERTEX = "attribute vec2 p; varying vec2 v; void main() { v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }";
const FRAGMENT = `precision highp float;
varying vec2 v; uniform float t, flare;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float fbm(vec2 p) { float s = 0., a = .5; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= .5; } return s; }
void main() {
  float x = v.x * 2. - 1., y = v.y;
  float tall = .80 + .10 * noise(vec2(t * 1.9, 2.)) + .22 * flare;
  float h = y / tall;
  // Rising air bends the flames more the higher they get.
  float sway = (fbm(vec2(x * 1.3, y * 1.3 - t * 1.2)) - .47) * h * 1.15 + sin(t * 1.3) * .05 * h;
  float lick = fbm(vec2((x + sway) * 5.5, y * 2.6 - t * 2.4));
  // A campfire: wide at the bed, drawn up into a point, split into tongues.
  float width = .50 * pow(max(0., 1. - h), .85) * smoothstep(-.12, .14, y) + .015;
  float heat = 1. - abs(x + sway) / width;
  heat += (lick - .52) * (1.1 + 2.2 * h);
  heat *= smoothstep(1.08, .7, h) * smoothstep(0., .13, y + (noise(vec2(x * 7., t * .7)) - .5) * .16);
  float c = clamp(heat * (.95 + .35 * flare), 0., 1.) * (1. - .28 * h);
  vec3 color = vec3(1.2 * smoothstep(0., .42, c), .92 * pow(c, 1.55), .42 * pow(c, 4.)) * smoothstep(0., .2, c);
  // Sparks
  vec2 cell = vec2(x * 11. + sin(y * 9. + t) * .5, y * 5. - t * 1.7);
  vec2 id = floor(cell);
  float spark = step(.972 - .07 * flare, hash(id)) * smoothstep(.10, .0, length(fract(cell) - .5)) * step(abs(x), .55);
  color += vec3(1., .55, .15) * spark * (1. - y);
  gl_FragColor = vec4(color, max(color.r, max(color.g, color.b)));
}`;

/** Returns a function that draws one moment of the fire, or null without WebGL. */
export function createFire(canvas: HTMLCanvasElement): ((seconds: number, flare: number) => void) | null {
  const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(program, 0, "p"); gl.linkProgram(program); gl.useProgram(program);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const time = gl.getUniformLocation(program, "t");
  const flare = gl.getUniformLocation(program, "flare");
  return (seconds, amount) => { gl.uniform1f(time, seconds % 1000); gl.uniform1f(flare, amount); gl.drawArrays(gl.TRIANGLES, 0, 3); };
}

export type FireSound = { poke: () => void; stop: () => void };

/** Campfire noises: fluttering flames, hissing sap, crackles and snaps. Start it from a click. */
export function playFire(): FireSound {
  let audio: AudioContext;
  try { audio = new AudioContext(); } catch { return { poke() {}, stop() {} }; }
  void audio.resume().catch(() => {});

  const noise = audio.createBuffer(1, audio.sampleRate * 4, audio.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const master = audio.createGain();
  master.gain.setValueAtTime(0.0001, audio.currentTime);
  master.gain.exponentialRampToValueAtTime(0.5, audio.currentTime + 0.8);
  master.connect(audio.destination);
  const through = (type: BiquadFilterType, frequency: number, level: number) => {
    const filter = audio.createBiquadFilter(); filter.type = type; filter.frequency.value = frequency;
    const gain = audio.createGain(); gain.gain.value = level;
    filter.connect(gain); gain.connect(master);
    return { filter, gain };
  };
  const flames = audio.createBufferSource();
  flames.buffer = noise; flames.loop = true;
  const roar = through("lowpass", 190, 0.7);
  const hiss = through("bandpass", 3800, 0.012);
  flames.connect(roar.filter); flames.connect(hiss.filter);
  flames.start();

  /** One spark going off: a sharp click for small ones, a woody knock for big ones. */
  const pop = (at: number, level: number, big: boolean) => {
    const { filter, gain } = through("bandpass", big ? 500 + Math.random() * 700 : 1400 + Math.random() * 3600, 0);
    filter.Q.value = big ? 2.5 : 1;
    const length = big ? 0.05 + Math.random() * 0.05 : 0.006 + Math.random() * 0.02;
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    const source = audio.createBufferSource();
    source.buffer = noise; source.connect(filter); source.start(at, Math.random() * 3, length + 0.01);
    source.onended = () => gain.disconnect();
  };
  const burst = (count: number, seconds: number, level: number) => {
    for (let i = 0; i < count; i++) pop(audio.currentTime + Math.random() ** 1.6 * seconds, level * (0.15 + Math.random() ** 2), false);
  };

  const crackle = window.setInterval(() => {
    const now = audio.currentTime;
    roar.gain.gain.setTargetAtTime(0.5 + Math.random() * 0.5, now, 0.12); // flutter
    hiss.gain.gain.setTargetAtTime(Math.random() < 0.06 ? 0.05 : 0.01, now, 0.3);
    if (Math.random() < 0.62) burst(1 + Math.floor(Math.random() * 3), 0.16, 0.7);
    if (Math.random() < 0.05) burst(9, 0.35, 0.8);
    if (Math.random() < 0.035) pop(now + 0.05, 1.6, true);
  }, 160);

  return {
    poke() { // logs shift, then a shower of sparks
      const now = audio.currentTime;
      for (const wait of [0.02, 0.13, 0.3]) pop(now + wait, 1.8, true);
      burst(34, 1.6, 1.1);
      roar.gain.gain.setTargetAtTime(1.8, now, 0.08);
    },
    stop() {
      window.clearInterval(crackle);
      master.gain.cancelScheduledValues(audio.currentTime);
      master.gain.setTargetAtTime(0.0001, audio.currentTime, 0.08);
      window.setTimeout(() => { void audio.close().catch(() => {}); }, 400);
    },
  };
}
