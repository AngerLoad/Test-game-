/* THE UPPER CITY — street level above the Undercity.
   1 procedural instancing   2 PBR textures        3 planar reflections
   4 emissive bloom          5 volumetric light    6 colour grading          */
(() => {
"use strict";

/* ---------- overlay, input, loading ---------- */
const root = document.createElement('div');
root.style.cssText = 'position:fixed;inset:0;z-index:999;background:#0a151a;color:#dceaea;font:16px Georgia,serif;touch-action:none';
root.innerHTML = '<div style="position:absolute;top:14px;left:16px;right:16px;text-shadow:0 1px 4px #000;z-index:1">Loading the city…</div>' +
  '<div style="position:absolute;bottom:8px;width:100%;text-align:center;z-index:1"></div>' +
  '<div style="position:absolute;left:50%;top:50%;margin:-3px;width:6px;height:6px;border-radius:3px;background:#ffd58a;z-index:1"></div>';
document.body.append(root);
const [hud, pad] = root.children, keys = {};
let done = false, shoot = () => {};

function onKey(e) {
  if (done) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  const k = e.key.toLowerCase();
  keys[k] = e.type === 'keydown';
  if (k === ' ' && e.type === 'keydown' && !e.repeat) shoot();
}
addEventListener('keydown', onKey, true);
addEventListener('keyup', onKey, true);

for (const [k, label] of [['a', '◀'], ['w', 'Walk'], [' ', 'Fire'], ['s', 'Back'], ['d', '▶']]) {
  const b = document.createElement('button');
  b.textContent = label;
  b.style.cssText = 'padding:12px 18px;margin:3px;background:#0a1418cc;color:#dceaea;border:1px solid #5d7d84';
  b.onpointerdown = () => { keys[k] = true; if (k === ' ') shoot(); };
  b.onpointerup = b.onpointerleave = b.onpointercancel = () => keys[k] = false;
  pad.append(b);
}

const load = path => new Promise((ok, fail) => {
  const s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/three@0.128.0/' + path;
  s.onload = ok;
  s.onerror = () => fail(new Error('Could not load ' + path));
  document.head.append(s);
});
function skip() { done = true; root.remove(); }
function failed(e) {
  console.error(e);
  hud.textContent = 'The 3D city could not load. Tap here to go underground.';
  hud.onclick = skip;
}

(async () => {
  await load('build/three.min.js');
  for (const p of ['objects/Reflector', 'shaders/CopyShader', 'shaders/LuminosityHighPassShader', 'shaders/FXAAShader',
    'postprocessing/EffectComposer', 'postprocessing/ShaderPass', 'postprocessing/UnrealBloomPass'])
    await load('examples/js/' + p + '.js');
  start();
})().catch(failed);

function start() {
const T = THREE, low = matchMedia('(pointer:coarse)').matches;
const R = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
R.setPixelRatio(Math.min(devicePixelRatio, low ? 1 : 1.5));
root.prepend(R.domElement);
const S = new T.Scene(), C = new T.PerspectiveCamera(68, 1, .1, 260);
S.background = new T.Color(0x0a141d);
S.fog = new T.FogExp2(0x0a141d, .017);
C.rotation.order = 'YXZ';
S.add(C);

/* seeded random: the same city every visit */
let seed = 3000;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (a, b) => a + rnd() * (b - a);

/* ---------- 2. PBR textures (albedo, normal, roughness), generated in code ---------- */
function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
function texture(c, srgb) {
  const t = new T.CanvasTexture(c);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.encoding = T.sRGBEncoding;
  return t;
}
/* tileable value noise, several octaves, range 0..1 */
function fbm(size, cells, octaves) {
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++, amp *= .5, cells *= 2) {
    const g = Array.from({ length: cells * cells }, rnd);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x / size * cells, fy = y / size * cells, ix = fx | 0, iy = fy | 0;
      let u = fx - ix, v = fy - iy;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      const at = (a, b) => g[(b % cells) * cells + (a % cells)];
      out[y * size + x] += amp * ((at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - v) +
                                  (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * v);
    }
    total += amp;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}
function paint(size, pixel) {
  return canvas(size, size, g => {
    const img = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const i = y * size + x, [r, gr, b] = pixel(x, y, i);
      img.data.set([r, gr, b, 255], i * 4);
    }
    g.putImageData(img, 0, 0);
  });
}
function normalFromHeight(h, size, strength) {
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)];
  return paint(size, (x, y) => {
    const nx = (at(x - 1, y) - at(x + 1, y)) * strength, ny = (at(x, y + 1) - at(x, y - 1)) * strength;
    const l = Math.hypot(nx, ny, 1);
    return [(nx / l * .5 + .5) * 255, (ny / l * .5 + .5) * 255, (1 / l * .5 + .5) * 255];
  });
}
function surface({ base, vary = 30, rough = .7, bricks = 0, bump = 2 }) {
  const N = 256, big = fbm(N, 4, 4), fine = fbm(N, 32, 3), height = new Float32Array(N * N);
  const joint = (x, y) => {
    if (!bricks) return false;
    const bh = N / bricks, bw = bh * 2, row = y / bh | 0;
    return y % bh < 3 || (x + (row % 2) * bh) % bw < 3;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    height[i] = big[i] * .6 + fine[i] * .5 - (joint(x, y) ? .5 : 0);
  }
  return {
    map: texture(paint(N, (x, y, i) => {
      const k = (big[i] - .5) * vary * 2 + (fine[i] - .5) * vary - (joint(x, y) ? 26 : 0);
      return base.map(c => Math.max(0, Math.min(255, c + k)));
    }), true),
    normalMap: texture(normalFromHeight(height, N, bump)),
    roughnessMap: texture(paint(N, (x, y, i) => {
      const v = Math.max(0, Math.min(1, rough + (big[i] - .5) * .7 + (joint(x, y) ? .2 : 0))) * 255;
      return [v, v, v];
    }))
  };
}
const brick = surface({ base: [120, 82, 68], bricks: 10, rough: .75, bump: 3 });
const concrete = surface({ base: [106, 116, 120], rough: .7 });
const plaster = surface({ base: [70, 96, 98], rough: .8, vary: 40 });
const metal = surface({ base: [105, 115, 122], rough: .4, vary: 22, bump: 1.2 });
const asphalt = surface({ base: [50, 54, 58], rough: .55, vary: 26, bump: 4 });

