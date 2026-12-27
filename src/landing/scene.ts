// The landing page's 3D scene: one globe that acts out each step as the page scrolls past it.
//   0 a traveller loops round the sample trips   1 raw points rain down on the map
//   2 the points become editable trips           3 the finished video plays on a phone
//   4 the whole globe, resting
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import type { Mode } from '../timeline/geo';
import { Stop, STOPS, TRIPS } from './content';

THREE.ColorManagement.enabled = false; // colours are used exactly as written, like the video engine does
const D = Math.PI / 180, TAN = Math.tan((35 / 2) * D);
const COLOR: Record<Mode, number> = { car: 0xfdb52b, bus: 0xfdb52b, train: 0x4fd8a0, flight: 0xa9bbff, ferry: 0x5ec8e8, walk: 0xffa98a };
const at = (lon: number, lat: number, r = 1) => new THREE.Vector3(Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D), Math.cos(lat * D) * Math.cos(lon * D)).multiplyScalar(r);
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x: number) => { const c = clamp(x); return c * c * (3 - 2 * c); };
const near = (t: number, stage: number, half = 0.75) => ease(1 - Math.abs(t - stage) / half); // 1 at a stage, 0 away from it

type View = { lon: number; lat: number; span: number; tilt: number };
const VIEWS: View[] = [
  { lon: -7, lat: 35.5, span: 0.42, tilt: 24 },
  { lon: -4.5, lat: 38.6, span: 0.2, tilt: 38 },
  { lon: -4, lat: 39.1, span: 0.135, tilt: 30 },
  { lon: 10, lat: 30, span: 0.8, tilt: 8 },
  { lon: 18, lat: 14, span: 1.25, tilt: 0 },
];
const IBERIA = [0.46484375, 0.35546875, 0.51953125, 0.40234375]; // mercator bounds of the sharp patch

const globeShader = {
  vertexShader: 'varying vec3 n; varying vec3 v; void main(){ n = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.); v = normalize(normalMatrix * normal); vView = -p.xyz; gl_Position = projectionMatrix * p; }'.replace('void main', 'varying vec3 vView; void main'),
  fragmentShader: `
    varying vec3 n; varying vec3 v; varying vec3 vView;
    uniform sampler2D world, patch_; uniform vec4 b; uniform float dim, hasPatch;
    const float PI = 3.141592653589793;
    void main(){
      vec3 p = normalize(n);
      vec2 m = vec2(atan(p.x, p.z) / (2. * PI) + .5, .5 - atanh(clamp(p.y, -.9965, .9965)) / (2. * PI));
      vec2 dx = dFdx(m), dy = dFdy(m); dx.x -= floor(dx.x + .5); dy.x -= floor(dy.x + .5);
      vec3 k = pow(textureGrad(world, m, dx, dy).rgb, vec3(.92)) * vec3(1.1, 1.08, 1.04);
      float sea = smoothstep(.02, .12, k.b - k.r);
      k = mix(k, k * vec3(.70, 1.12, .80), sea);
      vec2 s = b.zw - b.xy, u = (m - b.xy) / s;
      vec2 e = smoothstep(vec2(0.), vec2(.14), u) * smoothstep(vec2(0.), vec2(.14), 1. - u);
      vec3 q = pow(textureGrad(patch_, u, dx / s, dy / s).rgb, vec3(.88)) * vec3(1.06, 1.1, .95);
      q = clamp((q - .36) * 1.3 + .37, 0., 1.4); float l = dot(q, vec3(.3, .59, .11));
      q = mix(q, vec3(l * 1.12, l * 1.02, l * .86), smoothstep(.42, .75, l) * .7); q /= 1. + max(q - .7, 0.) * .6;
      k = mix(k, q, e.x * e.y * (1. - sea * .8) * hasPatch);
      float nv = clamp(dot(normalize(v), normalize(vView)), 0., 1.);
      k *= mix(.62, 1., smoothstep(0., .55, nv));
      k = mix(k, vec3(.2, .42, .95), pow(1. - nv, 3.5) * .95);
      gl_FragColor = vec4(k * dim, 1.);
    }`,
};
// Light around the edge of the planet, measured in screen pixels so it looks the same from any height.
const haloShader = {
  vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
  fragmentShader: `varying vec3 w; uniform float dim, lens;
    void main(){ vec3 d = normalize(w - cameraPosition); float tc = max(-dot(cameraPosition, d), 1e-3);
      float a = max((length(cameraPosition + d * tc) - 1.) / tc * lens, 0.);
      vec3 c = vec3(.10, .30, .95) * exp(-a / 34.) * .85 + vec3(.06, .16, .55) * exp(-a / 95.) * .6 + vec3(.55, .75, 1.) * exp(-a / 2.6) * .8;
      gl_FragColor = vec4(c * dim, 1.); }`,
};
const rainShader = {
  vertexShader: `attribute vec3 from; attribute float wait; uniform float fall, size, time; varying float a;
    void main(){ float u = clamp(fall * 1.7 - wait * .7, 0., 1.); if (wait < .45) u = min(u, fract(time * .13 + wait * 9.) * 1.5); u = clamp(u, 0., 1.); u = 1. - pow(1. - u, 3.);
      vec4 p = modelViewMatrix * vec4(mix(from, position, u), 1.); a = smoothstep(0., .15, u);
      gl_PointSize = size * mix(1.7, 1., u); gl_Position = projectionMatrix * p; }`,
  fragmentShader: 'varying float a; uniform float alpha; void main(){ float d = length(gl_PointCoord - .5); gl_FragColor = vec4(1., .82, .45, a * alpha * smoothstep(.5, .1, d)); }',
};

