// Ray-traced globe: one full-screen quad, an exact sphere, a world image and up to LAYERS
// satellite patches blended over it, coarse to fine.
import { mercX, mercY, Patch } from './imagery';
import { Cam, D2R, F, H, W } from './math';

const LAYERS = 7;
const each = (f: (i: number) => string) => Array.from({ length: LAYERS }, (_, i) => f(i)).join('\n');

const FRAG = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec3 pos, rgt, upv, fwd; uniform vec3 lens; uniform float c;
uniform sampler2D world;
${each((i) => `uniform sampler2D t${i}; uniform vec4 b${i}; uniform vec4 f${i};`)}
uniform vec4 bWorld; // per image: offset of the look-at point inside it, then its size (mercator)
// f: distance where a patch starts to fade out, where it is gone, and how much of the sea it leaves alone
uniform vec3 rel, east; uniform vec4 tgt; // camera minus look-at point; cos/sin of its longitude, cos/sin of its latitude
float atanS(float y, float x){ float r = y / x; return (x > 0. && abs(r) < .1) ? r * (1. - r * r * (1. / 3. - r * r * (.2 - r * r / 7.))) : atan(y, x); }
float atanhS(float x){ float q = x * x; return abs(x) < .1 ? x * (1. + q * (1. / 3. + q * (.2 + q / 7.))) : atanh(clamp(x, -.999999, .999999)); }
out vec4 col;
const float PI = 3.14159265358979;
// smoothstep with reversed edges is undefined in GLSL (and silently zero on Metal)
float fall(float a, float b, float x){ return 1. - smoothstep(a, b, x); }
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float inside(vec2 u, float e){ vec2 a = smoothstep(vec2(0.), vec2(e), u) * smoothstep(vec2(0.), vec2(e), 1. - u); return a.x * a.y; }
// The Sentinel mosaic has hard-edged blocks of different brightness, so take only its fine detail
// (each pixel against the average of the ~12 km around it) and leave the colour to Blue Marble.
vec3 soft(sampler2D t, vec2 u, float lod){
  vec2 h = .5 * exp2(lod) / vec2(textureSize(t, 0));
  return (textureLod(t, u + h, lod) + textureLod(t, u - h, lod) + textureLod(t, u + vec2(h.x, -h.y), lod) + textureLod(t, u + vec2(-h.x, h.y), lod)).rgb * .25;
}
vec3 detail(vec3 q, vec3 around){
  vec3 r = (q + .02) / (around + .02);
  return clamp(pow(mix(r, vec3(dot(r, vec3(.3, .59, .11))), .65), vec3(.85)), .5, 1.7); // mostly light and dark, a little colour
}
void main(){
  vec2 px = vec2(gl_FragCoord.x, ${H}. - gl_FragCoord.y);
  vec3 D = normalize(fwd + rgt * ((px.x - lens.x) / lens.z) + upv * ((lens.y - px.y) / lens.z));
  float b = dot(pos, D), disc = b * b - c;
  // closest approach of the ray, as pixels above the limb
  float tc = max(-b, 1e-4);
  float alt = (length(pos + D * tc) - 1.) / tc * lens.z;
  vec3 sky = mix(vec3(.004, .010, .035), vec3(.010, .030, .105), fall(0., 1500., px.y));
  vec2 g = px / 26.; vec2 id = floor(g);
  float st = hash(id + 7.); vec2 o = vec2(hash(id + 1.3), hash(id + 9.1)) * .8 + .1;
  sky += vec3(.55, .65, .9) * smoothstep(.955, 1., st) * fall(0., .075, length(fract(g) - o));
  float a = max(alt, 0.);
  sky += vec3(.10, .30, .95) * exp(-a / 62.) * .85 + vec3(.06, .16, .55) * exp(-a / 170.) * .55 + vec3(.55, .75, 1.) * exp(-a / 5.) * .85;
  float hit = disc > 0. ? c / (-b + sqrt(disc)) : tc; // the stable root
  vec3 N = normalize(pos + D * hit);
  // Longitude and Mercator y relative to the look-at point: absolute angles run out of
  // 32-bit precision this close to the ground and smear the imagery.
  vec3 Q = rel + D * hit;
  float zz = clamp(tgt.w + Q.z, -.9965, .9965);
  vec2 m = vec2(atanS(dot(Q, east), tgt.z + Q.x * tgt.x + Q.y * tgt.y), -atanhS((zz - tgt.w) / (1. - zz * tgt.w))) / (2. * PI);
  vec2 dx = dFdx(m), dy = dFdy(m);
  vec2 s, u; float w;
  s = bWorld.zw; u = bWorld.xy + m / s; vec3 k = textureGrad(world, u, dx / s, dy / s).rgb;
  k = pow(k, vec3(.92)) * vec3(1.10, 1.08, 1.04);
  float sea = smoothstep(.02, .12, k.b - k.r);
  k = mix(k, k * vec3(.70, 1.12, .80), sea);
  k = mix(max(mix(vec3(dot(k, vec3(.3, .59, .11))), k, 1.18), 0.) * vec3(.97, 1.03, .95), k, sea); // land a little greener
  vec3 ground = k;
${each((i) => `  if (f${i}.y > 0.) { s = b${i}.zw; u = b${i}.xy + m / s; w = inside(u, .12) * fall(f${i}.x, f${i}.y, hit) * (1. - sea * f${i}.z);
    if (w > 0.) { vec4 q = textureGrad(t${i}, u, dx / s, dy / s); k = mix(k, ground * detail(q.rgb, soft(t${i}, u, f${i}.w)), w * q.a); } }`)}
  float nv = clamp(-dot(N, D), 0., 1.);
  k *= mix(.72, 1., smoothstep(0., .5, nv));
  k = mix(k, vec3(.16, .36, .86), pow(1. - nv, 5.) * .85);
  float edge = -alt; // pixels inside the limb
  k += vec3(.45, .68, 1.) * exp(-max(edge, 0.) / 5.) * .7;
  col = vec4(mix(sky, k, fall(-.8, .8, alt) * step(0., disc + 1e-9)), 1.);
}`;
const VERT = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const POOL = 14; // textures kept on the GPU

export class Globe {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private locs = new Map<string, WebGLUniformLocation | null>();
  private prog: WebGLProgram;
  private pool = new Map<string, WebGLTexture>(); // in order of last use
  private aniso: EXT_texture_filter_anisotropic | null;

  constructor(world: TexImageSource) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W; this.canvas.height = H;
    const gl = this.canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('This browser cannot draw the globe because WebGL 2 is turned off or missing.');
    this.gl = gl;
    const prog = (this.prog = gl.createProgram()!);
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      gl.attachShader(prog, s);
    }
    gl.linkProgram(prog); gl.useProgram(prog);
    gl.bindVertexArray(gl.createVertexArray());
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.activeTexture(gl.TEXTURE0);
    this.texture(world, true);
    gl.uniform1i(this.loc('world'), 0);
    for (let i = 0; i < LAYERS; i++) gl.uniform1i(this.loc(`t${i}`), i + 1);
    gl.viewport(0, 0, W, H);
  }
  private loc(n: string) {
    if (!this.locs.has(n)) this.locs.set(n, this.gl.getUniformLocation(this.prog, n));
    return this.locs.get(n)!;
  }
  private texture(img: TexImageSource, wrap = false) {
    const gl = this.gl, t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  }
  draw(c: Cam, patches: { patch: Patch; img: HTMLCanvasElement }[]) {
    const gl = this.gl, { lon, lat, d } = c.look, a = lon * D2R, b = lat * D2R;
    gl.uniform3fv(this.loc('pos'), c.pos); gl.uniform3fv(this.loc('rgt'), c.right); gl.uniform3fv(this.loc('upv'), c.up); gl.uniform3fv(this.loc('fwd'), c.fwd);
    gl.uniform3f(this.loc('lens'), c.cx, c.cy, F); gl.uniform1f(this.loc('c'), c.c);
    gl.uniform3f(this.loc('rel'), -c.fwd[0] * d, -c.fwd[1] * d, -c.fwd[2] * d);
    gl.uniform3f(this.loc('east'), -Math.sin(a), Math.cos(a), 0);
    gl.uniform4f(this.loc('tgt'), Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b));
    const mx = mercX(lon), my = mercY(lat);
    gl.uniform4f(this.loc('bWorld'), mx - Math.floor(mx), my, 1, 1);
    const use = patches.slice(-LAYERS);
    for (let i = 0; i < LAYERS; i++) {
      const q = use[i];
      if (!q) { gl.uniform4f(this.loc(`f${i}`), 0, 0, 0, 0); continue; }
      const { patch: p, img } = q;
      gl.activeTexture(gl.TEXTURE1 + i);
      let t = this.pool.get(p.key);
      if (t) this.pool.delete(p.key); else t = this.texture(img);
      this.pool.set(p.key, t);
      gl.bindTexture(gl.TEXTURE_2D, t);
      const nx = p.nx / p.size, ny = p.ny / p.size, mid = (p.x0 + p.nx / 2) / p.size;
      const x = mx - Math.round(mx - mid); // the copy of the world this patch sits in
      const wide = Math.min(nx, ny) * 2 * Math.PI * Math.cos(b);
      gl.uniform4f(this.loc(`b${i}`), (x - p.x0 / p.size) / nx, (my - p.y0 / p.size) / ny, nx, ny);
      const texelKm = (40075 * Math.cos(b)) / (p.size * 256);
      gl.uniform4f(this.loc(`f${i}`), wide * 2.5, wide * 6, p.z <= 8 ? 0.85 : 0, Math.max(0, Math.log2(12 / texelKm)));
    }
    for (const [k, t] of this.pool) { if (this.pool.size <= POOL) break; gl.deleteTexture(t); this.pool.delete(k); }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  dispose() { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