const pbr = (tex, color, roughness, metalness, extra) => new T.MeshStandardMaterial(Object.assign(
  { color, roughness, metalness }, tex, extra));
/* tile textures by real world size, so scaled instances never look stretched */
function worldUV(mat, scale) {
  mat.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
      vec4 wp = vec4(transformed, 1.0);
      vec3 wn = objectNormal;
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
        wn = mat3(instanceMatrix) * wn;
      #endif
      wp = modelMatrix * wp;
      wn = abs(normalize(mat3(modelMatrix) * wn));
      vUv = (wn.x > .5 ? wp.zy : wn.y > .5 ? wp.xz : wp.xy) * ${scale.toFixed(3)};`);
  };
  mat.customProgramCacheKey = () => 'worlduv' + scale;
  return mat;
}
const walls = [
  worldUV(pbr(brick, 0xffffff, 1, 0), .32),
  worldUV(pbr(concrete, 0xffffff, 1, .05), .28),
  worldUV(pbr(plaster, 0xffffff, 1, 0), .25)
];
const stone = worldUV(pbr(concrete, 0xc8d0d2, .8, .1), .6);
const iron = worldUV(pbr(metal, 0x596268, .9, .85), .8);
const rust = worldUV(pbr(metal, 0x8a5038, 1.3, .55), .9);
const glass = new T.MeshStandardMaterial({ color: 0x05090d, roughness: .08, metalness: .9 });
const carPaint = pbr(metal, 0x1d4a86, .55, .8);

/* environment map so metal and glass have something to reflect */
{
  const env = new T.Scene();
  env.background = new T.Color(0x09131b);
  const panel = (color, k, x, y, z, w, h) => {
    const m = new T.Mesh(new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(k), side: T.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  panel(0xffb066, 4, -8, 3, -2, 2, 3);
  panel(0x55d8ff, 3, 8, 4, 2, 2, 4);
  panel(0x8fb8cc, .5, 0, 10, 0, 12, 12);
  const pm = new T.PMREMGenerator(R);
  S.environment = pm.fromScene(env, .04).texture;
  pm.dispose();
}

/* ---------- 1. procedural instancing ---------- */
const unitBox = new T.BoxGeometry(1, 1, 1), unitCyl = new T.CylinderGeometry(.5, .5, 1, 14);
const batches = new Map(), dummy = new T.Object3D();
function put(geo, mat, x, y, z, w, h, d, ry = 0, color = null) {
  const key = geo.uuid + mat.uuid;
  if (!batches.has(key)) batches.set(key, { geo, mat, items: [] });
  dummy.position.set(x, y, z);
  dummy.rotation.set(0, ry, 0);
  dummy.scale.set(w, h, d);
  dummy.updateMatrix();
  batches.get(key).items.push({ matrix: dummy.matrix.clone(), color });
}
const block = (mat, x, y, z, w, h, d, ry, color) => put(unitBox, mat, x, y, z, w, h, d, ry, color);
const tube = (mat, x, y, z, r, h) => put(unitCyl, mat, x, y, z, r * 2, h, r * 2);
function flush() {
  for (const { geo, mat, items } of batches.values()) {
    const mesh = new T.InstancedMesh(geo, mat, items.length);
    items.forEach((it, i) => { mesh.setMatrixAt(i, it.matrix); if (it.color) mesh.setColorAt(i, it.color); });
    mesh.frustumCulled = false;
    S.add(mesh);
  }
  batches.clear();
}

const glow = new T.MeshBasicMaterial();               /* lit windows: per-instance HDR colour */
const hdr = (hex, k) => new T.Color(hex).multiplyScalar(k);
const lights = [[0xffb45e, 2.6], [0xffd9a0, 1.9], [0x6fd8ff, 1.7], [0xff6fae, 1.6]];

function facade(s, z, depth, h) {
  const face = s * 6;                                  /* plane that looks onto the street */
  for (let y = 4.2; y < h - .9; y += 2.2) {
    const cols = Math.floor(depth / 1.55);
    for (let c = 0; c < cols; c++) {
      const wz = z + (c - (cols - 1) / 2) * 1.55, on = rnd() < .24;
      const [hex, k] = lights[rnd() < .72 ? (rnd() < .7 ? 0 : 1) : (rnd() < .5 ? 2 : 3)];
      block(on ? glow : glass, face - s * .02, y, wz, .08, 1.35, .9, 0, on ? hdr(hex, k * between(.5, 1.1)) : null);
      block(iron, face - s * .08, y, wz, .05, 1.35, .05);          /* mullions */
      block(iron, face - s * .08, y + .1, wz, .05, .05, .9);
      block(stone, face - s * .12, y - .75, wz, .3, .1, 1.1);      /* sill */
      block(stone, face - s * .08, y + .74, wz, .2, .14, 1.05);    /* lintel */
      if (rnd() < .1) block(iron, face - s * .3, y - .45, wz, .45, .4, .7); /* AC unit */
    }
  }
  /* ground floor: shopfront, awning, door */
  block(glass, face - s * .03, 1.35, z - depth * .14, .08, 2.1, depth * .52);
  for (let k = -2; k <= 2; k++) block(iron, face - s * .08, 1.35, z - depth * .14 + k * depth * .13, .08, 2.2, .07);
  block(rnd() < .5 ? rust : iron, face - s * .5, 2.65, z - depth * .14, 1.05, .09, depth * .56);
  block(glow, face - s * .04, 2.45, z - depth * .14, .06, .07, depth * .5, 0, hdr(rnd() < .5 ? 0x45e0ff : 0xffa24a, 2.2));
  block(rust, face - s * .05, 1.15, z + depth * .3, .1, 2.3, 1.2);
}

for (const s of [-1, 1]) for (let i = 0; i < 12; i++) {
  const z = -i * 8 - 1, h = between(9, 18), depth = 7.3, m = walls[(rnd() * 3) | 0];
  block(m, s * 9, h / 2, z, 6, h, depth);
  block(stone, s * 9, h + .12, z, 6.5, .3, depth + .35);              /* cornice */
  block(stone, s * 9, 3.15, z, 6.25, .25, depth + .15);
  block(stone, s * 5.92, h / 2, z + depth / 2 - .15, .28, h, .3);     /* pilaster */
  tube(rust, s * 5.82, h / 2, z - depth / 2 + .25, .08, h);           /* drain pipe */
  facade(s, z, depth, h);
  if (i % 3 === 1) {                                                   /* balcony */
    block(iron, s * 5.5, 5.05, z, 1, .12, 3.4);
    for (let k = -1.6; k <= 1.65; k += .32) block(iron, s * 5.05, 5.55, z + k, .04, .9, .04);
    block(iron, s * 5.05, 6.02, z, .07, .07, 3.4);
  }
  tube(iron, s * between(7, 10), h + 1.1, z + between(-2, 2), .8, 1.5); /* water tank */
  tube(iron, s * 7.2, h + 1.6, z - 2, .04, 3);                          /* aerial */
}
/* distant skyline */
for (let i = 0; i < (low ? 110 : 240); i++) {
  const s = rnd() < .5 ? -1 : 1, x = s * between(15, 55), z = between(-150, 15), h = between(10, 42), w = between(3, 8);
  block(walls[1], x, h / 2, z, w, h, w);
  for (let k = 0; k < 9; k++) if (rnd() < .6)
    block(glow, x - s * (w / 2 + .03), between(3, h - 1), z + between(-.4, .4) * w, .05, .5, .35, 0, hdr(lights[(rnd() * 3) | 0][0], 1.4));
}
/* kerbs, bins, crates, litter, overhead cables */
for (const s of [-1, 1]) {
  block(stone, s * 5.35, .09, -44, 1.3, .18, 96);
  for (let i = 0; i < 22; i++) {
    const z = between(-88, -3), x = s * between(5.1, 5.6);
    if (rnd() < .5) { tube(rust, x, .65, z, .3, .95); tube(iron, x, 1.16, z, .33, .07); }
    else block(rnd() < .5 ? rust : iron, x, .48, z, .6, .6, .6, between(0, 1.5));
  }
}
for (let i = 0; i < 160; i++) block(stone, between(-4.8, 4.8), .03, between(-90, 0), between(.04, .18), .03, between(.04, .22), between(0, 3));
for (let z = -9; z > -90; z -= 9) for (let k = -6; k < 6; k++) {
  const sag = x => 7.6 + x * x * .028;
  const m = new T.Matrix4(), a = new T.Vector3(k, sag(k), z), b = new T.Vector3(k + 1, sag(k + 1), z);
  dummy.position.copy(a).add(b).multiplyScalar(.5);
  dummy.rotation.set(0, 0, Math.atan2(b.y - a.y, b.x - a.x));
  dummy.scale.set(a.distanceTo(b), .025, .025);
  dummy.updateMatrix(); m.copy(dummy.matrix);
  if (!batches.has('cable')) batches.set('cable', { geo: unitBox, mat: iron, items: [] });
  batches.get('cable').items.push({ matrix: m, color: null });
}

/* ---------- street lamps ---------- */
const bulb = new T.MeshBasicMaterial({ color: hdr(0xffc27a, 5) }), ball = new T.SphereGeometry(.17, 14, 10);
const lampPos = [];
for (let i = 0; i < 7; i++) {
  const s = i % 2 ? 1 : -1, z = -i * 11 - 7, x = s * 4.6;
  tube(iron, x, 2.2, z, .09, 4.4);
  tube(iron, x, 4.58, z, .26, .24);
  const b = new T.Mesh(ball, bulb); b.position.set(x, 4.3, z); S.add(b);
  const l = new T.PointLight(0xffa85a, 1.7, 14, 2); l.position.set(x - s * .4, 4.1, z); S.add(l);
  lampPos.push(new T.Vector3(x, 4.3, z));
}
flush();

/* ---------- neon signs ---------- */
function sign(text, color, x, y, z, vertical) {
  const n = [...text].length;
  const c = canvas(vertical ? 96 : 80 * n, vertical ? 80 * n : 96, (g, w, h) => {
    g.font = 'bold 60px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#fff'; g.shadowColor = '#fff'; g.shadowBlur = 8;
    if (vertical) [...text].forEach((l, i) => g.fillText(l, w / 2, 40 + i * 80));
    else g.fillText(text, w / 2, h / 2);
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.strokeRect(6, 6, w - 12, h - 12);
  });
  const h = vertical ? n * .85 : .9, w = vertical ? 1 : n * .6;
  const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial(
    { map: texture(c, true), color: hdr(color, 3), transparent: true, side: T.DoubleSide, depthWrite: false }));
  m.position.set(x, y, z);
  S.add(m);
  return m;
}
sign('HOTEL', 0xff4038, 5.1, 6.2, -30, true);
sign('BAR', 0x2fe6ff, -5.1, 5, -17, true);
sign('RADIO', 0xff3fa8, -5.1, 6, -52, true);
sign('CLOCKS', 0xffb52e, 5.1, 4.8, -63, true);
sign('NOODLES', 0x46ffa0, -5.85, 3.55, -35, false).rotation.y = Math.PI / 2;
sign('3000 M', 0x2fe6ff, 5.85, 3.55, -12, false).rotation.y = -Math.PI / 2;
const red = new T.PointLight(0xff3a30, 2.2, 15, 2); red.position.set(4.4, 5, -30); S.add(red);
const blue = new T.PointLight(0x2fd6ff, 1.8, 14, 2); blue.position.set(-4.4, 4.6, -17); S.add(blue);
const pink = new T.PointLight(0xff3fa8, 1.6, 14, 2); pink.position.set(-4.4, 5.4, -52); S.add(pink);

/* ---------- car, lighthouse ---------- */
const box = (w, h, d, m, x, y, z, p = S) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, y, z); p.add(o); return o; };
const cyl = (a, b, h, m, x, y, z, p = S) => { const o = new T.Mesh(new T.CylinderGeometry(a, b, h, 14), m); o.position.set(x, y, z); p.add(o); return o; };
const car = new T.Group();
box(2, .65, 3.8, carPaint, 0, .78, 0, car);
box(1.75, .75, 1.9, carPaint, 0, 1.45, .4, car);
box(1.8, .5, 1.6, glass, 0, 1.52, .4, car);
for (const a of [-1, 1]) {
  for (const b of [-1.3, 1.3]) cyl(.45, .45, .3, iron, a * 1.02, .45, b, car).rotation.z = Math.PI / 2;
  box(.34, .18, .08, new T.MeshBasicMaterial({ color: hdr(0xfff0cc, 4) }), a * .65, .9, -1.92, car);
  box(.34, .14, .08, new T.MeshBasicMaterial({ color: hdr(0xff2015, 3) }), a * .65, .9, 1.92, car);
}
car.position.set(3.5, -.1, -23); car.rotation.set(0, .35, .05); S.add(car);

const towerMat = pbr(concrete, 0x9fb0b4, 1, 0, { fog: false }), capMat = pbr(metal, 0x4a555a, .8, .7, { fog: false });
cyl(2, 3.4, 22, towerMat, 0, 11, -96);
cyl(2.6, 2.6, .5, capMat, 0, 22, -96);
cyl(1.3, 1.3, 2, new T.MeshBasicMaterial({ color: hdr(0xdff6ff, 3), fog: false }), 0, 23.3, -96);
cyl(0, 1.8, 1.6, capMat, 0, 25.1, -96);
box(12, 6, 6, towerMat, 0, 3, -97);
box(2.2, 3.4, .3, capMat, 0, 1.7, -93.9);
box(2.6, .12, .1, new T.MeshBasicMaterial({ color: hdr(0x45e0ff, 4) }), 0, 3.55, -93.8);

S.add(new T.HemisphereLight(0x6f93b0, 0x120d0b, .2));
const moon = new T.DirectionalLight(0x7fa8d0, .35); moon.position.set(-4, 14, 8); S.add(moon);

/* ---------- 3. planar reflections: mirror under wet, puddled asphalt ---------- */
const floorGeo = new T.PlaneGeometry(40, 150);
const res = low ? 512 : 1024;
const mirror = new T.Reflector(floorGeo, {
  textureWidth: res, textureHeight: res, clipBias: .003,
  shader: {
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, time: { value: 0 } },
    vertexShader: `uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 wp;
      void main(){ vUv = textureMatrix * vec4(position,1.); wp = (modelMatrix * vec4(position,1.)).xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform sampler2D tDiffuse; uniform float time; varying vec4 vUv; varying vec3 wp;
      void main(){
        vec2 uv = vUv.xy / vUv.w;
        vec2 ripple = vec2(sin(wp.z*7.+time*3.)+sin(wp.x*11.-time*2.3), sin(wp.x*8.+time*2.7)+sin(wp.z*13.+time*1.9)) * .0012;
        vec3 sum = vec3(0.);
        for(int i=-3;i<=3;i++) sum += texture2D(tDiffuse, uv + ripple + vec2(0., float(i)*.0025)).rgb * (4.-abs(float(i)));
        gl_FragColor = vec4(sum/16., 1.);
      }`
  }
});
mirror.getRenderTarget().texture.type = T.HalfFloatType; /* keep bright lights bright in reflections */
mirror.rotation.x = -Math.PI / 2;
mirror.position.z = -55;
S.add(mirror);
const puddle = fbm(256, 5, 4);
const wetMask = texture(paint(256, (x, y, i) => {
  const t = Math.max(0, Math.min(1, (puddle[i] - .53) / .09));
  const v = (.96 - .84 * t) * 255;             /* dry 96% opaque, puddle 12% */
  return [v, v, v];
}));
wetMask.repeat.set(2, 7);
for (const t of [asphalt.map, asphalt.normalMap, asphalt.roughnessMap]) t.repeat.set(10, 38);
const road = new T.Mesh(floorGeo, pbr(asphalt, 0x6a6e74, .9, .1, { alphaMap: wetMask, transparent: true, normalScale: new T.Vector2(.45, .45) }));
road.rotation.x = -Math.PI / 2;
road.position.set(0, .012, -55);
S.add(road);
/* In three r128 alphaMap shares the main UVs, so give it its own repeat in the shader */
road.material.onBeforeCompile = sh => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>',
    'diffuseColor.a *= texture2D( alphaMap, vUv * vec2(.2, .1842) ).g;');
};

/* ---------- notes, ghosts, gun, rain ---------- */
const notes = [[-3, -18, '“Adrian, don’t look at the clocks.”'], [3, -40, '“Every clock here keeps a different year.”'],
  [-2, -62, '“The lift under the lighthouse goes down to us.”']].map(([x, z, s]) => {
  const m = box(.4, .55, .04, new T.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffc040, emissiveIntensity: 1.8 }), x, 1.1, z);
  return { m, s };
});
function rim(m) {
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>',
      '#include <dithering_fragment>\ngl_FragColor.rgb += vec3(.25,.75,.95)*pow(1.-abs(dot(normal,normalize(vViewPosition))),3.)*1.3;');
  };
  return m;
}
const ghosts = [[1, -30], [-2, -48], [2, -70]].map(([x, z]) => {
  const o = new T.Group(), m = rim(new T.MeshStandardMaterial({ color: 0x0d1315, roughness: .5, metalness: .2 }));
  cyl(.2, .36, 1.3, m, 0, 1.25, 0, o);
  const head = new T.Mesh(new T.SphereGeometry(.23, 20, 14), m); head.position.y = 2.12; o.add(head);
  for (const a of [-1, 1]) {
    cyl(.06, .05, 1.2, m, a * .37, 1.2, 0, o).rotation.z = a * .13;
    cyl(.09, .06, .75, m, a * .14, .36, 0, o);
  }
  o.position.set(x, 0, z); S.add(o);
  return { o, hp: 2 };
});
const gun = new T.Group();
box(.09, .11, .45, iron, 0, 0, 0, gun);
box(.08, .2, .1, rust, 0, -.13, .14, gun);
cyl(.03, .03, .2, iron, 0, .01, -.3, gun).rotation.x = Math.PI / 2;
gun.scale.setScalar(.32); gun.position.set(.19, -.17, -.55); C.add(gun);
const muzzle = new T.PointLight(0xffc070, 0, 9); muzzle.position.set(.28, -.2, -1.1); C.add(muzzle);

const drops = low ? 1200 : 2600, rp = new Float32Array(drops * 6);
for (let i = 0; i < drops; i++) {
  const x = between(-12, 12), y = between(0, 14), z = between(-15, 15);
  rp.set([x, y, z, x, y + .28, z], i * 6);
}
const rainGeo = new T.BufferGeometry();
rainGeo.setAttribute('position', new T.BufferAttribute(rp, 3));
const rain = new T.LineSegments(rainGeo, new T.LineBasicMaterial({ color: 0x9fc4cc, transparent: true, opacity: .28, depthWrite: false }));
rain.frustumCulled = false;
S.add(rain);

/* ---------- post processing ---------- */
const rtOpts = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter };
const sceneRT = new T.WebGLRenderTarget(1, 1, rtOpts);
sceneRT.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType);
const fsVert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }';

/* ---------- 5. volumetric light: ray march through lamp cones, stopped by scene depth ---------- */
const vol = new T.ShaderPass(new T.ShaderMaterial({
  defines: { STEPS: low ? 20 : 40, LAMPS: lampPos.length },
  uniforms: {
    tScene: { value: null }, tDepth: { value: null }, lamp: { value: lampPos }, time: { value: 0 },
    invProj: { value: new T.Matrix4() }, camWorld: { value: new T.Matrix4() }, beam: { value: new T.Vector3(1, 0, 0) }
  },
  vertexShader: fsVert,
  fragmentShader: `
    uniform sampler2D tScene, tDepth; uniform mat4 invProj, camWorld; uniform vec3 lamp[LAMPS], beam; uniform float time; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 v = invProj * vec4(vUv*2.-1., texture2D(tDepth, vUv).x*2.-1., 1.);
      vec3 end = (camWorld * vec4(v.xyz/v.w, 1.)).xyz, eye = camWorld[3].xyz;
      vec3 dir = normalize(end - eye);
      float dist = length(end - eye);
      float far = min(dist, 55.), stepLen = far/float(STEPS), t = stepLen*hash(vUv+fract(time));
      vec3 light = vec3(0.);
      for(int i=0;i<STEPS;i++){
        vec3 p = eye + dir*t;
        float mist = .75 + .25*sin(p.x*1.3+time*.6)*sin(p.z*.9-time*.4)*sin(p.y*1.7);
        for(int j=0;j<LAMPS;j++){
          vec3 d = p - lamp[j]; float r2 = dot(d,d);
          if(r2 > 40.) continue;
          float cone = smoothstep(.62, .92, -d.y/sqrt(r2+.0001));
          light += vec3(1.,.62,.28) * (cone*.9 + .06) / (1. + r2*.35) * mist * stepLen * .06;
        }
        t += stepLen;
      }
      /* rotating lighthouse beam: closest distance between the view ray and the beam */
      vec3 o = vec3(0.,23.3,-96.), w = eye - o;
      float b = dot(dir,beam), d0 = dot(dir,w), e0 = dot(beam,w);
      float s = clamp((e0 - b*d0) / max(1.-b*b, .001), 0., 70.);
      float tr = clamp(dot(o + beam*s - eye, dir), 0., dist);
      float gap = length(eye + dir*tr - (o + beam*s)), width = .35 + s*.07;
      light += vec3(.55,.82,1.) * exp(-gap*gap/(width*width)) * smoothstep(70., 0., s) * smoothstep(0., 3., s) * .45;
      gl_FragColor = vec4(texture2D(tScene, vUv).rgb + light, 1.);
    }`
}), 'none');
vol.material.uniforms.lamp.value = lampPos;

/* ---------- 6. colour grading: ACES tone map, teal shadows, warm highlights ---------- */
const grade = new T.ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: fsVert,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
    void main(){
      vec2 q = vUv - .5;
      vec2 ca = q * dot(q,q) * .006;
      vec3 c = vec3(texture2D(tDiffuse, vUv+ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-ca).b);
      c = pow(aces(c*.78), vec3(1./2.2));
      float l = dot(c, vec3(.2126,.7152,.0722));
      c += vec3(-.022,.012,.032) * (1.-smoothstep(0.,.55,l));
      c += vec3(.038,.012,-.028) * smoothstep(.45,1.,l);
      c = mix(vec3(l), c, 1.1);
      c = (c-.5)*1.07 + .5;
      c *= 1. - dot(q,q)*.75;
      c += (fract(sin(dot(vUv+fract(time), vec2(12.9898,78.233)))*43758.5453)-.5)*.025;
      gl_FragColor = vec4(c, 1.);
    }`
});

