/* THE UPPER CITY — the abandoned, post-apocalyptic street above the Undercity.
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
let done = false, shoot = () => {}, wake = () => {}, press = () => {};
root.addEventListener('pointerdown', () => wake());

function onKey(e) {
  if (done) return;
  e.stopImmediatePropagation();
  e.preventDefault();
  const k = e.key.toLowerCase();
  keys[k] = e.type === 'keydown';
  if (e.type === 'keydown') { wake(); if (!e.repeat) press(k); }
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

const load = (path, local) => new Promise((ok, fail) => {
  const s = document.createElement('script');
  s.src = local ? path : 'https://cdn.jsdelivr.net/npm/three@0.128.0/' + path;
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
    'loaders/GLTFLoader', 'utils/SkeletonUtils', 'postprocessing/EffectComposer', 'postprocessing/ShaderPass', 'postprocessing/UnrealBloomPass'])
    await load('examples/js/' + p + '.js');
  await load('city-models.js', true);
  await load('people.js', true);
  const loader = new THREE.GLTFLoader(), models = {};
  await Promise.all(Object.entries(window.CITY_MODELS).map(([name, data]) => new Promise((ok, no) =>
    loader.parse(Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer, '', g => { models[name] = g; ok(); }, no))));
  for (const [name, d] of Object.entries(window.PEOPLE)) {
    const bytes = Uint8Array.from(atob(d.glb), c => c.charCodeAt(0)).buffer;
    models[name] = await new Promise((ok, no) => loader.parse(bytes, '', ok, no));
    const image = (data, type) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = `data:image/${type};base64,${data}`; });
    models[name].images = {};
    for (const k of ['body', 'bodyN', 'head', 'headN', 'opacity']) models[name].images[k] = await image(d[k], k === 'opacity' ? 'png' : 'jpeg');
  }
  start(models);
})().catch(failed);

function start(models) {
const T = THREE, low = matchMedia('(pointer:coarse)').matches;
const R = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
R.setPixelRatio(Math.min(devicePixelRatio, low ? 1 : 1.5));
root.prepend(R.domElement);
const S = new T.Scene(), C = new T.PerspectiveCamera(68, 1, .1, 260);
S.background = new T.Color(0x151715);
S.fog = new T.FogExp2(0x151715, .056);
C.rotation.order = 'YXZ';
S.add(C);

/* seeded random: the same city every visit */
let seed = 3000;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (a, b) => a + rnd() * (b - a);
/* horror details use their own sequence, so no building moves */
let seed2 = 666;
const r2 = () => (seed2 = (seed2 * 16807) % 2147483647) / 2147483647;
const b2 = (a, b) => a + r2() * (b - a);
const windows = [];

/* ---------- city plan ---------- */
const END = -140;                       /* far end of the main street */
const LZ = -262;                        /* lighthouse centre */
const RZ = -156;                        /* roundabout centre */
const COAST = -192;                     /* the sea starts here; the lighthouse stands on an island beyond it */
const CROSS = [3, 8, 13];               /* building slots left empty to make cross streets */
const CROSS_Z = CROSS.map(i => -i * 8 - 1);
const inGap = z => CROSS_Z.some(c => Math.abs(z - c) < 5);
const WALK = [                          /* [minX, maxX, minZ, maxZ] */
  [-4.6, 4.6, END - 2, 2],                                   /* main street */
  [-17.4, -12.6, COAST + .9, 2], [12.6, 17.4, COAST + .9, 2],                /* back streets */
  ...CROSS_Z.map(z => [-17.4, 17.4, z - 3.8, z + 3.8]),      /* cross streets */
  [-17.4, 17.4, COAST + .9, END - .4],                       /* lighthouse plaza */
  [-3.4, 3.4, LZ + 9, COAST + 2],                             /* bridge */
  [-9, 9, LZ - 9, LZ + 10]                                   /* lighthouse island */
];
const solids = [];                      /* things inside the walkable area that block */
const solid = (x, z, w, d) => { const q = { x, z, w: w / 2 + .3, d: d / 2 + .3, on: true }; solids.push(q); return q; };
const free = (x, z) => WALK.some(([a, b, c, d]) => x >= a && x <= b && z >= c && z <= d) &&
  !solids.some(q => q.on && Math.abs(x - q.x) < q.w && Math.abs(z - q.z) < q.d);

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

function facade(s, z, depth, h, face = s * 6) {       /* face: plane that looks onto a street */
  for (let y = 4.2; y < h - .9; y += 2.2) {
    const cols = Math.floor(depth / 1.55);
    for (let c = 0; c < cols; c++) {
      const wz = z + (c - (cols - 1) / 2) * 1.55, on = rnd() < .24;
      const [hex, k] = lights[rnd() < .72 ? (rnd() < .7 ? 0 : 1) : (rnd() < .5 ? 2 : 3)];
      const colour = on ? hdr(hex, k * between(.5, 1.1)) : null, alive = on && r2() < .2;
      if (alive) colour.lerp(new T.Color(0xc9a24a), .6).multiplyScalar(.6);
      block(alive ? glow : glass, face - s * .02, y, wz, .08, 1.35, .9, 0, alive ? colour : null);
      windows.push({ s, x: face, y, z: wz, lit: alive });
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
  block(glow, face - s * .04, 2.45, z - depth * .14, .06, .07, depth * .5, 0, hdr(rnd() < .5 ? 0x45e0ff : 0xffa24a, 2.2).multiplyScalar(r2() < .15 ? .4 : .02));
  block(rust, face - s * .05, 1.15, z + depth * .3, .1, 2.3, 1.2);
}

for (const s of [-1, 1]) for (let i = 0; i < 18; i++) {
  if (CROSS.includes(i)) continue;
  const z = -i * 8 - 1, h = between(9, 18), depth = 7.3, m = walls[(rnd() * 3) | 0];
  block(m, s * 9, h / 2, z, 6, h, depth);
  block(stone, s * 9, h + .12, z, 6.5, .3, depth + .35);              /* cornice */
  block(stone, s * 9, 3.15, z, 6.25, .25, depth + .15);
  block(stone, s * 5.92, h / 2, z + depth / 2 - .15, .28, h, .3);     /* pilaster */
  tube(rust, s * 5.82, h / 2, z - depth / 2 + .25, .08, h);           /* drain pipe */
  facade(s, z, depth, h);
  facade(-s, z, depth, h, s * 12);                                    /* windows onto the back street */
  const h2 = between(8, 16), m2 = walls[(rnd() * 3) | 0];             /* outer row */
  block(m2, s * 21, h2 / 2, z, 6, h2, depth);
  block(stone, s * 21, h2 + .12, z, 6.5, .3, depth + .35);
  facade(s, z, depth, h2, s * 18);
  if (i % 3 === 1) {                                                   /* balcony */
    block(iron, s * 5.5, 5.05, z, 1, .12, 3.4);
    for (let k = -1.6; k <= 1.65; k += .32) block(iron, s * 5.05, 5.55, z + k, .04, .9, .04);
    block(iron, s * 5.05, 6.02, z, .07, .07, 3.4);
  }
  tube(iron, s * between(7, 10), h + 1.1, z + between(-2, 2), .8, 1.5); /* water tank */
  tube(iron, s * 7.2, h + 1.6, z - 2, .04, 3);                          /* aerial */
}
/* close off the outer row behind the cross streets and around the plaza */
for (const s of [-1, 1]) {
  for (const z of CROSS_Z) block(walls[1], s * 21, 5, z, 6, 10, 8.7);
  for (let z = END - 8; z > COAST + 14; z -= 8) { const h = between(8, 14); block(walls[(rnd() * 3) | 0], s * 21, h / 2, z, 6, h, 8); facade(s, z, 7.3, h, s * 18); }
}
/* distant skyline */
for (let i = 0; i < (low ? 110 : 240); i++) {
  const s = rnd() < .5 ? -1 : 1, x = s * between(30, 68), z = between(COAST + 6, 15), h = between(10, 42), w = between(3, 8);
  block(walls[1], x, h / 2, z, w, h, w);
  for (let k = 0; k < 9; k++) if (rnd() < .6)
    block(glow, x - s * (w / 2 + .03), between(3, h - 1), z + between(-.4, .4) * w, .05, .5, .35, 0, hdr(lights[(rnd() * 3) | 0][0], 1.4).multiplyScalar(r2() < .08 ? .5 : .015));
}
/* kerbs, bins, crates, litter, overhead cables */
for (const s of [-1, 1]) {
  block(stone, s * 5.35, .09, -68, 1.3, .18, 144);
  for (let i = 0; i < 34; i++) {
    const z = between(-138, -3), x = s * between(5.1, 5.6);
    if (rnd() < .5) { tube(rust, x, .65, z, .3, .95); tube(iron, x, 1.16, z, .33, .07); }
    else block(rnd() < .5 ? rust : iron, x, .48, z, .6, .6, .6, between(0, 1.5));
  }
}
for (let i = 0; i < 260; i++) block(stone, between(-4.8, 4.8), .03, between(END, 0), between(.04, .18), .03, between(.04, .22), between(0, 3));
for (let z = -9; z > END; z -= 9) for (let k = -6; k < 6; k++) {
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
const lampPos = [], lamps = [];
const posts = [
  ...Array.from({ length: 8 }, (_, i) => [(i % 2 ? 1 : -1) * 4.6, -i * 18 - 7, i % 2 ? 1 : -1]),
  [-16.8, -96, -1], [16.8, -48, 1], [-8, END - 6, -1], [8, END - 6, 1]
];
for (let i = 0; i < posts.length; i++) {
  const [x, z, s] = posts[i];
  solid(x, z, .2, .2);
  tube(iron, x, 2.2, z, .09, 4.4);
  tube(iron, x, 4.58, z, .26, .24);
  const b = new T.Mesh(ball, bulb.clone()); b.position.set(x, 4.3, z); S.add(b);
  const l = new T.PointLight(0xffa85a, 1.7, 14, 2); l.position.set(x - s * .4, 4.1, z); S.add(l);
  lampPos.push(new T.Vector3(x, 4.3, z));
  lamps.push({ bulb: b.material, base: bulb.color, light: l, dead: i === 3, nervous: i === 1 || i === 4 || i === 6, level: 1 });
}
flush();

/* ---------- neon signs ---------- */
const signs = [];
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
  signs.push({ mat: m.material, base: m.material.color.clone().lerp(new T.Color(1.2, 1.1, .9), .35), seed: signs.length * 7.3 });
  return m;
}
sign('HOTEL', 0xff4038, 5.1, 6.2, -30, true);
sign('BAR', 0x2fe6ff, -5.1, 5, -17, true);
sign('RADIO', 0xff3fa8, -5.1, 6, -52, true);
sign('CLOCKS', 0xffb52e, 5.1, 4.8, -56, true);
sign('NOODLES', 0x46ffa0, -5.85, 3.55, -35, false).rotation.y = Math.PI / 2;
sign('3000 M', 0x2fe6ff, 5.85, 3.55, -12, false).rotation.y = -Math.PI / 2;
const red = new T.PointLight(0xff2a1c, 1.1, 13, 2); red.position.set(4.4, 5, -30); S.add(red);
const blue = new T.PointLight(0x6f9a88, .7, 12, 2); blue.position.set(-4.4, 4.6, -17); S.add(blue);
const pink = new T.PointLight(0x9a2a30, .8, 12, 2); pink.position.set(-4.4, 5.4, -52); S.add(pink);

/* ---------- car, lighthouse ---------- */
const box = (w, h, d, m, x, y, z, p = S) => { const o = new T.Mesh(new T.BoxGeometry(w, h, d), m); o.position.set(x, y, z); p.add(o); return o; };
const cyl = (a, b, h, m, x, y, z, p = S) => { const o = new T.Mesh(new T.CylinderGeometry(a, b, h, 14), m); o.position.set(x, y, z); p.add(o); return o; };
/* true bounds: rigged meshes must be measured after the skeleton has posed them */
function bounds(obj) {
  const b = new T.Box3(), v = new T.Vector3();
  obj.updateMatrixWorld(true);
  obj.traverse(n => {
    if (!n.isMesh) return;
    if (n.isSkinnedMesh) n.skeleton.update();
    const p = n.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      if (n.isSkinnedMesh) n.boneTransform(i, v);
      b.expandByPoint(v.applyMatrix4(n.matrixWorld));
    }
  });
  return b;
}
/* scale a loaded model to a real size, centre it and stand it on the ground */
function fit(name, size, axis, object) {
  const model = object || models[name].scene, holder = new T.Group();
  holder.add(model);
  const b = bounds(holder), dim = b.getSize(new T.Vector3()), mid = b.getCenter(new T.Vector3());
  const k = size / (axis === 'long' ? Math.max(dim.x, dim.z) : dim[axis]);
  model.scale.multiplyScalar(k);
  model.position.multiplyScalar(k).sub(new T.Vector3(mid.x * k, b.min.y * k, mid.z * k));
  return holder;
}
function car(name, x, z, turn) {
  const o = fit(name, 4.1, 'long'), dim = new T.Box3().setFromObject(o).getSize(new T.Vector3());
  o.rotation.y = turn + (dim.x > dim.z ? Math.PI / 2 : 0);
  o.position.set(x, 0, z);
  S.add(o);
  return o;
}
car('muscle', 3.5, -23, .3);
car('police', -3.5, -56, Math.PI - .2);

const towerMat = pbr(concrete, 0x9fb0b4, 1, 0, { fog: false }), capMat = pbr(metal, 0x4a555a, .8, .7, { fog: false });
/* the tower starts above an open ground floor, so there is a real room to walk into */
cyl(2, 3.15, 17.8, towerMat, 0, 13.1, LZ);
/* a square room with a doorway in each of its four walls */
const red_ = new T.MeshBasicMaterial({ color: hdr(0xc0261c, 1.6) }), wood_ = new T.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 1 });
/* side = outward direction [x, z] of each wall */
const entrances = [[0, 1], [-1, 0], [1, 0], [0, -1]].map(([ox, oz]) => {
  const along = ox ? [0, 1] : [1, 0];
  const at = (off, out) => [along[0] * off + ox * out, LZ + along[1] * off + oz * out];
  const part = (w, h, t, m, off, out, y) => { const [x, z] = at(off, out); return box(ox ? t : w, h, ox ? w : t, m, x, y, z); };
  for (const a of [-1, 1]) {
    part(2.15, 4.2, .5, towerMat, a * 2.275, 3.1, 2.1);
    const [x, z] = at(a * 2.275, 3.1); solid(x, z, ox ? .5 : 2.15, ox ? 2.15 : .5);
    part(.14, 3.2, .1, red_, a * 1.3, 3.4, 1.6);
  }
  part(2.4, 1, .5, towerMat, 0, 3.1, 3.7);
  part(2.6, .12, .1, red_, 0, 3.4, 3.3);
  const [x, z] = at(0, 3.1);
  return { at, part, ox, oz, x, z, open: 0, unlocked: false, lock: solid(x, z, ox ? .5 : 2.4, ox ? 2.4 : .5), leaves: [] };
});
const [front, west, east, north] = entrances;
for (const e of [front, west, north]) e.leaves = [-1, 1].map(a => e.part(1.2, 3.2, .18, capMat, a * .6, 3.1, 1.6));
const boards = [.5, 1.25, 2, 2.75].map((y, i) => { const m = east.part(2.4, .6, .14, wood_, 0, 3.1, y); m.rotation.x = (i % 2 ? 1 : -1) * .07; return m; });
/* shots hit the whole doorway, so gaps between fallen boards cannot swallow them */
const boardTarget = east.part(2.4, 3.2, .05, new T.MeshBasicMaterial({ visible: false }), 0, 3.1, 1.6);
box(6.7, .4, 6.7, capMat, 0, 4.35, LZ);                     /* ceiling */
box(5.7, .06, 5.7, capMat, 0, .03, LZ);                     /* dry floor */
const liftGlow = new T.MeshBasicMaterial({ color: hdr(0xffc27a, 1.4) });
box(1.8, .04, .12, liftGlow, 0, .08, LZ + .9); box(1.8, .04, .12, liftGlow, 0, .08, LZ - .9);
box(.12, .04, 1.8, liftGlow, -.9, .08, LZ); box(.12, .04, 1.8, liftGlow, .9, .08, LZ);
const liftLight = new T.PointLight(0xffc27a, 1.8, 9, 2); liftLight.position.set(0, 3.4, LZ); S.add(liftLight);
const fade = document.createElement('div');
fade.style.cssText = 'position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;z-index:2';
root.append(fade);
let ride = 0, boardHits = 0;
cyl(2.6, 2.6, .5, capMat, 0, 22, LZ);
cyl(1.3, 1.3, 2, new T.MeshBasicMaterial({ color: hdr(0xdff6ff, 3), fog: false }), 0, 23.3, LZ);
cyl(0, 1.8, 1.6, capMat, 0, 25.1, LZ);

