const ALIEN_STATE = {
  open: 0,
  stride: 0,
  attack: 0,
  chew: 0,
  eat: 0,
  breath: 0,
  eatCycle: 0,
  eatTimer: 0,
  prevAttack: 0,
  prevEat: 0,
  snatchImpulse: 0,
  lastFeedSide: 1,
};

function _smooth(c, t, r, dt) {
  return c + (t - c) * (1 - Math.exp(-r * dt));
}

function _clamp01(x) {
  return Math.max(0, Math.min(1, x));
}

function _smoothstep(edge0, edge1, x) {
  const t = _clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function _stageWindow(t, start, end) {
  const dur = Math.max(0.0001, end - start);
  return _clamp01((t - start) / dur);
}

export function buildAlien(
  phase,
  step = 0,
  open = 0,
  stride = 0,
  attack = 0,
  chew = 0,
  dt = 1 / 60,
  eat = 0
) {
  const s = ALIEN_STATE;
  const safeDt = Math.min(Math.max(dt, 0), 0.1);

  const attackRise = Math.max(0, attack - s.prevAttack);
  const eatRise = Math.max(0, eat - s.prevEat);
  s.prevAttack = attack;
  s.prevEat = eat;

  if (eatRise > 0.15) {
    s.snatchImpulse = Math.min(1.5, s.snatchImpulse + eatRise * 1.35);
    s.eatTimer = 0;
  }
  s.snatchImpulse = _smooth(s.snatchImpulse, 0, 9.5, safeDt);

  s.open = _smooth(s.open, open, 14, safeDt);
  s.stride = _smooth(s.stride, stride, 10, safeDt);
  s.attack = _smooth(s.attack, attack, 18, safeDt);
  s.chew = _smooth(s.chew, chew, 22, safeDt);
  s.eat = _smooth(s.eat, eat, 11, safeDt);

  s.breath += safeDt * (1.8 + s.attack * 2.5 + s.eat * 1.7);

  // Choreographed feeding timeline (loops smoothly while pinned)
  const feedSpeed = 0.52 + s.chew * 0.25 + s.eat * 0.22;
  if (s.eat > 0.02) {
    s.eatTimer = (s.eatTimer + safeDt * feedSpeed) % 1;
  } else {
    s.eatTimer = _smooth(s.eatTimer, 0, 4, safeDt);
  }

  const t = s.eatTimer;
  const snatchW = _smoothstep(0.0, 0.16, t) * (1 - _smoothstep(0.22, 0.36, t));
  const reelW = _smoothstep(0.14, 0.34, t) * (1 - _smoothstep(0.45, 0.62, t));
  const feedW = _smoothstep(0.28, 0.46, t) * (1 - _smoothstep(0.84, 0.96, t));
  const gulpW = _smoothstep(0.76, 0.88, t) * (1 - _smoothstep(0.95, 1.0, t));

  // Alternating cram strokes inside the feed window
  const strokePhase = Math.max(0, (t - 0.28) / 0.62) * Math.PI * 4;
  s.eatCycle += safeDt * (3.4 + s.chew * 2.4) * (0.3 + s.eat * 0.7);

  const cramR = Math.sin(strokePhase) * feedW;
  const cramL = Math.sin(strokePhase + Math.PI) * feedW;
  const activeFeedSide = Math.abs(cramR) >= Math.abs(cramL) ? 1 : -1;
  s.lastFeedSide = activeFeedSide;

  // Jaw opens on the up-cram, snaps shut on bite/gulp beats
  const cramPeak = Math.max(0, Math.sin(strokePhase)) * 0.5 + Math.max(0, Math.sin(strokePhase + Math.PI)) * 0.5;
  const biteSnap = Math.pow(Math.abs(Math.cos(strokePhase * 0.5)), 3) * feedW + gulpW * 0.9;
  const snatchSnap = s.snatchImpulse * 42;

  const V = ALIEN.v;
  const nF = V.length;
  const f0 = Math.floor(phase) % nF;
  const f1 = (f0 + 1) % nF;
  const frac = phase - Math.floor(phase);
  const blend = frac * frac * (3 - 2 * frac);

  const a0 = V[f0];
  const a1 = V[f1];
  const out = new Float32Array(a0.length);

  const lunge = s.attack * 46 - attackRise * 90;
  const recoil = Math.sin(s.attack * Math.PI) * 18;

  for (let i = 0; i < a0.length; i += 3) {
    let x = a0[i] + (a1[i] - a0[i]) * blend;
    let y = a0[i + 1] + (a1[i + 1] - a0[i + 1]) * blend;
    let z = a0[i + 2] + (a1[i + 2] - a0[i + 2]) * blend;

    const side = x >= 0 ? 1 : -1;
    const absX = Math.abs(x);

    // 1. Legs: planted/braced during feeding so the lower body anchors the pull
    const legMask = _clamp01(1 - y / 230) * (1 - s.eat * 0.85);
    const legPhase = phase * 0.55 + (side > 0 ? 0 : Math.PI);
    const lift = Math.max(0, Math.sin(legPhase)) * 24 * s.stride * legMask;
    const swing = Math.cos(legPhase) * 28 * s.stride * legMask;
    x += swing * 0.35 + Math.sin(phase * 0.55) * 6 * s.stride * legMask;
    y += lift;
    z += swing;

    // Brace outward slightly on snatch/reel
    const braceMask = _clamp01(1 - y / 185) * s.eat;
    x += side * (snatchW * 12 + reelW * 8) * braceMask;

    // 2. Torso breathing + peristaltic gulp wave
    const torso = Math.exp(-Math.pow((y - 190) / 85, 2));
    const breathe = Math.sin(s.breath) * 4.5 * torso;
    const gulpWave = Math.sin((y - 120) * 0.055 - s.eatTimer * Math.PI * 6) * 8 * gulpW * s.eat;
    y += Math.sin(phase * 1.1) * 7 * s.stride * (1 - s.eat * 0.75) + breathe * 0.5;
    x += x * 0.015 * Math.sin(s.breath) * torso + gulpWave * 0.25;
    z += gulpWave * 0.65;

    // 3. Spine lunge, grab hunch, and asymmetric head-snap
    const spine = _clamp01(y / 340);
    const headBias = _smoothstep(245, 350, y);
    z += lunge * spine - recoil * (1 - spine) + spine * s.eat * (18 + reelW * 24 + snatchSnap * 0.7);
    y -= spine * (s.attack * 14 + s.eat * (14 + reelW * 16 + gulpW * 10));
    x += Math.sin(y * 0.03 + phase) * 10 * s.attack * spine;

    // Subtle head tilt toward the active feeding claw
    const tiltDir = activeFeedSide * headBias * s.eat;
    x += tiltDir * (14 + cramPeak * 10);
    y += Math.abs(tiltDir) * 5 * Math.sin(s.eatCycle * 2);

    // 4. Multi-segment claw/arm feeding pass
    const armHeight = _smoothstep(110, 195, y) * (1 - _smoothstep(300, 370, y));
    const armReach = _smoothstep(24, 76, absX);
    const handMask = armHeight * armReach * s.eat;

    if (handMask > 0.001) {
      const shoulderW = 1 - _smoothstep(45, 115, absX);
      const forearmW = _smoothstep(45, 105, absX) * (1 - _smoothstep(115, 165, absX));
      const clawTipW = _smoothstep(95, 155, absX);

      const stroke = side > 0 ? cramR : cramL;
      const pull = _smoothstep(-0.85, 0.95, stroke);
      const isActive = _clamp01(Math.abs(stroke) * 1.4);

      // Shoulder rolls in to support the active side
      x += -side * (12 * reelW + 18 * pull * shoulderW) * handMask;
      y += (10 * reelW + 14 * isActive * shoulderW) * handMask;
      z += (16 * snatchW + 22 * reelW + snatchSnap * 0.65) * shoulderW * handMask;

      // Forearm hauls inward and up toward the jaw
      const targetX = -side * (26 + (1 - pull) * 26);
      x += (targetX - x * 0.35) * forearmW * handMask * 0.65;
      y += (pull * 36 - (1 - pull) * 12) * forearmW * handMask;
      z += (pull * 34 - gulpW * 18) * forearmW * handMask;

      // Claw tips curl & vibrate as they clamp/shred
      const tremor = Math.sin(s.eatCycle * 11 + y * 0.08 + side * 1.7) * 4.2;
      x += (-side * (18 + pull * 22) + tremor) * clawTipW * handMask;
      y += (pull * 52 - (1 - pull) * 18 + tremor * 0.6) * clawTipW * handMask;
      z += (pull * 54 + snatchW * 24 - gulpW * 26) * clawTipW * handMask;
    }

    // 5. Upper head/tendril weave (dampened during active cramming)
    if (y > 270) {
      const tMask = _clamp01((y - 270) / 90) * (1 - s.eat * 0.65);
      const wave = Math.sin(phase * 0.9 - (y * 0.045 - absX * 0.015)) * 14 * tMask;
      x += wave * side;
      y += Math.cos(phase * 0.9 - (y * 0.045 - absX * 0.015)) * 6 * tMask;
    }

    // 6. Jaw open on approach, snap closed on bite/gulp
    if (z > 90 && y > 220) {
      const eatOpen = s.eat * (8 + cramPeak * 22) * (1 - gulpW * 0.75);
      const chewWave = Math.abs(Math.sin(phase * 2.4)) * s.chew * 18;
      const jawOpen = Math.max(0, s.open * 26 + chewWave + eatOpen - biteSnap * 14);
      y -= jawOpen;
      z += jawOpen * 0.45;
    }

    out[i] = x;
    out[i + 1] = y;
    out[i + 2] = z;
  }

  return out;
}

export function updateAlienMesh(
  alienMesh,
  phase,
  step,
  open,
  stride,
  attack,
  chew,
  dt,
  eat = 0
) {
  const verts = buildAlien(phase, step, open, stride, attack, chew, dt, eat);
  const geom = alienMesh.geometry;
  const pos = geom.attributes.position;
  pos.array.set(verts);
  pos.needsUpdate = true;

  if (eat > 0.01 || ALIEN_STATE.eat > 0.01) {
    geom.computeVertexNormals();
  }
  return verts;
}