/* ---------- 4. emissive bloom: only values above the threshold glow ---------- */
const composer = new T.EffectComposer(R, new T.WebGLRenderTarget(1, 1, rtOpts));
const bloom = new T.UnrealBloomPass(new T.Vector2(256, 256), .8, .55, .85);
const fxaa = new T.ShaderPass(T.FXAAShader);
composer.addPass(vol);
composer.addPass(bloom);
composer.addPass(grade);
composer.addPass(fxaa);

function size() {
  const w = innerWidth, h = innerHeight, pr = R.getPixelRatio();
  R.setSize(w, h);
  composer.setPixelRatio(pr);
  composer.setSize(w, h);
  sceneRT.setSize(w * pr | 0, h * pr | 0);
  fxaa.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));
  C.aspect = w / h;
  C.updateProjectionMatrix();
}
size();
addEventListener('resize', size);

/* ---------- game ---------- */
const bits = [], bit = new T.SphereGeometry(.035, 6, 4);
const spark = new T.MeshBasicMaterial({ color: hdr(0xffc66a, 4) }), splash = new T.MeshBasicMaterial({ color: 0xbfe6ee });
let shake = 0, msg = 'The city was erased. Find three notes and reach the lighthouse. Space fires.',
  until = 9, got = 0, t = 0, cool = 0, hp = 100, yaw = 0;
