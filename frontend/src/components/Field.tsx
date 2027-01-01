import { useEffect, useRef } from 'react'

/**
 * The moving table behind the landing page and the progress screen.
 * Every tile is a cell. Dark holes are gaps. The glass lens follows the pointer and fills the gaps it passes with gold,
 * and a trail of gold stays behind it for a while. With `progress`, the gaps fill up as the study advances.
 */
const TRAIL = 14
const FRAG = `#version 300 es
precision highp float;
uniform vec2 res; uniform float time; uniform vec3 trail[${TRAIL}]; uniform float radius; uniform float progress; uniform float light; uniform float calm;
out vec4 color;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
// Screen point to a point on the tilted table.
vec2 plane(vec2 p) {
  float d = 1. / (.92 - .44 * p.y);
  vec2 q = vec2(p.x, p.y) * d;
  float a = -.30;
  return mat2(cos(a), -sin(a), sin(a), cos(a)) * q + vec2(time * .012, time * .02);
}
vec3 table(vec2 p) {
  vec2 size = vec2(.155, .068), uv = plane(p), id = floor(uv / size), f = (uv / size - id - .5) * size;
  vec2 h = size * .5 - .0055; float r = .012;
  vec2 q = abs(f) - h + r;
  float sdf = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r, w = fwidth(sdf) * .9 + 1e-5;
  float inside = smoothstep(w, -w, sdf), shade = hash(id + 7.3);
  float chance = .11 + .55 * smoothstep(.5, .8, noise(id * vec2(.32, .17) + 4.)), gap = step(hash(id * 1.7 + 2.), chance);
  float wave = .5 + .5 * sin(id.x * .55 + id.y * .38 - time * .75 + 3. * noise(id * .22));
  vec3 page = mix(vec3(.016, .105, .088), vec3(.905, .955, .930), light);
  vec3 low = mix(vec3(.022, .165, .135), vec3(.800, .905, .865), light), high = mix(vec3(.055, .400, .320), vec3(.480, .790, .690), light);
  vec3 tile = mix(low, high, shade * .45 + wave * .5 * shade + .08);
  // A short line in each tile stands for the written value.
  float len = .28 + .5 * hash(id + 19.), line = smoothstep(w, -w, abs(f.y) - .0055) * step(-h.x + .016, f.x) * step(f.x, -h.x + .016 + (h.x * 2. - .032) * len);
  tile = mix(tile, mix(vec3(.32, .80, .67), vec3(.10, .42, .34), light), line * (.30 + .35 * wave));
  tile *= 1. + .22 * smoothstep(-h.y, h.y, f.y) * (1. - light);
  // How much of this gap is filled?
  float fill = 0.; vec2 mid = (id + .5) * size;
  for (int i = 0; i < ${TRAIL}; i++) {
    float near = length((mid - plane(trail[i].xy)) * (.92 - .44 * trail[i].y));
    fill = max(fill, trail[i].z * smoothstep(radius * 1.02, radius * .72, near));
  }
  if (progress >= 0.) fill = max(fill, smoothstep(0., .05, progress * 1.08 - hash(id + 51.)));
  vec3 hole = mix(page * .42, page * .80, light) + .05 * smoothstep(.006, 0., abs(sdf + .003)) * mix(vec3(.4, 1., .8), vec3(-1.), light);
  float spark = .5 + .5 * sin(time * 2.2 + hash(id) * 40.);
  vec3 gold = mix(vec3(.93, .58, .11), vec3(1., .87, .50), smoothstep(-h.x, h.x, f.x + f.y * 2.) * .75 + .2 * spark);
  vec3 cell = mix(tile, mix(hole, gold, fill), gap);
  vec3 c = mix(page, cell, inside);
  c += gap * fill * vec3(1., .62, .16) * exp(-max(sdf, 0.) * 190.) * (1. - inside) * .55 * (1. - .6 * light);
  float far = smoothstep(.20, .74, p.y);
  return mix(c, page, far * .93);
}
void main() {
  vec2 p = (gl_FragCoord.xy - .5 * res) / res.y, c = trail[0].xy, d = p - c;
  float r = length(d) / radius; vec3 col;
  float on = trail[0].z * (1. - calm);
  if (r < 1. && on > .01) {
    float bend = mix(.60, 1.06, pow(r, 3.2)); vec2 q = c + d * mix(1., bend, on), split = d * .030 * pow(r, 5.) * on;
    col = vec3(table(q - split).r, table(q).g, table(q + split).b);
    float rim = smoothstep(.90, .995, r), top = .5 + .5 * dot(normalize(d + 1e-5), normalize(vec2(-.6, .8)));
    col += on * (rim * mix(.05, .55, pow(top, 3.)) + .045 * smoothstep(.9, .0, length(d / radius - vec2(-.32, .38)))) * mix(vec3(.75, 1., .92), vec3(1.), light);
    col = mix(col, col * .72, rim * (1. - top) * on * .8);
  } else {
    col = table(p);
    col *= 1. - .42 * on * exp(-max(r - 1., 0.) * 6.) * (.6 + .4 * smoothstep(.3, -.6, d.y / radius));
  }
  float edge = fwidth(r) * 1.4;
  col = mix(col, mix(vec3(.80, 1., .93), vec3(.05, .36, .29), light), on * .75 * smoothstep(edge * 1.6, 0., abs(r - 1.)));
  color = vec4(col + (hash(gl_FragCoord.xy) - .5) / 200., 1.);
}`
const VERT = '#version 300 es\nin vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }'