/* the keeper's key (west back street) and the generator switch (east back street) */
const keyItem = new T.Group(), brass = new T.MeshStandardMaterial({ color: 0xffd060, emissive: 0xa06a10, emissiveIntensity: 1.6 });
keyItem.add(new T.Mesh(new T.TorusGeometry(.14, .04, 8, 20), brass));
box(.07, .36, .05, brass, 0, -.3, 0, keyItem); box(.14, .06, .05, brass, .08, -.45, 0, keyItem);
keyItem.position.set(-15, 1.2, -112); S.add(keyItem);
box(.8, 1.4, 1.2, capMat, 16.9, .7, -88); solid(16.9, -88, .8, 1.2);
const lever = box(.1, .7, .1, red_, 16.4, 1.4, -88); lever.rotation.z = .7;
let hasKey = false, powered = false;

S.add(new T.HemisphereLight(0x7d857a, 0x0c0806, .16));
const moon = new T.DirectionalLight(0x9aa590, .22); moon.position.set(-4, 14, 8); S.add(moon);

/* ---------- 3. planar reflections: mirror under wet, puddled asphalt ---------- */
const floorGeo = new T.PlaneGeometry(60, 20 - COAST);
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
        gl_FragColor = vec4(sum/16. * vec3(.55,.5,.42), 1.);
      }`
  }
});
mirror.getRenderTarget().texture.type = T.HalfFloatType; /* keep bright lights bright in reflections */
mirror.rotation.x = -Math.PI / 2;
mirror.position.z = (20 + COAST) / 2;
S.add(mirror);
const puddle = fbm(256, 5, 4);
const wetMask = texture(paint(256, (x, y, i) => {
  const t = Math.max(0, Math.min(1, (puddle[i] - .6) / .09));
  const v = (.96 - .84 * t) * 255;             /* dry 96% opaque, puddle 12% */
  return [v, v, v];
}));
wetMask.repeat.set(3, 10);
for (const t of [asphalt.map, asphalt.normalMap, asphalt.roughnessMap]) t.repeat.set(15, 53);
const road = new T.Mesh(floorGeo, pbr(asphalt, 0x6a6e74, .9, .1, { alphaMap: wetMask, transparent: true, normalScale: new T.Vector2(.45, .45) }));
road.rotation.x = -Math.PI / 2;
road.position.set(0, .012, (20 + COAST) / 2);
S.add(road);
/* In three r128 alphaMap shares the main UVs, so give it its own repeat in the shader */
road.material.onBeforeCompile = sh => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <alphamap_fragment>',
    'diffuseColor.a *= texture2D( alphaMap, vUv * vec2(.2, .1887) ).g;');
};

/* ---------- notes, ghosts, gun, rain ---------- */
const notes = [[-3, -18, '“Adrian, don’t look at the clocks.”'], [15, -73, '“Every clock here keeps a different year.”'],
  [-2, -126, '“The lift under the lighthouse goes down to us.”']].map(([x, z, s]) => {
  const m = box(.4, .55, .04, new T.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffc040, emissiveIntensity: 1.8 }), x, 1.1, z);
  return { m, s };
});
/* three detailed zombies: PBR maps kept, plus coloured rim light, hit flash and burn-away death */
const hidden = new T.MeshBasicMaterial({ visible: false });
function zombieMaterial(base, tint, rimColor) {
  const m = base.clone();
  m.color.multiply(new T.Color(tint));
  m.envMapIntensity = .9;
  const u = { rimColor: { value: new T.Color(rimColor) }, flash: { value: 0 }, dissolve: { value: 0 } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = 'uniform vec3 rimColor; uniform float flash, dissolve;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>
      float fres = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 4.);
      gl_FragColor.rgb += rimColor * fres * .4 + vec3(1.6, 2.2, 1.2) * flash;
      if (dissolve > 0.) {
        float grain = fract(sin(dot(floor(vUv * 150.), vec2(12.9898, 78.233))) * 43758.5453);
        if (grain < dissolve) discard;
        if (grain < dissolve + .12) gl_FragColor.rgb = vec3(.9, .12, .03);
      }`);
  };
  return { m, u };
}
const ghosts = [
  { x: 1, z: -30, height: 1.9, tint: 0x9a9c8c, rimColor: 0x8fa890, speed: 1.1 },
  { x: -2, z: -48, height: 2.1, tint: 0x808a74, rimColor: 0x93a0a8, speed: .9 },
  { x: 2, z: -70, height: 1.8, tint: 0x9c7c74, rimColor: 0xa8403a, speed: 1.45 },
  { x: -15, z: -99, height: 2, tint: 0x808a74, rimColor: 0x93a0a8, speed: 1 },
  { x: 15, z: -102, height: 1.85, tint: 0x9a9c8c, rimColor: 0x8fa890, speed: 1.2 },
  { x: 11, z: -172, height: 2.2, tint: 0x9c7c74, rimColor: 0xa8403a, speed: 1.3 }
].map((z, index) => {
  const o = fit('zombie', z.height, 'y', T.SkeletonUtils.clone(models.zombie.scene)), model = o.children[0], skins = [];
  model.traverse(n => {
    if (!n.isMesh) return;
    n.frustumCulled = false;
    n.raycast = () => {};                       /* shots test the simple hit box instead */
    const skin = zombieMaterial(n.material, z.tint, z.rimColor);
    n.material = skin.m; skins.push(skin.u);
  });
  const hitbox = new T.Mesh(new T.CylinderGeometry(.45, .45, z.height, 10), hidden);
  hitbox.position.y = z.height / 2;
  o.add(hitbox);
  o.position.set(z.x, 0, z.z); S.add(o);
  const mixer = new T.AnimationMixer(model), clip = n => models.zombie.animations.find(a => a.name === n);
  const walk = mixer.clipAction(clip('walk')), run = mixer.clipAction(clip('run'));
  walk.play(); run.play(); run.setEffectiveWeight(0);
  mixer.update(index * .37);                    /* out of step with each other */
  o.rotation.order = 'YXZ';                    /* turn first, then lean or fall */
  const bones = {};
  for (const name of ['Spine', 'Spine02', 'Head', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg'])
    bones[name] = { b: model.getObjectByName(name), base: new T.Quaternion() };
  return { o, hitbox, mixer, walk, run, skins, bones, height: z.height, pace: 0, run01: 0, kx: 0, kz: 0, recoil: 0, speed: z.speed, rimColor: z.rimColor, hp: 2, flash: 0, stagger: 0, dying: 0 };
});
/* bend a bone about the zombie's own left-right axis, on top of the clip; negative leans back */
const AXIS = new T.Vector3(), PQ = new T.Quaternion(), RQ = new T.Quaternion();
function bend(q, name, angle) {
  const e = q.bones[name];
  if (!e.b || !angle) return;
  e.b.parent.getWorldQuaternion(PQ);
  AXIS.set(1, 0, 0).applyQuaternion(q.o.quaternion).applyQuaternion(PQ.invert()).normalize();
  e.b.quaternion.premultiply(RQ.setFromAxisAngle(AXIS, angle));
}
const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
/* play the clips, then layer recoil, lunge and knee buckle over them */
function pose(q, dt, lean, buckle) {
  for (const e of Object.values(q.bones)) if (e.b && e.saved) e.b.quaternion.copy(e.base);
  q.mixer.update(dt);
  for (const e of Object.values(q.bones)) if (e.b) { e.base.copy(e.b.quaternion); e.saved = true; }
  q.o.updateMatrixWorld(true);
  bend(q, 'Spine', lean * .5); bend(q, 'Spine02', lean * .5); bend(q, 'Head', lean * .8);
  for (const side of ['Left', 'Right']) { bend(q, side + 'UpLeg', -buckle); bend(q, side + 'Leg', buckle * 2); }
}
/* shove from a shot, spread over a few frames and stopped by walls */
function knock(q, dt) {
  const x = q.o.position.x + q.kx * dt, z = q.o.position.z + q.kz * dt;
  if (free(x, q.o.position.z)) q.o.position.x = x;
  if (free(q.o.position.x, z)) q.o.position.z = z;
  const k = Math.exp(-8 * dt); q.kx *= k; q.kz *= k;
}
const gun = fit('shotgun', .52, 'long'), gunModel = gun.children[0];
{
  const dim = new T.Box3().setFromObject(gunModel).getSize(new T.Vector3());
  gunModel.position.y -= dim.y / 2;
  gun.rotation.y = dim.x > dim.z ? Math.PI / 2 : 0;
}
gun.position.set(.24, -.21, -.62); C.add(gun);
const muzzle = new T.PointLight(0xffc070, 0, 9); muzzle.position.set(.28, -.2, -1.1); C.add(muzzle);

const drops = low ? 1200 : 2600, rp = new Float32Array(drops * 6);
for (let i = 0; i < drops; i++) {
  const x = between(-12, 12), y = between(0, 14), z = between(-15, 15);
  rp.set([x, y, z, x + .025, y + .02, z + .015], i * 6);
}
const rainGeo = new T.BufferGeometry();
rainGeo.setAttribute('position', new T.BufferAttribute(rp, 3));
const rain = new T.LineSegments(rainGeo, new T.LineBasicMaterial({ color: 0xb8b0a4, transparent: true, opacity: .55, depthWrite: false }));
rain.frustumCulled = false;
S.add(rain);

/* ---------- the abandoned nightmare: sky, ruin, wrecks, dead growth ---------- */
const sky = new T.Mesh(new T.SphereGeometry(200, 32, 18), new T.ShaderMaterial({
  side: T.BackSide, depthWrite: false, uniforms: { time: { value: 0 } },
  vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform float time; varying vec3 d;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
    void main(){
      vec2 p = d.xz / max(d.y+.18, .1) * 1.6 + time*.012;
      float c = n(p)*.55 + n(p*2.3)*.3 + n(p*5.1)*.15;
      float up = clamp(d.y*2.2, 0., 1.);
      vec3 col = mix(vec3(.028,.031,.026), mix(vec3(.004,.004,.006), vec3(.07,.045,.035), smoothstep(.45,.85,c)), up);
      float m = distance(d, normalize(vec3(-.16,.34,-1.)));
      col += vec3(.5,.14,.07) * (smoothstep(.05,.042,m)*.9 + exp(-m*9.)*.22) * (1.-smoothstep(.5,.8,c)*.8);
      gl_FragColor = vec4(col, 1.);
    }`
}));
sky.frustumCulled = false; sky.renderOrder = -1;
S.add(sky);

walls.forEach((m, i) => m.color.set([0x8d7f74, 0x777970, 0x6f756a][i]));
stone.color.set(0x6f716a); iron.color.set(0x3f4140); rust.color.set(0x6e3a24);

/* decals: textures painted once, then instanced */
function decalMat(w, h, draw, extra) {
  return new T.MeshStandardMaterial(Object.assign({ map: texture(canvas(w, h, draw), true), transparent: true,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: .85, side: T.DoubleSide }, extra));
}
const blot = (g, x, y, r, colour) => { g.fillStyle = colour; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
const bloodPool = decalMat(256, 256, g => {
  for (let i = 0; i < 46; i++) blot(g, 128 + b2(-38, 38), 128 + b2(-30, 30), b2(8, 30), 'rgba(58,3,2,.55)');
  for (let i = 0; i < 130; i++) { const a = b2(0, 7), d = b2(55, 122); blot(g, 128 + Math.cos(a) * d, 128 + Math.sin(a) * d, b2(1, 5), 'rgba(70,4,2,.8)'); }
}, { roughness: .25 });
const drag = decalMat(128, 512, g => {
  for (let i = 0; i < 520; i++) {
    const y = b2(10, 500), x = 64 + Math.sin(y * .018) * 18 + b2(-20, 20);
    g.fillStyle = `rgba(52,3,2,${b2(.15, .55)})`; g.fillRect(x, y, b2(2, 7), b2(10, 44));
  }
});
const hand = decalMat(128, 128, g => {
  g.strokeStyle = g.fillStyle = 'rgba(92,6,3,.9)'; g.lineCap = 'round'; g.lineWidth = 11;
  blot(g, 64, 76, 22, g.fillStyle);
  for (const [x, y] of [[30, 58], [46, 24], [66, 18], [86, 26], [102, 62]]) {
    g.beginPath(); g.moveTo(64 + (x - 64) * .35, 70); g.lineTo(x, y); g.stroke();
  }
  g.lineWidth = 4; for (let i = 0; i < 4; i++) { const x = 50 + i * 11; g.beginPath(); g.moveTo(x, 90); g.lineTo(x + b2(-3, 3), b2(105, 126)); g.stroke(); }
});
const shattered = decalMat(128, 192, g => {
  const x = b2(40, 88), y = b2(60, 130);
  g.fillStyle = '#010101'; g.beginPath();
  for (let a = 0; a < 6.28; a += .45) { const d = b2(12, 52); g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); }
  g.fill();
  g.strokeStyle = 'rgba(170,185,175,.7)'; g.lineWidth = 1.4;
  for (let a = 0; a < 6.28; a += .5) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 50 + b2(-9, 9), y + Math.sin(a) * 60 + b2(-9, 9)); g.lineTo(x + Math.cos(a) * 140, y + Math.sin(a) * 150); g.stroke(); }
});
const grime = decalMat(128, 256, g => {
  for (let i = 0; i < 90; i++) {
    const x = b2(8, 120), len = b2(30, 230), fade = g.createLinearGradient(0, 0, 0, len);
    fade.addColorStop(0, `rgba(10,8,4,${b2(.1, .45)})`); fade.addColorStop(1, 'rgba(10,8,4,0)');
    g.fillStyle = fade; g.fillRect(x, 0, b2(2, 9), len);
  }
});
const crack = decalMat(256, 256, g => {
  g.strokeStyle = 'rgba(3,3,2,.95)';
  const walk = (x, y, a, w, n) => { for (let i = 0; i < n; i++) { g.lineWidth = w; g.beginPath(); g.moveTo(x, y); a += b2(-.7, .7); x += Math.cos(a) * 12; y += Math.sin(a) * 12; g.lineTo(x, y); g.stroke(); w *= .93; if (w > 1.2 && r2() < .12) walk(x, y, a + b2(-1.4, 1.4), w * .7, n - i); } };
  for (let i = 0; i < 4; i++) walk(128, 128, b2(0, 7), 4, 11);
});

const plane = new T.PlaneGeometry(1, 1);
const floorDecal = (mat, x, z, w, h, turn = b2(0, 6.28), y = .022) => {
  const m = new T.Mesh(plane, mat);
  m.rotation.set(-Math.PI / 2, 0, turn); m.position.set(x, y + r2() * .004, z); m.scale.set(w, h, 1); m.renderOrder = 2; S.add(m);
  return m;
};
const wallDecal = (mat, s, y, z, w, h, out = .13) => {
  const m = new T.Mesh(plane, mat);
  m.rotation.y = -s * Math.PI / 2; m.position.set(s * (6 - out), y, z); m.scale.set(w, h, 1); S.add(m);
  return m;
};
for (let i = 0; i < 70; i++) floorDecal(crack, b2(-4.6, 4.6), b2(END, 0), b2(1.4, 3.6), b2(1.4, 3.6));
for (let i = 0; i < 20; i++) { const x = b2(-4, 4), z = -i * 6.6 - b2(4, 8), w = b2(.7, 1.8); floorDecal(bloodPool, x, z, w, w); }
for (const [x, z, a] of [[-.8, -9, .25], [2.2, -34, -.5], [-1.4, -58, .15], [.2, -84, 0]]) floorDecal(drag, x, z, .8, 4.6, a);
for (const s of [-1, 1]) for (let z = -5; z > END; z -= b2(5, 10)) if (!inGap(z)) wallDecal(grime, s, b2(4, 9), z, b2(1.6, 3.2), b2(3, 7), .14);
for (const [s, y, z] of [[-1, 1.5, -10.6], [-1, 1.25, -11.3], [1, 1.6, -34], [1, 1.3, -34.7], [-1, 1.7, -44], [1, 1.45, -71], [-1, 1.4, -86]])
  wallDecal(hand, s, y, z, .34, .34, .16).rotation.z = b2(-.5, .5);

/* broken and boarded windows */
const wood = pbr(plaster, 0x5a3f2a, 1, 0);
const smashed = new T.InstancedMesh(plane, shattered, windows.length);
let broken = 0;
for (const w of windows) {
  const roll = r2();
  if (!w.lit && roll < .34) {
    dummy.position.set(w.x - w.s * .115, w.y, w.z);
    dummy.rotation.set(0, -w.s * Math.PI / 2, r2() < .5 ? 0 : Math.PI);
    dummy.scale.set(.9, 1.35, 1); dummy.updateMatrix();
    smashed.setMatrixAt(broken++, dummy.matrix);
  } else if (roll > .8) {
    for (let k = -1; k <= 1; k++) if (r2() < .8) put(unitBox, wood, w.x - w.s * .17, w.y + k * .42 + b2(-.1, .1), w.z, .05, .17, b2(.95, 1.2), 0);
    batches.get(unitBox.uuid + wood.uuid)?.items.slice(-1).forEach(it => it.matrix.multiply(new T.Matrix4().makeRotationX(b2(-.2, .2))));
  }
}
smashed.count = broken; smashed.frustumCulled = false; S.add(smashed);

/* writing on the walls, stopped clocks */
function writing(text, s, y, z, size = 4.4) {
  const mat = decalMat(1024, 192, g => {
    g.font = 'bold 60px Georgia'; g.textAlign = 'center'; g.fillStyle = '#8e100a';
    g.fillText(text, 512, 100);
    for (let i = 0; i < 46; i++) { g.fillRect(b2(90, 930), 96, b2(2, 5), b2(10, 80)); }
  }, { emissive: 0x240302 });
  wallDecal(mat, s, y, z, size, size * .19, .29);
}
writing('DON’T LOOK AT THE CLOCKS', -1, 2.1, -13);
writing('THEY ARE UNDER US', 1, 2.0, -45);
writing('NOBODY IS COMING', -1, 2.2, -73);
const clockFace = (h, m) => decalMat(256, 256, g => {
  blot(g, 128, 128, 124, '#1b1812'); blot(g, 128, 128, 108, '#9c9270');
  g.strokeStyle = '#17140f';
  for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; g.lineWidth = 6; g.beginPath(); g.moveTo(128 + Math.sin(a) * 88, 128 - Math.cos(a) * 88); g.lineTo(128 + Math.sin(a) * 104, 128 - Math.cos(a) * 104); g.stroke(); }
  for (const [a, len, w] of [[h / 12 * 6.283, 54, 11], [m / 60 * 6.283, 86, 6]]) { g.lineWidth = w; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.sin(a) * len, 128 - Math.cos(a) * len); g.stroke(); }
  g.lineWidth = 2; g.beginPath(); g.moveTo(40, 70); g.lineTo(130, 130); g.lineTo(150, 236); g.stroke();
}, { emissive: 0x15130c });
wallDecal(clockFace(3, 17), 1, 3.9, -20, 1.2, 1.2, .2);
wallDecal(clockFace(11, 52), -1, 3.9, -39, 1.2, 1.2, .2);
wallDecal(clockFace(7, 4), 1, 3.9, -56, 1.2, 1.2, .2);

/* rubble, fallen beams, tyres, dry grass, vines */
const chunk = new T.DodecahedronGeometry(.5, 0), blade = new T.ConeGeometry(.5, 1, 4);
const deadGrass = new T.MeshStandardMaterial({ color: 0x5c5030, roughness: 1 });
/* ridged bark drawn in code, used for both colour and relief */
const barkMap = texture(canvas(256, 256, g => {
  g.fillStyle = '#4a3d31'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 700; i++) {
    g.fillStyle = ['#1c1510', '#2b221b', '#6a5a49', '#7b6d5c'][i % 4];
    g.fillRect(b2(0, 256), b2(-40, 256), b2(1, 5), b2(12, 60));
  }
}), true);
barkMap.repeat.set(2, 1.5);
const bark = new T.MeshStandardMaterial({ color: 0x8a7a6a, map: barkMap, bumpMap: barkMap, bumpScale: .06, roughness: 1 });
for (let i = 0; i < 34; i++) {
  const s = i % 2 ? 1 : -1, cx = s * b2(4.9, 5.7), cz = b2(END + 1, -3);
  for (let k = 0; k < 16; k++) { const d = b2(.08, .55); put(chunk, k % 3 ? stone : walls[0], cx + b2(-.6, .6), d * .3, cz + b2(-1, 1), d, d * b2(.5, 1), d, b2(0, 6)); }
  if (i % 3 === 0) block(iron, cx - s * .5, .35, cz, .14, .14, b2(2, 3.4), b2(-.6, .6));
}
const tyre = new T.TorusGeometry(.34, .13, 8, 18).rotateX(Math.PI / 2), rubber = new T.MeshStandardMaterial({ color: 0x0b0b0a, roughness: .9 });
for (let i = 0; i < 11; i++) put(tyre, rubber, b2(2.6, 5) * (r2() < .5 ? -1 : 1), .15, b2(END + 2, -6), 1, 1, 1, b2(0, 6));
for (let i = 0; i < (low ? 140 : 340); i++) {
  const s = r2() < .5 ? -1 : 1, cx = s * b2(4.3, 5.8), cz = b2(END, 0);
  for (let k = 0; k < 5; k++) { const h = b2(.12, .48); put(blade, deadGrass, cx + b2(-.15, .15), h / 2, cz + b2(-.15, .15), .05, h, .05, b2(0, 6)); }
}
/* dead trees: tapered, crooked wood that thins as it forks, with roots and fine twigs */
const wood2 = new T.CylinderGeometry(.74, 1, 1, 8, 1, true), UP = new T.Vector3(0, 1, 0);
function segment(from, dir, len, radius) {
  const key = wood2.uuid + bark.uuid;
  if (!batches.has(key)) batches.set(key, { geo: wood2, mat: bark, items: [] });
  const to = from.clone().addScaledVector(dir, len);
  const m = new T.Matrix4().compose(from.clone().lerp(to, .5),
    new T.Quaternion().setFromUnitVectors(UP, dir), new T.Vector3(radius, len * 1.07, radius));
  batches.get(key).items.push({ matrix: m, color: null });
  return to;
}
const crook = (dir, k, lift) => dir.clone().add(new T.Vector3(b2(-k, k), b2(-k, k) + lift, b2(-k, k))).normalize();
function limb(from, dir, len, radius, depth) {
  let p = from, d = dir, r = radius;
  for (let i = 0; i < 3; i++) {                  /* three bent pieces per limb */
    d = crook(d, .22, .05);
    p = segment(p, d, len / 3, r);
    r *= .86;
    if (i < 2 && depth < 3 && r2() < .5) segment(p, crook(d, 1.1, .1), len * b2(.2, .4), r * .3);   /* side twig */
  }
  if (!depth) return;
  const n = r2() < .35 ? 3 : 2, side = new T.Vector3().crossVectors(d, UP.clone().set(0, 1, .01)).normalize(), turn = b2(0, 6);
  for (let k = 0; k < n; k++) {
    const out = side.clone().applyAxisAngle(d, turn + k * Math.PI * 2 / n), angle = k ? b2(.55, .95) : b2(.15, .4);
    const next = d.clone().multiplyScalar(Math.cos(angle)).addScaledVector(out, Math.sin(angle));
    next.y += .15;
    limb(p, next.normalize(), len * (k ? b2(.6, .75) : b2(.75, .85)), r * (k ? .65 : .8), depth - 1);
  }
}
for (let i = 0; i < 16; i++) {
  const s = i % 2 ? 1 : -1, base = new T.Vector3(s * 5.1, 0, -i * 8.7 - 12), radius = b2(.17, .23);
  for (let k = 0; k < 6; k++) {                  /* roots flaring into the ground */
    const a = k * Math.PI / 3 + b2(-.3, .3);
    segment(base.clone().setY(.28), new T.Vector3(Math.cos(a), -.55, Math.sin(a)).normalize(), b2(.45, .7), radius * .55);
  }
  limb(base, new T.Vector3(-s * .12, 1, b2(-.1, .1)).normalize(), b2(1.8, 2.5), radius, low ? 3 : 4);
}
for (const s of [-1, 1]) for (let i = 0; i < 9; i++) {
  let y = b2(5, 10), z = b2(END + 2, -4);
  if (inGap(z)) continue;
  for (let k = 0; k < 34 && y > .2; k++) { block(bark, s * 5.8, y, z, .05, .24, .05, 0); put(chunk, bark, s * 5.76, y, z + b2(-.2, .2), .03, .12, .14, 0); y -= .18; z += b2(-.14, .14); }
}
flush();

/* abandoned cars: the same two models, rusted, tilted and left where they stopped */
function rot(o, tone) {
  o.traverse(n => {
    if (!n.isMesh) return;
    n.material = n.material.clone();
    n.material.color.set(tone).multiplyScalar(1.5); n.material.roughness = .95; n.material.metalness = .35;
    n.material.onBeforeCompile = sh => {       /* bleach the old paint so rust shows through */
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        float paintLuma = dot(diffuseColor.rgb / max(diffuse, vec3(.001)), vec3(.299,.587,.114));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * paintLuma, .82);`);
    };
  });
}
const wrecks = [];
S.children.filter(o => o.isGroup && o.children[0] && (o.children[0] === models.muscle.scene || o.children[0] === models.police.scene))
  .forEach(o => { rot(o, 0x6b5c50); wrecks.push({ x: o.position.x, z: o.position.z }); });