const ray = new T.Raycaster();
C.position.set(0, 1.7, 0);

shoot = () => {
  if (cool > 0) return;
  cool = .4; shake = .12; muzzle.intensity = 5;
  S.updateMatrixWorld();
  ray.setFromCamera({ x: 0, y: 0 }, C);
  const hit = ray.intersectObjects(S.children.filter(o => o !== C && o !== rain && o !== mirror), true)[0];
  if (!hit) return;
  const gh = ghosts.find(q => q.o === hit.object.parent && q.hp > 0), wet = hit.object === road;
  for (let i = 0; i < 24; i++) {
    const m = new T.Mesh(bit, wet ? splash : spark);
    m.position.copy(hit.point); S.add(m);
    bits.push({ m, l: .7, v: new T.Vector3((Math.random() - .5) * 4, Math.random() * 4, (Math.random() - .5) * 4) });
  }
  if (gh) {
    gh.o.position.z -= 1.2;
    if (!--gh.hp) { S.remove(gh.o); msg = 'The Absent forgets itself.'; until = t + 4; }
  }
};

function close() {
  done = true;
  R.setAnimationLoop(null);
  removeEventListener('resize', size);
  sceneRT.dispose();
  R.dispose();
  R.forceContextLoss();
  skip();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
  last = now; t += dt; cool -= dt;
  yaw += ((keys.a || keys.arrowleft ? 1 : 0) - (keys.d || keys.arrowright ? 1 : 0)) * 1.7 * dt;
  const v = ((keys.w || keys.arrowup ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0)) * (keys.shift ? 7 : 4) * dt, p = C.position;
  p.x = Math.max(-4, Math.min(4, p.x - Math.sin(yaw) * v));
  p.z = Math.max(-90, Math.min(2, p.z - Math.cos(yaw) * v));
  shake *= .86; muzzle.intensity *= .7;
  C.rotation.set((Math.random() - .5) * shake * .2, yaw, 0);
  p.y = 1.7 + (v ? Math.sin(t * 9) * .04 : 0);
  gun.position.z = -.55 + shake * .5;

  for (const q of ghosts) if (q.hp > 0) {
    const dx = p.x - q.o.position.x, dz = p.z - q.o.position.z, d = Math.hypot(dx, dz);
    q.o.rotation.y = Math.atan2(dx, dz);
    if (d < 14 && d > 1) { q.o.position.x += dx / d * 1.1 * dt; q.o.position.z += dz / d * 1.1 * dt; }
    if (d < 1.3) hp -= 18 * dt;
  }
  if (hp <= 0) { hp = 100; p.set(0, 1.7, 0); yaw = 0; msg = 'You forgot yourself. You wake at the start of the street.'; until = t + 5; }
  for (const q of notes) if (q.m.visible) {
    q.m.rotation.y = t;
    if (Math.hypot(q.m.position.x - p.x, q.m.position.z - p.z) < 1.6) { q.m.visible = false; got++; msg = q.s; until = t + 6; }
  }
  for (let i = bits.length; i--;) {
    const b = bits[i];
    b.v.y -= 9 * dt; b.m.position.addScaledVector(b.v, dt);
    if ((b.l -= dt) < 0) { S.remove(b.m); bits.splice(i, 1); }
  }
  for (let i = 1; i < rp.length; i += 6) {
    let y = rp[i] - 14 * dt;
    if (y < 0) y += 14;
    rp[i] = y; rp[i + 3] = y + .28;
  }
  rainGeo.attributes.position.needsUpdate = true;
  rain.position.z = p.z;

  if (p.z < -88) {
    if (got < 3) { msg = 'The lift needs all three notes.'; until = t + 3; }
    else return close();
  }
  hud.textContent = `The Upper City · Notes ${got}/3 · Identity ${hp | 0}%${t < until ? ' — ' + msg : ''}`;

  mirror.material.uniforms.time.value = t;
  C.updateMatrixWorld();
  const u = vol.material.uniforms;
  u.tScene.value = sceneRT.texture;
  u.tDepth.value = sceneRT.depthTexture;
  u.invProj.value.copy(C.projectionMatrixInverse);
  u.camWorld.value.copy(C.matrixWorld);
  u.beam.value.set(Math.cos(t * .5), 0, -Math.sin(t * .5));
  u.time.value = grade.material.uniforms.time.value = t;

  R.setRenderTarget(sceneRT);
  R.render(S, C);
  R.setRenderTarget(null);
  composer.render(dt);
}
R.setAnimationLoop(n => {
  if (done) return;
  try { frame(n); }
  catch (e) { R.setAnimationLoop(null); failed(e); }
});
}
})();
