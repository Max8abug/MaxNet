import { useEffect, useRef, useState, type RefObject } from "react";

// The picture as an old set would show it: worn tape (grain, wandering lines,
// smeared colour, a tracking band) seen through a curved tube with scan lines.
const VERTEX = "attribute vec2 p; varying vec2 v; void main() { v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }";
const FRAGMENT = `
precision highp float;
varying vec2 v;
uniform sampler2D tape;
uniform vec2 size;      // canvas pixels
uniform vec2 fit;       // how much of the screen the picture fills
uniform float time, playing, held;
float rnd(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 at(vec2 p) {
  p = (p - .5) / fit + .5;
  vec2 inside = step(vec2(0.), p) * step(p, vec2(1.));
  return texture2D(tape, p).rgb * inside.x * inside.y;
}
float luma(vec3 c) { return dot(c, vec3(.299, .587, .114)); }
void main() {
  // The tube bulges towards the viewer. The picture runs slightly past the edges, so it fills the glass.
  vec2 c = v * 2. - 1.;
  c *= 1. + .035 * dot(c.yx * c.yx, vec2(1.)) - .055;
  vec2 uv = c * .5 + .5;
  float line = floor(uv.y * 240.), tick = floor(time * 24.);

  // A band of bad tracking climbs the screen now and then, and sits still while paused.
  float climb = mod(time, 11.) / 3.2;
  float band = smoothstep(.055, 0., abs(uv.y - mix(climb, .2, held))) * step(climb, 1.2 + held * 9.);
  float foot = smoothstep(.028, 0., uv.y);                                   // torn lines at the very bottom
  float shake = (rnd(vec2(line, tick)) - .5) * (.0022 + .03 * band + .05 * foot);
  float bend = sin(uv.y * 5. + time * 1.3) * .0009 + sin(uv.y * 31. - time * 3.) * .0004 + foot * .03;
  vec2 q = uv + vec2(shake + bend, 0.);

  float grain = rnd(floor(v * size / 1.5) + tick * vec2(17., 59.)) - .5;
  float streak = step(.86, rnd(vec2(floor(uv.x * 46. + rnd(vec2(line, tick)) * 46.), line + tick * 7.))) * (band * .8 + foot * .5);
  float drop = step(.9985, rnd(vec2(line, tick * 3.))) * step(rnd(vec2(tick, line)), uv.x) * step(uv.x, rnd(vec2(tick, line)) + .09);
  float lines = clamp(size.y / 3., 100., 240.);
  float scan = .5 + .5 * cos(v.y * lines * 6.28318);
  float edge = smoothstep(1.65, .75, length(c * vec2(.92, 1.)));

  if (playing < .5) {                                                        // only the glass and some fuzz, over whatever is below
    float light = max(0., grain * .16 + streak * .25), dark = .2 * (1. - scan) + max(0., -grain * .16) + .25 * (1. - edge);
    gl_FragColor = vec4(vec3(light), clamp(light + dark, 0., 1.));
    return;
  }
  // Tape keeps brightness fairly sharp but smears colour to the right.
  float y = luma(at(q)) * .5 + luma(at(q - vec2(.0022, 0.))) * .25 + luma(at(q + vec2(.0022, 0.))) * .25;
  y += (luma(at(q)) - luma(at(q - vec2(.005, 0.)))) * .22;
  vec3 smear = vec3(0.);
  for (int i = 0; i < 6; i++) smear += at(q - vec2(float(i) * .0036 - .003, .002));
  smear /= 6.;
  vec3 colour = y + (smear - luma(smear)) * (.92 - .7 * band);
  vec3 halo = (at(q + vec2(.012, .012)) + at(q + vec2(-.012, .012)) + at(q + vec2(.012, -.012)) + at(q - vec2(.012))) * .25;
  colour += halo * halo * .13;
  colour = colour * .93 + .035;                                              // blacks never quite reach black
  colour += grain * (.13 + .22 * band) + streak + drop * .55;
  colour *= mix(.76, 1.12, scan);
  float dot_ = mod(floor(v.x * size.x), 3.);
  colour *= vec3(dot_ < .5 ? 1.09 : .96, dot_ > .5 && dot_ < 1.5 ? 1.09 : .96, dot_ > 1.5 ? 1.09 : .96);
  colour *= mix(.42, 1., edge) * (1. + .012 * sin(time * 47.));
  gl_FragColor = vec4(clamp(colour, 0., 1.), 1.);
}`;

function build(gl: WebGLRenderingContext) {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(kind);
    if (!shader) return null;
    gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(corner); gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
  for (const way of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, way, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  return (name: string) => gl.getUniformLocation(program, name);
}

/**
 * Lies over the screen. While `on` it draws the video itself; otherwise it only
 * adds fuzz and scan lines to what is underneath. Without WebGL it is left out
 * and the plain video shows.
 */
export function TubePicture({ video, on, paused }: { video: RefObject<HTMLVideoElement | null>; on: boolean; paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef({ on, paused });
  state.current = { on, paused };
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "low-power" });
    const place = gl && build(gl);
    if (!gl || !place) { setBroken(true); return; }
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const [size, fit, time, playing, held] = ["size", "fit", "time", "playing", "held"].map(place);
    const fail = () => setBroken(true);
    canvas.addEventListener("webglcontextlost", fail);

    let frame = 0, last = 0, loaded = false;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < 30) return; // about 30 pictures a second is plenty
      last = now;
      const density = Math.min(window.devicePixelRatio || 1, 2, 1600 / Math.max(1, canvas.clientWidth));
      const width = Math.max(1, Math.round(canvas.clientWidth * density)), height = Math.max(1, Math.round(canvas.clientHeight * density));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; gl.viewport(0, 0, width, height); }
      const player = video.current;
      const { on: showing, paused: stopped } = state.current;
      if (!showing) loaded = false;
      else if (player && player.readyState >= 2 && player.videoWidth) {
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, player); loaded = true; } catch { fail(); return; }
        const wide = (player.videoWidth / player.videoHeight) / (width / height);
        gl.uniform2f(fit, Math.min(1, wide), Math.min(1, 1 / wide));
      }
      gl.uniform2f(size, width, height);
      gl.uniform1f(time, still.matches ? 5 : (now / 1000) % 3600);
      gl.uniform1f(playing, loaded ? 1 : 0);
      gl.uniform1f(held, showing && stopped && !still.matches ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    frame = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(frame); canvas.removeEventListener("webglcontextlost", fail); };
  }, [video]);

  return broken ? null : <canvas ref={ref} className="vr-tube" aria-hidden="true" />;
}