[['muscle', -3.9, -10, .5, 0x5a3b28], ['police', 3.9, -14, -.3, 0x55544c], ['muscle', -4, -37, 2.8, 0x3c3a34], ['police', 3.9, -48, .7, 0x6a4330],
 ['muscle', 4, -66, 3.4, 0x4a4238], ['police', -3.9, -75, -.6, 0x3f4a44], ['muscle', 3.8, -83, 1.1, 0x52301f], ['police', -3.9, -104, .4, 0x55544c], ['muscle', 3.9, -121, 2.6, 0x3c3a34],
 ['muscle', -15.8, -33, .2, 0x6a4330], ['police', 15.8, -122, -.4, 0x3f4a44], ['police', -14, -149, .5, 0x52301f], ['muscle', 14, -167, -.4, 0x5a3b28]].forEach(([name, x, z, turn, tone], i) => {
  const holder = fit(name, 4.1, 'long', models[name].scene.clone(true));
  rot(holder, tone);
  holder.rotation.set(0, turn, i % 3 === 0 ? .09 : 0);
  holder.position.set(x, i % 3 === 0 ? -.18 : i % 2 ? -.12 : -.03, z);
  S.add(holder);
  wrecks.push({ x, z });
  floorDecal(crack, x, z, 4, 4);
});