type Leg = { trip: number; mode: Mode; pts: THREE.Vector3[]; line: Line2; mat: LineMaterial; show: number };

function legPoints(a: Stop, b: Stop, mode: Mode): THREE.Vector3[] {
  const A = STOPS[a], B = STOPS[b], N = 72, fly = mode === 'flight', flip = a < b ? 1 : -1;
  // land legs bend inland, like the real ones in the video
  const bend = fly ? 0.05 : a === 'porto' || b === 'porto' ? -0.1 : a === 'lagos' && b !== 'seville' || b === 'lagos' && a !== 'seville' ? -0.24 : 0.07;
  return Array.from({ length: N + 1 }, (_, i) => {
    const u = i / N, s = Math.sin(Math.PI * u) * bend * flip;
    const dx = B.lon - A.lon, dy = B.lat - A.lat;
    return at(A.lon + dx * u - dy * s, A.lat + dy * u + dx * s, 1.0012 + (fly ? 0.028 * Math.sin(Math.PI * u) : 0));
  });
}

function models() {
  const mat = (c: number) => new THREE.MeshLambertMaterial({ color: c });
  const white = mat(0xffffff), dark = mat(0x26314a), orange = mat(0xfdb52b), blue = mat(0x2b4d94), tail = mat(0x8fa6ff);
  const box = (l: number, h: number, w: number, m: THREE.Material, x = 0, y = 0, z = 0) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m); q.position.set(z, y, x); return q; };
  // every model points along +z with +y up, one unit long
  const car = new THREE.Group(); car.add(box(1, 0.2, 0.48, orange, 0, 0.2), box(0.54, 0.16, 0.42, dark, -0.08, 0.38), box(0.42, 0.03, 0.38, white, -0.08, 0.475));
  const bus = new THREE.Group(); bus.add(box(1.25, 0.16, 0.4, orange, 0, 0.17), box(1.24, 0.17, 0.39, dark, 0, 0.33), box(1.24, 0.05, 0.4, white, 0, 0.44));
  const train = new THREE.Group(); for (const x of [-1.02, 0, 1.02]) train.add(box(0.98, 0.16, 0.34, blue, x, 0.15), box(0.97, 0.1, 0.33, dark, x, 0.28), box(0.98, 0.06, 0.34, white, x, 0.36));
  const plane = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.95, 6, 16), white); hull.rotation.x = Math.PI / 2;
  const fin = (pts: [number, number][], m: THREE.Material) => { const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z))); const g = new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: false }); g.rotateX(Math.PI / 2); return new THREE.Mesh(g, m); };
  plane.add(hull, fin([[0, 0.16], [0.56, -0.16], [0.56, -0.24], [0, -0.1], [-0.56, -0.24], [-0.56, -0.16]], white), fin([[0, -0.36], [0.2, -0.47], [0.2, -0.53], [0, -0.48], [-0.2, -0.53], [-0.2, -0.47]], white), box(0.13, 0.2, 0.02, tail, -0.45, 0.13));
  return { car, bus, train, flight: plane, ferry: car, walk: car } as Record<Mode, THREE.Group>;
}

