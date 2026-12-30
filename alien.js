const ALIEN_STATE = {
  phase: 0,
  open: 0,
  stride: 0,
  attack: 0,
  chew: 0,
  breath: 0,
  prevAttack: 0,
};

function _smooth(current, target, rate, dt) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

function buildAlien(phase, step = 0, open = 0, stride = 0, attack = 0, chew = 0, dt = 1 / 60) {
  const s = ALIEN_STATE;
  const attackRise = Math.max(0, attack - s.prevAttack);
  s.prevAttack = attack;

  // Frame-rate-independent smoothing
  s.open = _smooth(s.open, open, 14, dt);
  s.stride = _smooth(s.stride, stride, 10, dt);
  s.attack = _smooth(s.attack, attack, 18, dt);
  s.chew = _smooth(s.chew, chew, 22, dt);
  s.breath += dt * (1.8 + s.attack * 2.5);

  // Smoothstep blend between keyframes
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

    // Weight-shifted gait
    const legMask = Math.max(0, Math.min(1, 1 - y / 230));
    const side = x >= 0 ? 1 : -1;
    const legPhase = phase * 0.55 + (side > 0 ? 0 : Math.PI);
    const lift = Math.max(0, Math.sin(legPhase)) * 24 * s.stride * legMask;
    const swing = Math.cos(legPhase) * 28 * s.stride * legMask;

    x += swing * 0.35 + Math.sin(phase * 0.55) * 6 * s.stride * (1 - legMask);
    y += lift;
    z += swing;

    // Torso bob + chest breathing
    const torso = Math.exp(-Math.pow((y - 190) / 85, 2));
    const bob = Math.sin(phase * 1.1) * 7 * s.stride;
    const breathe = Math.sin(s.breath) * 4.5 * torso;
    y += bob + breathe * 0.5;
    x += x * 0.015 * Math.sin(s.breath) * torso;

    // Strike lunge + spine whip
    const spine = Math.max(0, Math.min(1, y / 340));
    z += lunge * spine - recoil * (1 - spine);
    y -= s.attack * 14 * spine;
    x += Math.sin(y * 0.03 + phase) * 10 * s.attack * spine;

    // Tendrils / frill traveling wave
    if (y > 270) {
      const tMask = Math.min(1, (y - 270) / 90);
      const lag = y * 0.045 - Math.abs(x) * 0.015;
      const wave = Math.sin(phase * 0.9 - lag) * 14 * tMask;
      x += wave * side;
      y += Math.cos(phase * 0.9 - lag) * 6 * tMask;
    }

    // Jaw snap + chewing
    if (z > 90 && y > 220) {
      const jawOpen = s.open * 26 + Math.abs(Math.sin(phase * 2.4)) * s.chew * 18;
      y -= jawOpen;
      z += jawOpen * 0.45;
    }

    out[i] = x;
    out[i + 1] = y;
    out[i + 2] = z;
  }

  return out;
}