wrecks.forEach(c => solid(c.x, c.z, 1.7, 3.6));

/* ---------- roundabout ---------- */
const RING = 7.8;
const paintY = new T.MeshBasicMaterial({ color: 0x9a7a22 }), paintW = new T.MeshBasicMaterial({ color: 0x8f948c });
const flat = (r0, r1, a0, len, m) => {
  const q = new T.Mesh(new T.RingGeometry(r0, r1, 48, 1, a0, len), m);
  q.rotation.x = -Math.PI / 2; q.position.set(0, .03, RZ); S.add(q);
};
flat(4.75, 4.95, 0, Math.PI * 2, paintY);
flat(10.8, 11, 0, Math.PI * 2, paintW);
for (let i = 0; i < 24; i++) flat(RING - .08, RING + .08, i * Math.PI / 12, .13, paintW);
cyl(4.5, 4.5, .35, stone, 0, .17, RZ);                       /* island */
cyl(4.1, 4.1, .1, deadGrass, 0, .38, RZ);
for (let i = 0; i < 16; i++) {                               /* black and yellow kerb */
  const a = i * Math.PI / 8;
  box(.9, .38, .2, i % 2 ? paintY : rubber, Math.sin(a) * 4.5, .19, RZ + Math.cos(a) * 4.5).rotation.y = a;
}
box(2.6, .5, 2.6, stone, 0, .65, RZ); box(1.9, 1.2, 1.9, stone, 0, 1.5, RZ);
const plaque = new T.Mesh(new T.PlaneGeometry(1.8, .42), new T.MeshBasicMaterial({ map: texture(canvas(512, 120, g => {
  g.fillStyle = '#17110a'; g.fillRect(0, 0, 512, 120); g.strokeStyle = g.fillStyle = '#e0b35a'; g.lineWidth = 6; g.strokeRect(5, 5, 502, 110);
  g.font = 'bold 54px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CARRYMINATI', 256, 62);
}), true) }));
plaque.position.set(0, 1.55, RZ + .97); S.add(plaque);
const statueLight = new T.PointLight(0xffd9a8, 1.6, 12, 2); statueLight.position.set(1.6, 4.6, RZ + 3); S.add(statueLight);
solid(0, RZ, 6.4, 6.4); solid(0, RZ, 8.4, 4.4); solid(0, RZ, 4.4, 8.4);
const amber = new T.MeshBasicMaterial();
for (const [x, z] of [[-11.5, -145], [11.5, -145], [-11.5, -168], [11.5, -168]]) {   /* blinking traffic lights */
  tube(iron, x, 1.6, z, .09, 3.2);
  block(iron, x, 3.5, z, .38, .95, .38);
  box(.2, .2, .42, amber, x, 3.5, z);
  solid(x, z, .2, .2);
}
flush();
/* crashed cars: nothing on the roundabout moves any more */
const clone = name => {
  const body = fit(name, 4.1, 'long', models[name].scene.clone(true));
  const dim = new T.Box3().setFromObject(body).getSize(new T.Vector3());
  if (dim.x > dim.z) body.rotation.y = Math.PI / 2;
  const g = new T.Group(); g.add(body); S.add(g);
  return g;
};
const crash = (name, x, z, turn, tilt, pitch, lift) => {
  const g = clone(name); rot(g, 0x55463c);
  g.position.set(x, lift, z); g.rotation.set(pitch, turn, tilt, 'YXZ');
  solid(x, z, 2.8, 2.8);
  floorDecal(crack, x, z, 5, 5);
};
crash('police', -5.9, RZ - 3.4, .9, -.12, -.16, .25);        /* rammed up the kerb */
crash('muscle', 7.9, RZ - 2.5, 2.7, 1.5, 0, 1.1);            /* rolled onto its side */
const VX = 1.5, VZ = RZ + 8;                                 /* the car with someone under it */
crash('muscle', VX, VZ, 1.35, .22, 0, .3);
floorDecal(bloodPool, VX, VZ + 1.1, 2.8, 2.8, 0, .05);
floorDecal(drag, VX, VZ + 3.2, .7, 2.8, 0, .045);
function drive(dt) { amber.color.set(0xffa010).multiplyScalar(Math.sin(t * 4) > 0 ? 4 : .15); }