export default function Field({ progress, lens = 0.2, home = [0.36, 0.02], light = false }: { progress?: number; lens?: number; home?: [number, number]; light?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const live = useRef({ progress, home, light })
  useEffect(() => { live.current = { progress, home, light } })
  useEffect(() => {
    const canvas = ref.current
    const gl = canvas?.getContext('webgl2', { antialias: false, powerPreference: 'high-performance' })
    if (!canvas || !gl) return
    const make = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s }
    const prog = gl.createProgram()
    gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { canvas.hidden = true; return }
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const a = gl.getAttribLocation(prog, 'a')
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
    const at = (n: string) => gl.getUniformLocation(prog, n)
    const u = { res: at('res'), time: at('time'), trail: at('trail'), radius: at('radius'), progress: at('progress'), light: at('light'), calm: at('calm') }
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const trail = new Float32Array(TRAIL * 3)
    let frame = 0, last = 0, clock = 20, shown = -1, seen = true, pointer: [number, number, number] | null = null, sample = 0, quality = 1, slow = 0
    let x = live.current.home[0], y = live.current.home[1]
    for (let i = 0; i < TRAIL; i++) trail.set([x, y, i ? 0 : 1], i * 3)
    const size = () => {
      const k = Math.min(window.devicePixelRatio || 1, 1.5) * quality
      const w = Math.max(1, Math.round(canvas.clientWidth * k)), h = Math.max(1, Math.round(canvas.clientHeight * k))
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h) }
    }
    const draw = (now: number) => {
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016)
      // On a slow graphics card, draw fewer pixels instead of fewer frames.
      if (last && now - last > 40) slow++; else slow = Math.max(0, slow - 0.5)
      if (slow > 20 && quality > 0.45) { quality *= 0.75; slow = 0 }
      last = now; clock += dt; size()
      const ratio = canvas.clientWidth / Math.max(1, canvas.clientHeight), want = live.current
      const idle = !pointer || now - pointer[2] > 3500
      const hx = Math.min(want.home[0] * ratio, ratio / 2 - lens * 0.9)
      const tx = idle ? hx + Math.sin(clock * 0.42) * Math.min(0.2, ratio * 0.12) : pointer![0], ty = idle ? want.home[1] + Math.sin(clock * 0.63 + 1) * 0.13 : pointer![1]
      const ease = 1 - Math.exp(-dt * (idle ? 1.6 : 8))
      x += (tx - x) * ease; y += (ty - y) * ease
      trail[0] = x; trail[1] = y; trail[2] = 1
      for (let i = 1; i < TRAIL; i++) trail[i * 3 + 2] *= Math.exp(-dt * 0.34)
      if (now - sample > 190) { sample = now; trail.copyWithin(6, 3, (TRAIL - 1) * 3); trail.set([x, y, 1], 3) }
      shown += ((want.progress ?? -1) - shown) * Math.min(1, dt * 2.5)
      gl.uniform2f(u.res, canvas.width, canvas.height); gl.uniform1f(u.time, clock); gl.uniform3fv(u.trail, trail); gl.uniform1f(u.radius, lens)
      gl.uniform1f(u.progress, want.progress === undefined ? -1 : Math.max(0, shown)); gl.uniform1f(u.light, want.light ? 1 : 0); gl.uniform1f(u.calm, want.progress === undefined ? 0 : 1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      if (!still && seen && !document.hidden) frame = requestAnimationFrame(draw); else frame = 0
    }
    const wake = () => { if (!frame && seen) { last = 0; frame = requestAnimationFrame(draw) } }
    const move = (e: PointerEvent) => {
      const b = canvas.getBoundingClientRect()
      if (e.clientY < b.top || e.clientY > b.bottom || e.clientX < b.left || e.clientX > b.right) return
      pointer = [(e.clientX - b.left - b.width / 2) / b.height, -(e.clientY - b.top - b.height / 2) / b.height, performance.now()]
    }
    const eye = new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake() })
    eye.observe(canvas)
    const box = new ResizeObserver(() => { if (still) wake() })
    box.observe(canvas)
    window.addEventListener('pointermove', move, { passive: true }); document.addEventListener('visibilitychange', wake)
    wake()
    return () => { cancelAnimationFrame(frame); eye.disconnect(); box.disconnect(); window.removeEventListener('pointermove', move); document.removeEventListener('visibilitychange', wake); gl.deleteProgram(prog) }
  }, [lens])
  return <canvas ref={ref} className="field-gl" aria-hidden />
}