export type Scene = { setScroll: (t: number) => void; setTrips: (on: boolean[]) => void; setPaused: (p: boolean) => void; setHidden: (h: boolean) => void; dispose: () => void };
type Opt = { canvas: HTMLCanvasElement; labels: Record<Stop, HTMLElement | null>; still: boolean; base: string };

export function createScene({ canvas, labels, still, base }: Opt): Scene {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  gl.setClearColor(0x070b18);
  gl.outputColorSpace = THREE.LinearSRGBColorSpace; // textures are used as they are, like the video engine does
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(35, 1, 0.01, 40);
  scene.add(cam, new THREE.AmbientLight(0xffffff, 1.7));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); cam.add(sun); sun.position.set(-1, 2, 1.5);

  let dirty = true, dead = false;
  const loader = new THREE.TextureLoader();
  const tex = (f: string, wrap = false) => { const t = loader.load(base + f, () => { dirty = true; }); t.flipY = false; t.anisotropy = 8; if (wrap) t.wrapS = THREE.RepeatWrapping; return t; };
  const lens = { value: 1 }, dim = { value: 1 }, hasPatch = { value: 0 };
  const patch = loader.load(`${base}demo/iberia.jpg`, () => { hasPatch.value = 1; dirty = true; }); patch.flipY = false; patch.anisotropy = 8;
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 110), new THREE.ShaderMaterial({ ...globeShader, uniforms: { world: { value: tex('imagery/world.jpg', true) }, patch_: { value: patch }, b: { value: new THREE.Vector4(...IBERIA) }, dim, hasPatch } }));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(2.2, 64, 48), new THREE.ShaderMaterial({ ...haloShader, uniforms: { dim, lens }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  scene.add(globe, halo);

  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const stars = new Float32Array(900 * 3);
  for (let i = 0; i < 900; i++) new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(18).toArray(stars, i * 3);
  scene.add(new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(stars, 3)), new THREE.PointsMaterial({ color: 0x8fa0d8, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.55 })));

  // ---- routes
  const legs: Leg[] = TRIPS.flatMap((t, trip) => t.legs.map(([a, b, mode]): Leg => {
    const pts = legPoints(a, b, mode), g = new LineGeometry(), mat = new LineMaterial({ color: COLOR[mode], linewidth: 4, transparent: true, depthWrite: false });
    g.setPositions(pts.flatMap((p) => p.toArray()));
    const line = new Line2(g, mat); line.frustumCulled = false; scene.add(line);
    return { trip, mode, pts, line, mat, show: 1 };
  }));
  const dots = Object.fromEntries((Object.keys(STOPS) as Stop[]).map((id) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshBasicMaterial({ color: id === 'lisbon' ? 0xfdb52b : 0xffffff, transparent: true, depthWrite: false }));
    m.position.copy(at(STOPS[id].lon, STOPS[id].lat, 1.0016)); m.lookAt(m.position.clone().multiplyScalar(2)); m.renderOrder = 3;
    const core = new THREE.Mesh(new THREE.CircleGeometry(0.45, 20), new THREE.MeshBasicMaterial({ color: 0x10141f, transparent: true, depthWrite: false })); core.position.z = 0.02; core.renderOrder = 4; m.add(core);
    scene.add(m); return [id, m];
  })) as unknown as Record<Stop, THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>>;
  const kit = models(), rider = new THREE.Group(); rider.add(...new Set(Object.values(kit))); scene.add(rider);

  // ---- raw timeline points, falling onto the routes they came from
  const RAIN = 2600, end = new Float32Array(RAIN * 3), from = new Float32Array(RAIN * 3), wait = new Float32Array(RAIN);
  for (let i = 0; i < RAIN; i++) {
    const l = legs[Math.floor(rnd() * legs.length)], home = rnd() < 0.18;
    const p = (home ? at(-9.139, 38.722) : l.pts[Math.floor(rnd() * l.pts.length)].clone()).normalize();
    const j = home ? 0.004 : 0.0022; p.x += (rnd() + rnd() - 1) * j; p.y += (rnd() + rnd() - 1) * j; p.z += (rnd() + rnd() - 1) * j;
    p.normalize().multiplyScalar(1.002).toArray(end, i * 3);
    p.multiplyScalar(1.16 + rnd() * 0.3).add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.2, rnd() - 0.5).multiplyScalar(0.22)).toArray(from, i * 3);
    wait[i] = rnd();
  }
  const rainU = { time: { value: 0 }, fall: { value: 0 }, size: { value: 5 }, alpha: { value: 0 } };
  const rain = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(end, 3)).setAttribute('from', new THREE.BufferAttribute(from, 3)).setAttribute('wait', new THREE.BufferAttribute(wait, 1)), new THREE.ShaderMaterial({ ...rainShader, uniforms: rainU, transparent: true, depthWrite: false }));
  rain.frustumCulled = false; scene.add(rain);

  // ---- the phone, fixed to the camera, playing a video this app really made
  const film = document.createElement('video');
  Object.assign(film, { src: `${base}demo/sample.mp4`, muted: true, loop: true, playsInline: true, preload: 'none', poster: '' });
  const poster = loader.load(`${base}demo/poster.jpg`, () => { dirty = true; }), reel = new THREE.VideoTexture(film);
  const PH = 1.94, PW = 1, R = 0.13, rim = 0.035;
  const face = new THREE.Shape(), w = PW - rim * 2, h = PH - rim * 2, r = R - rim * 0.6;
  face.moveTo(-w / 2 + r, -h / 2).lineTo(w / 2 - r, -h / 2).quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r).lineTo(w / 2, h / 2 - r).quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2).lineTo(-w / 2 + r, h / 2).quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r).lineTo(-w / 2, -h / 2 + r).quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
  const glass = new THREE.ShapeGeometry(face, 10), uv = glass.attributes.uv, ps = glass.attributes.position, crop = (h / w) / (16 / 9);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (ps.getX(i) / w) / crop, ps.getY(i) / h + 0.5); // fill the taller screen by trimming the sides
  const screen = new THREE.Mesh(glass, new THREE.MeshBasicMaterial({ map: poster }));
  screen.position.z = 0.053;
  const phone = new THREE.Group();
  phone.add(new THREE.Mesh(new RoundedBoxGeometry(PW, PH, 0.1, 6, 0.05), new THREE.MeshStandardMaterial({ color: 0x4a5784, metalness: 0.35, roughness: 0.4 })), screen);
  cam.add(phone);

  // ---- state
  let target = 0, t = 0, hidden = false, paused = still, clock = 0, last = 0, raf = 0, W = 1, H = 1, wide = true, playing = false;
  let on = TRIPS.map(() => true);
  const mouse = new THREE.Vector2(), lean = new THREE.Vector2();
  const resize = () => {
    W = canvas.clientWidth || 1; H = canvas.clientHeight || 1; wide = W >= 768;
    gl.setPixelRatio(Math.min(devicePixelRatio, W * H > 3e6 ? 1.25 : 2)); gl.setSize(W, H, false);
    for (const l of legs) l.mat.resolution.set(W, H);
    lens.value = 900 / (2 * TAN); cam.aspect = W / H; dirty = true;
  };
  const watch = new ResizeObserver(resize); watch.observe(canvas); resize();
  const move = (e: PointerEvent) => { if (e.pointerType === 'mouse') { mouse.set((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1); dirty = true; } };
  addEventListener('pointermove', move, { passive: true });

  const view = (s: number): View => {
    const i = clamp(Math.floor(s), 0, VIEWS.length - 2), u = ease(s - i), a = VIEWS[i], b = VIEWS[i + 1], m = (k: keyof View) => a[k] + (b[k] - a[k]) * u;
    return { lon: m('lon'), lat: m('lat'), span: Math.exp(Math.log(a.span) + (Math.log(b.span) - Math.log(a.span)) * u), tilt: m('tilt') };
  };

  function render(dt: number) {
    t = still ? target : t + (target - t) * (1 - Math.exp(-dt * 7));
    if (!paused) clock += dt;
    lean.lerp(mouse, still ? 0 : 1 - Math.exp(-dt * 4));
    const phoneOn = near(t, 3, 0.8), trips = near(t, 2, 0.8), raw = near(t, 1, 0.8), story = 1 - Math.max(raw, 0);

    // the part of the window the scene plays in: beside the text, or above or below it on narrow screens
    const page = Math.min(W, 1500), last_ = clamp(t - 3), hero = clamp(1 - t);
    const ox = wide ? page * 0.235 * (1 - last_) : 0, oy = wide ? H * 0.3 * last_ : H * (0.3 * hero - 0.23 * (1 - hero) * (1 - last_) + 0.3 * last_);
    const room = Math.min(wide ? 0.92 : 0.5, ((wide ? 0.52 : 1.02) * page) / H); // half-size of that part, as a share of half the height
    const v = view(t), T = at(v.lon + (still ? 0 : lean.x * 1.5 * v.span), v.lat, v.span > 0.5 ? clamp((0.8 - v.span) / 0.3) : 1), up = at(v.lon, v.lat);
    const north = new THREE.Vector3(0, 1, 0).addScaledVector(up, -up.y).normalize(), dist = v.span / (TAN * room);
    cam.position.copy(T).addScaledVector(up, dist * Math.cos(v.tilt * D)).addScaledVector(north, -dist * Math.sin(v.tilt * D));
    cam.up.copy(north); cam.lookAt(T);
    cam.near = Math.max(0.005, dist * 0.02); cam.setViewOffset(W, H, -ox, -oy, W, H); cam.updateMatrixWorld();
    dim.value = 1 - phoneOn * 0.45 - last_ * 0.15;

    rainU.time.value = still ? 0.9 : clock; rainU.fall.value = still ? 1 : clamp((t - 0.35) / 0.75); rainU.alpha.value = raw; rainU.size.value = (wide ? 5 : 4) * gl.getPixelRatio(); rain.visible = raw > 0.01;

    // the traveller works through whichever trips are switched on
    const live = legs.filter((l) => on[l.trip]), secs = 1.7, loop = live.length * secs + 2.2, now = still ? loop - 1 : clock % loop;
    const fade = still ? 1 : 1 - ease((now - (loop - 0.6)) / 0.6);
    const cur = Math.min(Math.floor(now / secs), live.length);
    const drawn = (l: Leg) => { const i = live.indexOf(l); return i < 0 ? 0 : i < cur ? 1 : i > cur ? 0 : ease((now % secs) / (secs * 0.88)); };
    const keep = Math.max(trips, phoneOn, last_); // later steps show finished routes
    for (const l of legs) {
      l.show += ((on[l.trip] ? 1 : 0) - l.show) * (still ? 1 : 1 - Math.exp(-dt * 8));
      const u = Math.max(drawn(l) * fade, keep);
      l.line.geometry.instanceCount = Math.max(0, Math.round(u * (l.pts.length - 1)));
      l.mat.opacity = l.show * story * (drawn(l) > 0 ? 1 : 0.55); l.line.visible = l.mat.opacity > 0.02 && u > 0;
      l.mat.linewidth = v.span > 0.3 ? 3 : wide ? 5 : 3.6;
    }
    const dotSize = dist * (v.span > 0.3 ? 0.0036 : 0.0052) * (wide ? 1 : 1.2);
    for (const id of Object.keys(dots) as Stop[]) {
      const used = id === 'lisbon' || TRIPS.some((q, i) => on[i] && q.legs.some((x) => x.includes(id)));
      dots[id].scale.setScalar(Math.max(0.0006, dotSize)); const a = used ? story : 0; dots[id].material.opacity = a; dots[id].visible = a > 0.02;
      (dots[id].children[0] as typeof dots[Stop]).material.opacity = a;
      const el = labels[id]; if (!el) continue;
      const q = dots[id].position.clone().project(cam);
      el.style.transform = `translate(${((q.x + 1) / 2) * W}px, ${((1 - q.y) / 2) * H}px)`; el.style.opacity = String(used ? clamp(trips * 2 - 1) : 0);
    }
    const riding = cur < live.length && !still ? live[cur] : null;
    rider.visible = !!riding && story > 0.5 && phoneOn < 0.5 && last_ < 0.5;
    if (riding && rider.visible) {
      const u = ease((now % secs) / (secs * 0.88)) * (riding.pts.length - 1), i = Math.min(Math.floor(u), riding.pts.length - 2);
      const p = riding.pts[i].clone().lerp(riding.pts[i + 1], u - i), dir = riding.pts[i + 1].clone().sub(riding.pts[i]).normalize(), n = p.clone().normalize();
      const x = new THREE.Vector3().crossVectors(n, dir).normalize();
      rider.matrixAutoUpdate = false;
      const s = cam.position.distanceTo(p) * (riding.mode === 'flight' ? 0.062 : riding.mode === 'train' ? 0.022 : 0.032) * (v.span > 0.3 ? 0.62 : 1);
      rider.matrix.makeBasis(x, new THREE.Vector3().crossVectors(dir, x), dir).scale(new THREE.Vector3(s, s, s)).setPosition(p);
      for (const [m, g] of Object.entries(kit)) if (m !== 'ferry' && m !== 'walk') g.visible = m === riding.mode;
    }

    // phone: sized to its part of the window, sliding up from below
    phone.visible = phoneOn > 0.01;
    const z = dist * 0.4, tall = 2 * z * TAN, size = Math.min(wide ? 0.8 : 0.37, (0.8 * (wide ? 0.4 : 0.9) * page) / H * 1.94) * tall / PH;
    phone.position.set(0, -(1 - phoneOn) * tall * 1.1, -z); phone.scale.setScalar(size);
    phone.rotation.set((still ? 0 : lean.y * 0.1), still ? -0.22 : -0.22 + lean.x * 0.22 + Math.sin(clock * 0.6) * 0.04, 0.015);
    const want = phoneOn > 0.4 && !paused;
    if (want !== playing) { playing = want; if (want) void film.play().then(() => { screen.material.map = reel; }).catch(() => {}); else film.pause(); }
    gl.render(scene, cam);
  }

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (dead || hidden || (paused && !dirty && Math.abs(target - t) < 1e-4 && mouse.distanceTo(lean) < 1e-3)) return;
    dirty = false; render(dt);
  };
  raf = requestAnimationFrame(loop);

  return {
    setScroll: (x) => { target = x; dirty = true; },
    setTrips: (x) => { on = x; clock = 0; dirty = true; },
    setPaused: (p) => { paused = p; dirty = true; },
    setHidden: (h) => { if (h !== hidden) { hidden = h; dirty = true; } }, // nothing to draw while the page covers it
    dispose: () => {
      dead = true; cancelAnimationFrame(raf); watch.disconnect(); removeEventListener('pointermove', move); film.pause(); film.removeAttribute('src'); film.load();
      scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); for (const x of [m.material].flat()) x?.dispose(); });
      gl.dispose(); gl.forceContextLoss();
    },
  };
}