/* ---------- the sea ---------- */
const asphalt_ = worldUV(pbr(asphalt, 0x6a6e74, .9, .1), .25);
const sea = new T.Mesh(new T.PlaneGeometry(900, 600), new T.ShaderMaterial({
  uniforms: { time: { value: 0 } },
  vertexShader: 'varying vec3 w; void main(){ vec4 q = modelMatrix * vec4(position,1.); w = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }',
  fragmentShader: `uniform float time; varying vec3 w;
    void main(){
      vec3 v = cameraPosition - w;
      float dist = length(v); v /= dist;
      vec2 p = w.xz, g = vec2(0.);
      /* slopes of six crossing swells; small ones fade with distance so they do not shimmer */
      for(int i=0;i<6;i++){
        float fi = float(i), a = fi*2.4 + .7, f = .22*pow(1.55, fi);
        vec2 d = vec2(cos(a), sin(a));
        g += d * cos(dot(d,p)*f + time*(.7+fi*.33)) * .09 * exp(-dist*f*.012);
      }
      vec3 n = normalize(vec3(-g.x, 1., -g.y));
      vec3 r = reflect(-v, n);
      float fres = .04 + .96*pow(1. - max(dot(n,v), 0.), 5.);
      vec3 col = mix(vec3(.004,.016,.02), vec3(.055,.085,.09), fres);
      float m = max(dot(r, normalize(vec3(-.16,.34,-1.))), 0.);
      col += vec3(.9,.42,.2) * (pow(m, 90.)*.9 + pow(m, 14.)*.12);        /* moon path */
      float foam = smoothstep(.13, .2, length(g)) * exp(-dist*.02);
      col += vec3(.045,.058,.06) * foam;
      col = mix(col, vec3(.028,.031,.026), smoothstep(60., 250., dist));  /* melt into the horizon */
      gl_FragColor = vec4(col, 1.);
    }`
}));
sea.rotation.x = -Math.PI / 2;
sea.position.set(0, -.45, COAST - 300);
S.add(sea);
/* sea wall, railing with a gap for the pier */
for (const s of [-1, 1]) {
  block(stone, s * 26, -.2, COAST, 48, .9, 1);
  for (let x = 2.2; x <= 18; x += 1.6) block(iron, s * x, .75, COAST + .3, .09, 1, .09);
  block(iron, s * 10.1, 1.25, COAST + .3, 15.9, .08, .08);
}
/* the bridge out to the lighthouse */
const BL = COAST - (LZ + 9.5), BZ = COAST - BL / 2;
block(stone, 0, -.3, BZ, 7.6, .6, BL);
block(asphalt_, 0, .012, BZ, 6.2, .02, BL);
for (let z = COAST - 2; z > COAST - BL; z -= 4) block(paintY, 0, .03, z, .12, .01, 2);
for (const s of [-1, 1]) {
  block(stone, s * 3.65, .2, BZ, .3, .4, BL);
  block(iron, s * 3.65, 1.15, BZ, .1, .1, BL);
  for (let z = COAST; z >= COAST - BL; z -= 2) block(iron, s * 3.65, .75, z, .12, .8, .12);
  for (let z = COAST - 8; z > COAST - BL; z -= 14) {          /* towers, piers and lanterns */
    block(stone, s * 3.6, -1.6, z, 1.1, 3.4, 1.6);
    block(rust, s * 3.9, 3.4, z, .4, 6.4, .5);
    block(glow, s * 3.9, 6.75, z, .34, .3, .34, 0, hdr(0xffc27a, 5));
  }
}
/* the island */
cyl(10.6, 12.5, 2.2, stone, 0, -1.11, LZ);
for (let i = 0; i < 46; i++) {
  const a = i / 46 * 6.283, r = 10.8 + r2() * 1.8;
  if (Math.abs(Math.sin(a)) < .35 && Math.cos(a) > 0) continue;
  put(chunk, stone, Math.sin(a) * r, -.35, LZ + Math.cos(a) * r, b2(1, 2.6), b2(.6, 1.6), b2(1, 2.6), b2(0, 6));
}
/* buoys blinking far out */
const buoyMat = new T.MeshBasicMaterial({ color: hdr(0xff2a1c, 5), fog: false });
for (const [x, z] of [[-18, -40], [24, -85], [-40, -130], [9, -175]]) box(.5, .5, .5, buoyMat, x, .1, COAST + z);
flush();

/* ---------- people: scanned-style human models, posed bone by bone ---------- */
function person(name, material, pose) {
  const src = models[name], model = T.SkeletonUtils.clone(src.scene), skins = [];
  model.traverse(n => {
    if (!n.isMesh) return;
    n.frustumCulled = false;
    const pick = m => material(src.images, /head/.test(m.name) ? 'head' : /opacity/.test(m.name) ? 'opacity' : 'body');
    n.material = Array.isArray(n.material) ? n.material.map(pick) : pick(n.material);
    skins.push(n);
  });
  /* turn a bone so that the line to the next joint points the given way */
  for (const [bone, child, dir] of pose) {
    model.updateMatrixWorld(true);
    const b = model.getObjectByName('Bip01_' + bone), c = model.getObjectByName('Bip01_' + child);
    if (!b || !c) throw new Error('Missing bone ' + bone);
    const from = c.getWorldPosition(new T.Vector3()).sub(b.getWorldPosition(new T.Vector3())).normalize();
    const turn = new T.Quaternion().setFromUnitVectors(from, new T.Vector3(...dir).normalize());
    const world = turn.multiply(b.getWorldQuaternion(new T.Quaternion()));
    b.quaternion.copy(b.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(world));
  }
  model.updateMatrixWorld(true);
  return model;
}
const map = (img, colour) => { const t = new T.Texture(img); t.flipY = false; t.anisotropy = 8; if (colour) t.encoding = T.sRGBEncoding; t.needsUpdate = true; return t; };
const natural = (img, part) => new T.MeshStandardMaterial(part === 'opacity'
  ? { map: map(img.opacity, true), skinning: true, alphaTest: .4, side: T.DoubleSide, roughness: .8 }
  : { map: map(img[part], true), normalMap: map(img[part + 'N']), skinning: true, roughness: .78, metalness: 0 });
/* bronze keeps the face and cloth detail: the colour map is turned grey, then tinted */
const grey = img => canvas(img.width, img.height, g => { g.filter = 'grayscale(1) contrast(.75) brightness(1.15)'; g.drawImage(img, 0, 0); });
const cast = (img, part) => new T.MeshStandardMaterial(Object.assign(
  { color: 0xb0804a, map: map(grey(img[part]), true), skinning: true, roughness: .38, metalness: .8, emissive: 0x1c1107 },
  part === 'opacity' ? { alphaTest: .4, side: T.DoubleSide } : { normalMap: map(img[part + 'N']) }));

const idol = fit('statue', 3.3, 'y', person('statue', cast, [
  ['L_UpperArm', 'L_Forearm', [.2, -1, 0]], ['L_Forearm', 'L_Hand', [.06, -1, .16]],
  ['R_UpperArm', 'R_Forearm', [-.3, -.85, .35]], ['R_Forearm', 'R_Hand', [.3, .8, .45]],
  ['L_Thigh', 'L_Calf', [.08, -1, 0]], ['R_Thigh', 'R_Calf', [-.08, -1, 0]]
]));
idol.position.set(0, 2.1, RZ); S.add(idol);
{ /* a microphone in the raised hand */
  idol.updateMatrixWorld(true);
  const hand = idol.getObjectByName('Bip01_R_Hand').getWorldPosition(new T.Vector3());
  const iron_ = new T.MeshStandardMaterial({ color: 0x4a3a26, metalness: .8, roughness: .35 });
  cyl(.035, .03, .3, iron_, hand.x + .06, hand.y + .14, hand.z + .1);
  const head = new T.Mesh(new T.SphereGeometry(.085, 16, 12), iron_); head.position.set(hand.x + .06, hand.y + .32, hand.z + .1); S.add(head);
}

/* on his back, head and chest at the car, legs out on the road */
const fallen = person('victim', natural, [
  ['L_UpperArm', 'L_Forearm', [1, -.15, 0]], ['L_Forearm', 'L_Hand', [.55, .8, 0]],
  ['R_UpperArm', 'R_Forearm', [-.65, -.75, 0]], ['R_Forearm', 'R_Hand', [-.15, -1, 0]],
  ['L_Thigh', 'L_Calf', [.1, -1, 0]], ['L_Calf', 'L_Foot', [.02, -1, 0]],
  ['R_Thigh', 'R_Calf', [-.35, -1, .08]], ['R_Calf', 'R_Foot', [.08, -1, -.08]],
  ['Neck', 'Head', [.3, 1, 0]]
]);
const stand = fit('victim', 1.8, 'y', fallen), lying = new T.Group(), laid = new T.Group();
stand.rotation.x = -Math.PI / 2; lying.add(stand);
{
  const b = bounds(lying), mid = b.getCenter(new T.Vector3());
  stand.position.set(-mid.x, -b.min.y + .02, -mid.z);
}
laid.add(lying); laid.position.set(VX - .1, 0, VZ + 1.05); laid.rotation.y = .12; S.add(laid);

/* a tipped wheelchair wheel still turning, and a child's bear left in the road */
const chair = new T.Group();
const hoop = new T.TorusGeometry(.33, .03, 8, 24), wheels = [-1, 1].map(a => {
  const w = new T.Group(); w.add(new T.Mesh(hoop, iron));
  for (let k = 0; k < 4; k++) box(.62, .015, .015, iron, 0, 0, 0, w).rotation.z = k * Math.PI / 4;
  w.position.set(a * .34, .36, 0); w.rotation.y = Math.PI / 2; chair.add(w); return w;
});
box(.6, .05, .5, rubber, 0, .52, 0, chair); box(.6, .6, .05, rubber, 0, .84, .25, chair);
for (const a of [-1, 1]) box(.04, .5, .04, iron, a * .28, 1.1, .28, chair);
chair.position.set(1.3, 0, -51); chair.rotation.y = .6; S.add(chair);
const fur = new T.MeshStandardMaterial({ color: 0x4a2f1c, roughness: 1 }), bear = new T.Group();
const puff = (r, x, y, z) => { const m = new T.Mesh(new T.SphereGeometry(r, 12, 10), fur); m.position.set(x, y, z); bear.add(m); };
puff(.17, 0, .17, 0); puff(.12, 0, .42, 0); puff(.045, -.09, .52, 0); puff(.045, .09, .52, 0);
for (const a of [-1, 1]) { puff(.065, a * .18, .22, .04); puff(.07, a * .11, .05, .16); }
puff(.025, .045, .44, .11);                        /* only one eye left */
bear.position.set(-1.1, 0, -24); bear.rotation.set(.1, .4, .3); S.add(bear);
floorDecal(bloodPool, -1.2, -24.2, .9, .9);

/* shapes in the windows that are gone when you get close */
const figure = canvas(128, 192, g => {
  g.fillStyle = '#000'; g.filter = 'blur(3px)';
  g.beginPath(); g.ellipse(64, 58, 21, 27, 0, 0, 7); g.fill();
  g.beginPath(); g.moveTo(18, 192); g.quadraticCurveTo(22, 88, 64, 86); g.quadraticCurveTo(106, 88, 110, 192); g.fill();
  g.filter = 'none'; blot(g, 56, 55, 2.6, '#d8d2b8'); blot(g, 73, 55, 2.6, '#d8d2b8');
});
const shades = [[-1, 4.2, -15], [1, 6.4, -27], [-1, 4.2, -43], [1, 4.2, -59], [-1, 6.4, -71]].map(([s, y, wz]) => {
  const w = windows.filter(q => q.s === s && q.x === s * 6 && Math.abs(q.y - y) < .5).sort((a, b) => Math.abs(a.z - wz) - Math.abs(b.z - wz))[0];
  const back = wallDecal(new T.MeshBasicMaterial({ color: 0x4a3c1c }), s, w.y, w.z, .9, 1.35, .13);
  const m = wallDecal(new T.MeshBasicMaterial({ map: texture(figure, true), transparent: true, depthWrite: false }), s, w.y - .05, w.z, .85, 1.25, .16);
  return { m, back, x: s * 6, z: w.z, fade: 1 };
});

/* loose paper blowing down the street */
const paper = new T.MeshStandardMaterial({ color: 0x8d8670, roughness: 1, side: T.DoubleSide });
const sheets = Array.from({ length: low ? 25 : 60 }, () => {
  const m = new T.Mesh(plane, paper); m.scale.set(.18, .24, 1); m.position.set(b2(-4.8, 4.8), .04, b2(END, 0)); S.add(m);
  return { m, phase: b2(0, 7) };
});

/* the torch */
const torch = new T.SpotLight(0xe8ead8, 1.5, 26, .42, .55, 1.4);
torch.position.set(.18, -.12, 0); torch.target.position.set(0, -.12, -6);
torch.castShadow = !low; torch.shadow.mapSize.set(1024, 1024); torch.shadow.bias = -.0008; torch.shadow.camera.near = .6;
C.add(torch, torch.target);

/* ---------- sound: wind, drone, heartbeat, far-off metal and siren ---------- */
let audio = null, muted = false;
wake = () => {
  if (audio) { audio.ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  const ctx = new AC(), out = ctx.createGain(); out.gain.value = .5; out.connect(ctx.destination);
  const hiss = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate), d = hiss.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const wind = ctx.createBufferSource(), band = ctx.createBiquadFilter(), windGain = ctx.createGain();
  wind.buffer = hiss; wind.loop = true; band.type = 'bandpass'; band.frequency.value = 340; windGain.gain.value = .09;
  const sway = ctx.createOscillator(), depth = ctx.createGain(); sway.frequency.value = .07; depth.gain.value = 190;
  sway.connect(depth).connect(band.frequency); wind.connect(band).connect(windGain).connect(out); wind.start(); sway.start();
  for (const f of [41, 43.6]) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f; g.gain.value = .12; o.connect(g).connect(out); o.start(); }
  const tone = (type, from, to, len, vol, delay = 0) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + delay;
    o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + len);
    g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + Math.min(.4, len / 4)); g.gain.exponentialRampToValueAtTime(.0001, at + len);
    o.connect(g).connect(out); o.start(at); o.stop(at + len);
  };
  audio = { ctx, out, tone };
};
let torchOn = true;
press = k => {
  if (k === 'f') torchOn = !torchOn;
  if (k === 'm' && audio) { muted = !muted; audio.out.gain.value = muted ? 0 : .5; }
};

/* everything that moves by itself */
let clank = 6, siren = 14, heart = 0;
function haunt(dt, p) {
  lamps.forEach((l, i) => {
    let k = l.dead ? 0 : .82 + Math.sin(t * 13 + i * 5) * .05;
    if (l.nervous && Math.sin(t * 1.7 + i * 2) + Math.sin(t * 4.3 + i) > .7) k = Math.random() < .5 ? .05 : .9;
    if (!l.nervous && Math.random() < .003) k = .1;
    l.light.intensity = 1.7 * k;
    l.bulb.color.copy(l.base).multiplyScalar(.04 + k * .7);
    vol.material.uniforms.lampI.value[i] = k;
  });
  signs.forEach((g, i) => {
    const stutter = Math.sin(t * 2.3 + g.seed) + Math.sin(t * 7.1 + g.seed) > 1.1;
    g.mat.color.copy(g.base).multiplyScalar(i % 2 ? .06 : stutter && Math.random() < .6 ? .03 : .35);
  });
  torch.intensity = torchOn ? (Math.random() < .006 ? .2 : 1.5) : 0;
  for (const q of shades) {
    if (Math.hypot(p.x - q.x, p.z - q.z) < 11) q.fade = Math.max(0, q.fade - dt * 2.5);
    q.m.material.opacity = q.fade; q.back.visible = q.fade > .05;
  }
  for (const q of sheets) {
    const gust = Math.max(0, Math.sin(t * .6 + q.phase));
    q.m.position.x += Math.sin(t + q.phase) * gust * dt * .5;
    q.m.position.z += gust * gust * dt * 1.6;
    if (q.m.position.z > 2) q.m.position.z -= 142;
    q.m.position.y = .04 + gust * gust * .35 * Math.abs(Math.sin(t * 3 + q.phase));
    q.m.rotation.set(-Math.PI / 2 + gust * Math.sin(t * 4 + q.phase), 0, q.phase + gust * t);
  }
  wheels[1].rotation.z += dt * .7;
  sky.position.set(p.x, 0, p.z);
  sky.material.uniforms.time.value = t;
  let nearest = 99;
  for (const q of ghosts) if (q.hp > 0) nearest = Math.min(nearest, Math.hypot(p.x - q.o.position.x, p.z - q.o.position.z));
  const danger = Math.max(0, Math.min(1, (7 - nearest) / 6));
  grade.material.uniforms.danger.value = danger;
  if (!audio) return;
  if (nearest < 12 && (heart -= dt) < 0) { heart = .45 + nearest * .07; audio.tone('sine', 70, 38, .18, .5); audio.tone('sine', 60, 34, .16, .35, .18); }
  if ((clank -= dt) < 0) { clank = 7 + Math.random() * 11; const f = 90 + Math.random() * 240; audio.tone('triangle', f, f * .93, 1.8, .09); audio.tone('square', f * 2.76, f * 2.6, .5, .015); }
  if ((siren -= dt) < 0) { siren = 40 + Math.random() * 30; for (let i = 0; i < 3; i++) { audio.tone('sawtooth', 260, 520, 2.6, .025, i * 5); audio.tone('sawtooth', 520, 250, 2.6, .025, i * 5 + 2.5); } }
}

/* ---------- post processing ---------- */
const rtOpts = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter };
const sceneRT = new T.WebGLRenderTarget(1, 1, rtOpts);
sceneRT.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType);
const fsVert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }';

/* ---------- 5. volumetric light: ray march through lamp cones, stopped by scene depth ---------- */
const vol = new T.ShaderPass(new T.ShaderMaterial({
  defines: { STEPS: low ? 20 : 40, LAMPS: lampPos.length, GHOSTS: ghosts.length },
  uniforms: {
    shaft: { value: ghosts.map(() => new T.Vector4()) }, shaftColor: { value: ghosts.map(q => new T.Color(q.rimColor)) },
    tScene: { value: null }, tDepth: { value: null }, lamp: { value: lampPos }, lampI: { value: lamps.map(() => 1) }, time: { value: 0 },
    invProj: { value: new T.Matrix4() }, camWorld: { value: new T.Matrix4() }, beam: { value: new T.Vector3(1, 0, 0) }
  },
  vertexShader: fsVert,
  fragmentShader: `
    uniform sampler2D tScene, tDepth; uniform mat4 invProj, camWorld; uniform float lampI[LAMPS]; uniform vec3 lamp[LAMPS], beam, shaftColor[GHOSTS]; uniform vec4 shaft[GHOSTS]; uniform float time; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 v = invProj * vec4(vUv*2.-1., texture2D(tDepth, vUv).x*2.-1., 1.);
      vec3 end = (camWorld * vec4(v.xyz/v.w, 1.)).xyz, eye = camWorld[3].xyz;
      vec3 dir = normalize(end - eye);
      float dist = length(end - eye);
      float far = min(dist, 55.), stepLen = far/float(STEPS), t = stepLen*hash(vUv+fract(time));
      vec3 light = vec3(0.);
      float murk = 0.;
      for(int i=0;i<STEPS;i++){
        vec3 p = eye + dir*t;
        float mist = .75 + .25*sin(p.x*1.3+time*.6)*sin(p.z*.9-time*.4)*sin(p.y*1.7);
        for(int j=0;j<LAMPS;j++){
          vec3 d = p - lamp[j]; float r2 = dot(d,d);
          if(r2 > 40.) continue;
          float cone = smoothstep(.62, .92, -d.y/sqrt(r2+.0001));
          light += vec3(.95,.66,.3) * lampI[j] * (cone*.9 + .06) / (1. + r2*.35) * mist * stepLen * .06;
        }
        vec2 q = p.xz*.22 + vec2(time*.07, time*.11);
        float swirl = .5 + .5*sin(q.x*3. + sin(q.y*2.3 + time*.2)*1.8) * sin(q.y*2.7 + sin(q.x*1.9)*1.6);
        murk += smoothstep(${COAST}.-6., ${COAST}.+4., p.z) * exp(-max(p.y, 0.)*1.5) * swirl * swirl * stepLen * .075;
        t += stepLen;
      }
      /* rotating lighthouse beam: closest distance between the view ray and the beam */
      vec3 o = vec3(0.,23.3,${LZ}.), w = eye - o;
      float b = dot(dir,beam), d0 = dot(dir,w), e0 = dot(beam,w);
      float s = clamp((e0 - b*d0) / max(1.-b*b, .001), 0., 70.);
      float tr = clamp(dot(o + beam*s - eye, dir), 0., dist);
      float gap = length(eye + dir*tr - (o + beam*s)), width = .35 + s*.07;
      light += vec3(.55,.82,1.) * exp(-gap*gap/(width*width)) * smoothstep(70., 0., s) * smoothstep(0., 3., s) * .45;
      /* a shaft of light that follows each zombie, hidden by anything in front of it */
      for(int j=0;j<GHOSTS;j++){
        vec3 base = shaft[j].xyz, rel = eye - base;
        float along = dir.y, a0 = dot(dir,rel);
        float h = clamp((rel.y - along*a0) / max(1.-along*along, .001), 0., 4.5);
        float near = clamp(dot(base + vec3(0.,h,0.) - eye, dir), 0., dist + .5);
        float off = length(eye + dir*near - (base + vec3(0.,h,0.))), wide = .25 + (4.5-h)*.13;
        float haze = .8 + .2*sin(h*5. - time*2. + off*9.);
        light += shaftColor[j] * exp(-off*off/(wide*wide)) * smoothstep(4.5, 2., h) * haze * shaft[j].w * .012;
      }
      vec3 scene = mix(texture2D(tScene, vUv).rgb, vec3(.028,.031,.026), 1. - exp(-murk));
      gl_FragColor = vec4(scene + light, 1.);
    }`
}), 'none');
vol.material.uniforms.lamp.value = lampPos;

/* ---------- 6. colour grading: ACES tone map, teal shadows, warm highlights ---------- */
const grade = new T.ShaderPass({
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, danger: { value: 0 } },
  vertexShader: fsVert,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time, danger; varying vec2 vUv;
    vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
    void main(){
      vec2 q = vUv - .5;
      vec2 ca = q * dot(q,q) * .006;
      vec3 c = vec3(texture2D(tDiffuse, vUv+ca).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-ca).b);
      c = pow(aces(c*.95), vec3(1./2.2));
      float l = dot(c, vec3(.2126,.7152,.0722));
      vec3 drained = mix(vec3(l), c, .55);
      drained = mix(drained, vec3(l), step(c.r, c.g*1.6) * .15);       /* reds survive the longest */
      drained *= mix(vec3(.9,1.02,.9), vec3(1.07,1.0,.86), smoothstep(.1,.7,l));
      c = (drained-.5)*1.12 + .49;
      c *= 1. - dot(q,q)*1.25;
      float beat = pow(.5 + .5*sin(time*6.5), 6.);
      c = mix(c, vec3(.28,0.,0.), danger * smoothstep(.08,.5,dot(q,q)) * (.45 + .55*beat));
      c += (fract(sin(dot(vUv+fract(time), vec2(12.9898,78.233)))*43758.5453)-.5)*.07;
      gl_FragColor = vec4(c, 1.);
    }`
});

/* ---------- 4. emissive bloom: only values above the threshold glow ---------- */
const composer = new T.EffectComposer(R, new T.WebGLRenderTarget(1, 1, rtOpts));
const bloom = new T.UnrealBloomPass(new T.Vector2(256, 256), .65, .6, .82);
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
/* impact effects: sparks, ichor, splashes, shock rings, a flash light and a hit marker */
const fx = new T.Group(); S.add(fx);
const bits = [], rings = [], bit = new T.BoxGeometry(.022, .022, .16);
const additive = color => new T.MeshBasicMaterial({ color, transparent: true, blending: T.AdditiveBlending, depthWrite: false });
const spark = additive(hdr(0xffb04a, 5)), splash = additive(hdr(0xbfe6ee, 1.2)), ichor = new T.MeshBasicMaterial({ color: 0x5a0503 });
const ringGeo = new T.RingGeometry(.82, 1, 40);
const flashLight = new T.PointLight(0xffffff, 0, 9, 2); S.add(flashLight);   /* always present: avoids shader rebuilds */
const marker = document.createElement('div');
marker.style.cssText = 'position:absolute;left:50%;top:50%;margin:-18px;width:36px;height:36px;font:36px/36px monospace;text-align:center;color:#fff;opacity:0;pointer-events:none;z-index:1';
marker.textContent = '✕';
root.append(marker);
function burst(point, mat, count, power) {
  for (let i = 0; i < count; i++) {
    const m = new T.Mesh(bit, mat);
    m.position.copy(point); fx.add(m);
    bits.push({ m, l: .35 + Math.random() * .5,
      v: new T.Vector3(Math.random() - .5, Math.random() * .8, Math.random() - .5).multiplyScalar(power) });
  }
}
function ring(point, color, size, flat = true) {
  const m = new T.Mesh(ringGeo, additive(hdr(color, 3)));
  m.material.side = T.DoubleSide;
  m.position.copy(point);
  if (flat) { m.rotation.x = -Math.PI / 2; m.position.y = .04; } else m.lookAt(C.position);
  m.scale.setScalar(.05); fx.add(m);
  rings.push({ m, t: 0, size });
}
function flashAt(point, color, power) {
  flashLight.position.copy(point); flashLight.color.set(color); flashLight.intensity = power;
}
let shake = 0, msg = 'Nobody has walked here in years. Four ways lead into the lighthouse: three notes, a brass key, the generator, or your gun. Click to look around with the mouse, left click fires, hold right click to walk. F torch.',
  until = 12, got = 0, t = 0, cool = 0, hp = 100, yaw = 0;
const ray = new T.Raycaster();
C.position.set(0, 1.7, 0);

shoot = () => {
  if (cool > 0) return;
  cool = .4; shake = .12; muzzle.intensity = 5;
  S.updateMatrixWorld();
  ray.setFromCamera({ x: 0, y: 0 }, C);
  const hit = ray.intersectObjects(S.children.filter(o => o !== C && o !== rain && o !== mirror && o !== fx), true)[0];
  if (!hit) return;
  const gh = ghosts.find(q => q.hitbox === hit.object && q.hp > 0);
  if (gh) {
    const last_ = !--gh.hp;
    gh.flash = 1; gh.stagger = .35;
    const push = ray.ray.direction.clone().setY(0).normalize();
    gh.kx += push.x * 6; gh.kz += push.z * 6; gh.recoil = .001;
    burst(hit.point, ichor, last_ ? 70 : 34, last_ ? 7 : 4.5);
    ring(hit.point, gh.rimColor, .7, false);
    ring(gh.o.position, gh.rimColor, last_ ? 3.2 : 1.6);
    flashAt(hit.point, gh.rimColor, 5);
    shake = last_ ? .3 : .2; marker.style.opacity = 1; marker.style.color = last_ ? '#ff6a5a' : '#fff';
    if (last_) { gh.dying = .001; gh.o.remove(gh.hitbox); msg = 'The Absent forgets itself.'; until = t + 4; }
  } else if ((hit.object === boardTarget || boards.includes(hit.object)) && east.lock.on) {
    burst(hit.point, spark, 30, 5); flashAt(hit.point, 0xffa040, 3);
    S.remove(boards[boardHits]);
    if (++boardHits === boards.length) { east.lock.on = false; S.remove(boardTarget); msg = 'The boards give way. The east side is open.'; }
    else msg = `The boards splinter. ${boards.length - boardHits} left.`;
    until = t + 3;
  } else if (hit.object === road || hit.object === sea) {
    burst(hit.point, splash, 22, 3.5); ring(hit.point, 0x6fb8cc, .6);
  } else {
    burst(hit.point, spark, 26, 5); flashAt(hit.point, 0xffa040, 3);
  }
};

function close() {
  done = true;
  document.removeEventListener('mousemove', look);
  if (document.pointerLockElement) document.exitPointerLock();
  if (audio) audio.ctx.close();
  R.setAnimationLoop(null);
  removeEventListener('resize', size);
  sceneRT.dispose();
  R.dispose();
  R.forceContextLoss();
  skip();
}

/* ---------- fires: shader flames, rising embers and smoke, flickering light ---------- */
const flameVert = `varying vec2 v; void main(){ v = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`;
const flameFrag = `uniform float time, seed; varying vec2 v;
  float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
  void main(){
    vec2 q = vec2(v.x*4. + seed, v.y*3. - time*2.6);
    float k = n(q)*.65 + n(q*2.3 - vec2(0., time*1.7))*.35;
    float x = abs(v.x - .5 + (k - .5)*.35*v.y) * 2.;
    float a = smoothstep(0., .45, (1. - x/(1. - v.y*.8)) * (1. - v.y) + (k - .5)*.9) * smoothstep(0., .08, v.y);
    vec3 c = mix(vec3(1.,.12,.01), vec3(1.,.75,.2), smoothstep(.35, .95, a*(1. - v.y)));
    gl_FragColor = vec4(c*1.8, a);
  }`;
const flameGeo = new T.PlaneGeometry(1, 1).translate(0, .5, 0);
const soft = texture(canvas(64, 64, g => {
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  r.addColorStop(0, '#ffffffff'); r.addColorStop(1, '#ffffff00');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
}));
const char = new T.MeshStandardMaterial({ color: 0x080605, roughness: 1 });
const fires = [[-3.6, -16, 1], [3.5, -37, 1.35], [-3.3, -63, .9], [2.8, -90, 1.2], [-4, -118, 1.5]].map(([x, z, size], i) => {
  const g = new T.Group(); g.position.set(x, 0, z); S.add(g);
  for (let k = 0; k < 6; k++) {                     /* charred wood under the flames */
    const log = cyl(.06 * size, .08 * size, .9 * size, char, 0, .1 + (k % 2) * .08, 0, g);
    log.rotation.set(0, k * 1.1, Math.PI / 2 - .15);
  }
  const flames = [[0, 0, 1.1, 1.6], [-.3, .15, .7, 1], [.32, -.12, .75, 1.15]].map(([ox, oz, w, h], k) => {
    const time = { value: 0 };
    const m = new T.Mesh(flameGeo, new T.ShaderMaterial({ uniforms: { time, seed: { value: i * 7 + k * 3.1 } },
      vertexShader: flameVert, fragmentShader: flameFrag, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide }));
    m.position.set(ox * size, .05, oz * size); m.scale.set(w * size, h * size, 1); m.raycast = () => {};
    g.add(m);
    return { m, time };
  });
  const puffs = (count, opts) => Array.from({ length: count }, (_, k) => {
    const p = new T.Sprite(new T.SpriteMaterial({ map: soft, transparent: true, depthWrite: false, ...opts }));
    p.raycast = () => {}; g.add(p);
    return { p, age: k / count, drift: Math.random() * 6.3 };
  });
  const embers = puffs(low ? 8 : 18, { color: 0xffa030, blending: T.AdditiveBlending });
  const smoke = puffs(low ? 5 : 10, { color: 0x1a1614 });
  let light = null;                                 /* fewer real lights on phones */
  if (!low || i % 2 === 0) { light = new T.PointLight(0xff7a25, 2, 11 * size, 2); light.position.set(0, size, 0); g.add(light); }
  return { x, z, size, flames, embers, smoke, light };
});
function burn(dt) {
  for (const f of fires) {
    const face = Math.atan2(C.position.x - f.x, C.position.z - f.z);
    for (const { m, time } of f.flames) { m.rotation.y = face; time.value = t; }
    if (f.light) f.light.intensity = f.size * (2 + Math.sin(t * 11 + f.z) * .35 + Math.sin(t * 23 + f.x) * .25);
    for (const e of f.embers) {
      e.age = (e.age + dt * .7) % 1;
      const a = e.age;
      e.p.position.set(Math.sin(e.drift + a * 7) * .4 * a * f.size, .2 + a * 3 * f.size, Math.cos(e.drift * 2 + a * 5) * .4 * a * f.size);
      e.p.scale.setScalar(.07 * (1 - a));
    }
    for (const e of f.smoke) {
      e.age = (e.age + dt * .25) % 1;
      const a = e.age;
      e.p.position.set(a * a * 1.2 + Math.sin(e.drift + a * 4) * .3, f.size + a * 4, Math.cos(e.drift + a * 3) * .3);
      e.p.scale.setScalar(f.size * (.5 + a * 1.8));
      e.p.material.opacity = .5 * Math.sin(a * Math.PI);
    }
  }
}
/* ---------- mouse: look any direction, left fires, hold right to walk ---------- */
let pitch = 0;
const locked = () => document.pointerLockElement === root;
C.rotation.order = 'YXZ';
function look(e) {
  if (done || !(locked() || (e.buttons & 1 && root.contains(e.target)))) return;   /* drag works if locking is refused */
  yaw -= e.movementX * .0022;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * .0022));
}
document.addEventListener('mousemove', look);
root.addEventListener('mousedown', e => {
  if (e.target.closest('button') || e.target === hud) return;
  e.preventDefault();
  if (!locked()) {
    if (root.requestPointerLock) { const r = root.requestPointerLock(); if (r && r.catch) r.catch(() => {}); }
  } else if (e.button === 0) shoot();
  else if (e.button === 2) keys.mouse = true;
});
addEventListener('mouseup', e => { if (e.button === 2) keys.mouse = false; });
root.addEventListener('contextmenu', e => e.preventDefault());

let last = performance.now();
function frame(now) {
  const dt = Math.min(.05, Math.max(0, (now - last) / 1000));
  last = now; t += dt; cool -= dt;
  const strafing = locked();                       /* mouse turns, so A and D step sideways */
  yaw += ((keys.arrowleft || !strafing && keys.a ? 1 : 0) - (keys.arrowright || !strafing && keys.d ? 1 : 0)) * 1.7 * dt;
  const v = ((keys.w || keys.arrowup || keys.mouse ? 1 : 0) - (keys.s || keys.arrowdown ? 1 : 0)) * (keys.shift ? 7 : 4) * dt, p = C.position;
  /* slide along walls: try each axis on its own */
  const side = strafing ? ((keys.d ? 1 : 0) - (keys.a ? 1 : 0)) * (keys.shift ? 7 : 4) * dt : 0;
  const nx = p.x - Math.sin(yaw) * v + Math.cos(yaw) * side, nz = p.z - Math.cos(yaw) * v - Math.sin(yaw) * side;
  if (free(nx, p.z)) p.x = nx;
  if (free(p.x, nz)) p.z = nz;
  const inside = Math.abs(p.x) < 3 && Math.abs(p.z - LZ) < 3;
  rain.visible = !inside;
  shake *= .86; muzzle.intensity *= .7;
  C.rotation.set(pitch + (Math.random() - .5) * shake * .2, yaw, 0);
  p.y = 1.7 + (v || side ? Math.sin(t * 9) * .04 : 0);
  gun.position.z = -.62 + shake * .5;

  ghosts.forEach((q, i) => {
    const shaft = vol.material.uniforms.shaft.value[i], alive = q.hp > 0;
    shaft.set(q.o.position.x, 0, q.o.position.z, alive ? 1 : Math.max(0, 1 - q.dying / 1.6));
    q.flash = Math.max(0, q.flash - dt * 6); q.stagger -= dt;
    const ease = r => 1 - Math.exp(-r * dt);
    let recoil = 0;
    if (q.recoil) {                            /* snaps back fast, recovers slowly */
      q.recoil += dt;
      recoil = q.recoil < .08 ? q.recoil / .08 : 1 - smooth((q.recoil - .08) / .45);
      if (q.recoil > .53) q.recoil = 0;
    }
    if (!alive) {
      if (q.dying >= 2.6) return;
      q.dying += dt;                           /* now counted in seconds */
      knock(q, dt);
      const buckle = smooth(q.dying / .4);
      const fall = Math.min(1, Math.max(0, (q.dying - .2) / .7));
      const hop = q.dying > .9 && q.dying < 1.15 ? Math.sin((q.dying - .9) / .25 * Math.PI) : 0;
      q.o.rotation.x = -1.5 * fall * fall + .08 * hop;   /* gravity: slow start, hard landing */
      q.o.rotation.z *= 1 - ease(6);
      q.o.position.y = -q.height * .5 * (1 - Math.cos(buckle * .8)) * (1 - fall) + .12 * fall;
      q.walk.timeScale = q.run.timeScale = 1 - smooth(q.dying / .5);   /* limbs go still */
      pose(q, dt, -.5 * recoil - .25 * buckle, .8 * buckle * (1 - .6 * fall));
      const gone = Math.max(0, (q.dying - 1.6) / 1);
      for (const u of q.skins) { u.flash.value = q.flash; u.dissolve.value = Math.min(1, gone); }
      if (q.dying < .9 && Math.random() < .4) burst(q.o.position.clone().setY(q.height * .6), ichor, 1, 1.5);
      if (q.dying >= 2.6) S.remove(q.o);
      return;
    }
    for (const u of q.skins) u.flash.value = q.flash;
    knock(q, dt);
    const dx = p.x - q.o.position.x, dz = p.z - q.o.position.z, d = Math.hypot(dx, dz);
    const turn = Math.atan2(dx, dz) - q.o.rotation.y;
    q.o.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease(5);
    const chasing = d < 14 && d > 1 && q.stagger <= 0;
    q.pace += ((chasing ? 1 : 0) - q.pace) * ease(q.stagger > 0 ? 12 : 4);   /* speed up and slow down */
    if (q.pace > .01 && d > 1) {
      const step = q.speed * q.pace * dt;
      const gx = q.o.position.x + dx / d * step, gz = q.o.position.z + dz / d * step;
      if (free(gx, q.o.position.z)) q.o.position.x = gx;
      if (free(q.o.position.x, gz)) q.o.position.z = gz;
    }
    if (d < 1.3) hp -= 18 * dt;
    /* blend in a little run as they close, with both clips kept on the same footfall */
    q.run01 += ((d < 6 ? .35 : 0) - q.run01) * ease(3);
    q.walk.setEffectiveWeight(1 - q.run01); q.run.setEffectiveWeight(q.run01);
    const W = q.walk.getClip().duration, U = q.run.getClip().duration;
    /* step rate follows ground speed, to cut down foot sliding */
    const stride = q.height * (.75 + .5 * q.run01);
    const rate = .15 + Math.max(0, q.speed / stride * W - .15) * q.pace;
    q.walk.timeScale = rate; q.run.timeScale = rate * U / W;
    q.run.time = q.walk.time / W * U;
    const phase = q.walk.time / W * Math.PI * 2;
    q.o.rotation.z = Math.sin(phase) * .045 * q.pace;            /* lurching sway */
    q.o.position.y = -Math.abs(Math.sin(phase)) * .025 * q.pace;
    const attack = d < 1.6 ? Math.max(0, Math.sin(t * 5 + i)) : 0;
    pose(q, dt, .1 * q.pace + .35 * attack - .6 * recoil, 0);
  });
  if (hp <= 0) { hp = 100; p.set(0, 1.7, 0); yaw = 0; pitch = 0; msg = 'You forgot yourself. You wake at the start of the street.'; until = t + 5; }
  for (const q of notes) if (q.m.visible) {
    q.m.rotation.y = t;
    if (Math.hypot(q.m.position.x - p.x, q.m.position.z - p.z) < 1.6) { q.m.visible = false; got++; msg = q.s; until = t + 6; }
  }
  for (let i = bits.length; i--;) {
    const b = bits[i];
    b.v.y -= 9 * dt; b.m.position.addScaledVector(b.v, dt);
    b.m.lookAt(b.m.position.x + b.v.x, b.m.position.y + b.v.y, b.m.position.z + b.v.z);
    b.m.scale.setScalar(Math.min(1, b.l * 3));
    if ((b.l -= dt) < 0) { fx.remove(b.m); bits.splice(i, 1); }
  }
  for (let i = rings.length; i--;) {
    const g = rings[i];
    g.t += dt * 2.8;
    g.m.scale.setScalar(.05 + g.size * Math.sqrt(g.t));
    g.m.material.opacity = Math.max(0, 1 - g.t);
    if (g.t >= 1) { fx.remove(g.m); g.m.material.dispose(); rings.splice(i, 1); }
  }
  flashLight.intensity *= Math.pow(.002, dt);
  marker.style.opacity = Math.max(0, marker.style.opacity - dt * 3);
  for (let i = 1; i < rp.length; i += 6) {
    let y = rp[i] - .55 * dt;
    if (y < 0) y += 14;
    const sway = Math.sin(t * .7 + i) * .12 * dt;
    rp[i] = y; rp[i + 3] = y + .02; rp[i - 1] += sway; rp[i + 2] += sway;
  }
  rainGeo.attributes.position.needsUpdate = true;
  rain.position.set(p.x, 0, p.z);

  const near = (x, z, r) => Math.hypot(p.x - x, p.z - z) < r;
  const say = (text, len = 3) => { msg = text; until = t + len; };
  if (keyItem.visible) {
    keyItem.rotation.y = t * 1.5;
    if (near(keyItem.position.x, keyItem.position.z, 1.6)) { keyItem.visible = false; hasKey = true; say('A brass key: “Keeper, west door.”', 5); }
  }
  if (!powered && near(16.4, -88, 1.8)) { powered = true; lever.rotation.z = -.7; say('The generator coughs awake. Something unlocks at the back of the lighthouse.', 5); }
  front.unlocked = got === 3; west.unlocked = hasKey; north.unlocked = powered;
  for (const e of [front, west, north]) {
    const close_ = near(e.x + e.ox, e.z + e.oz, 2.6);
    if (close_ && e.unlocked) e.open = Math.min(1, e.open + dt * 1.2);
    else if (close_) say(e === front ? `Sealed. Find all three notes: ${3 - got} left.` : e === west ? 'Locked. The keeper left a key in the west streets.' : 'No power. Find the generator in the east streets.');
    e.leaves.forEach((d, i) => { const off = (i ? 1 : -1) * (.6 + e.open * 1.15); d.position.x = e.at(off, 3.1)[0]; d.position.z = e.at(off, 3.1)[1]; });
    if (e.open > .7) e.lock.on = false;
  }
  if (east.lock.on && near(east.x + 1, east.z, 2.6)) say('Boarded up. You could shoot your way in.');
  if (near(0, LZ, 1.3)) {                          /* on the lift: down you go */
    ride += dt;
    say('The lift takes you down.', 2);
    fade.style.opacity = Math.min(1, ride / 1.5);
    if (ride > 1.6) return close();
  }
  hud.textContent = `The Upper City · Notes ${got}/3 · Key ${hasKey ? 'yes' : 'no'} · Power ${powered ? 'on' : 'off'} · Identity ${hp | 0}%${t < until ? ' — ' + msg : ''}`;

  haunt(dt, p);
  drive(dt, p);
  burn(dt);
  sea.material.uniforms.time.value = t;
  buoyMat.color.set(0xff2a1c).multiplyScalar(t % 2 < .3 ? 6 : .3);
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
/* shadows for the torch */
R.shadowMap.enabled = !low;
R.shadowMap.type = T.PCFSoftShadowMap;
S.traverse(n => {
  if (!n.isMesh || n === sky || n === mirror || n === sea || n.material.transparent || n.material.isMeshBasicMaterial) return;
  n.castShadow = n.receiveShadow = true;
});
road.receiveShadow = true;
R.setAnimationLoop(n => {
  if (done) return;
  try { frame(n); }
  catch (e) { R.setAnimationLoop(null); failed(e); }
});
}
})();
