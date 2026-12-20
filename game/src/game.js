// Ember Coast Mail Run — an original dusk mail-plane flight game (canvas 2D, no libraries).
//
// You fly the last mail plane along a procedurally drawn volcanic coast at sunset: ember-lit
// fields, dark sea, volcano silhouettes and lighthouse beacons. Each leg is eight glowing
// gates to thread in order, parcels to drop by parachute onto the beacon targets (F), then a
// runway landing; every leg after that is faster, windier and more crowded with storm cells,
// balloons, towers and bird flocks. Chase view, C toggles a cockpit view. The HUD carries lit
// instruments — altitude, airspeed, heading compass, artificial horizon, throttle, hull,
// boost, parcel count and a next-gate pointer. All sound is synthesized with WebAudio.
//
// Controls: arrows / WASD steer and climb, F drop parcel, Shift/Ctrl throttle, Space boost,
// mouse or touch drag steers toward the pointer, P pause, M mute, C camera, Enter start.
// Screenshot scenes: ?shot=title|gates|storm|landing&seed=N stage real gameplay states.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const panel = document.getElementById('panel');
const endPanel = document.getElementById('endPanel');
const pauseTag = document.getElementById('pauseTag');
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 7) >>> 0;

// ---------- deterministic random ----------
function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash2 = (x, z) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- tuning ----------
const RINGS_PER_LEG = 8;
const RING_RADIUS = 17;          // world units; threading tolerance
const WORLD_X = 78;              // lateral flight corridor half-width
const ALT_MIN = 13, ALT_MAX = 150;
const DIFFS = [
  { name: 'Ember calm',   time: 95, obstacle: 0.55, wind: 0.0, dmg: 12 },
  { name: 'Ash wind', time: 82, obstacle: 0.85, wind: 0.6, dmg: 16 },
  { name: 'Eruption run',     time: 70, obstacle: 1.2,  wind: 1.2, dmg: 20 },
];

const S = {
  screen: 'title',           // title | play | pause | over
  difficulty: 1,
  leg: 1, score: 0, best: Number(localStorage.getItem('ember-mail-best') || 0),
  hull: 100, boost: 60, combo: 0, bestCombo: 0,
  ringsHit: 0, ringsTotal: 0, legRings: 0, landings: 0,
  parcels: 3, parcelsDropped: 0, parcelsDelivered: 0, bullseyes: 0,
  timeLeft: 82, elapsed: 0, distance: 0,
  phase: 'rings',            // rings | landing
  message: '', messageT: 0, flash: 0, shake: 0, invuln: 0,
  wind: 0, windT: 0, cockpit: false, muted: false,
  entities: [], particles: [], clouds: [],
  genZ: 0, ringQueue: [], courseRng: mulberry(SEED),
  legClearT: 0,
};
const P = { // the plane
  x: 0, y: 62, vx: 0, vy: 0, bank: 0, pitch: 0,
  speed: 128, throttle: 0.55, heading: 42, prop: 0,
};
const input = { left: 0, right: 0, up: 0, down: 0, thrUp: 0, thrDown: 0, boost: 0,
                pointer: null }; // pointer: {x:-1..1, y:-1..1} steering target

// ---------- course generation ----------
function resetRun(difficulty) {
  S.difficulty = difficulty;
  S.leg = 1; S.score = 0; S.hull = 100; S.boost = 60; S.combo = 0; S.bestCombo = 0;
  S.ringsHit = 0; S.ringsTotal = 0; S.landings = 0;
  S.parcels = 3; S.parcelsDropped = 0; S.parcelsDelivered = 0; S.bullseyes = 0;
  earned.clear(); toastQueue = []; toastT = 0; seedEmbers();
  logbook.length = 0;
  scoreParts.gates = 0; scoreParts.mail = 0;
  scoreParts.pickups = 0; scoreParts.landings = 0; S.elapsed = 0; S.distance = 0;
  S.flash = 0; S.shake = 0; S.invuln = 0; S.courseRng = mulberry(SEED * 7919 + difficulty * 131);
  P.x = 0; P.y = 62; P.vx = 0; P.vy = 0; P.bank = 0; P.pitch = 0;
  P.speed = 128; P.throttle = 0.55; P.heading = 42;
  startLeg(1);
}
function startLeg(leg) {
  S.leg = leg; S.phase = 'rings'; S.legRings = 0; S.legClearT = 0;
  S.timeLeft = Math.max(46, DIFFS[S.difficulty].time - (leg - 1) * 5);
  S.entities = []; S.particles = []; S.genZ = 420; S.genStep = 0; S.ringQueue = [];
  const rng = S.courseRng;
  let rx = 0, ry = 64;
  for (let i = 0; i < RINGS_PER_LEG; i++) {
    rx = clamp(rx + (rng() - 0.5) * 74, -52, 52);
    ry = clamp(ry + (rng() - 0.5) * 52, 30, 112);
    S.ringQueue.push({ x: rx, y: ry });
  }
  S.clouds = [];
  for (let i = 0; i < 26; i++) {
    S.clouds.push({ x: (rng() - 0.5) * 560, y: 95 + rng() * 90, z: rng() * 2600,
                    s: 26 + rng() * 46, dark: rng() < 0.16 + leg * 0.03 });
  }
  generateAhead(2600);
  say(leg === 1 ? 'Leg 1 — thread the gates, drop the mail!' : `Leg ${leg} — faster, windier. Mind the ash!`, 3.2);
}
function generateAhead(upto) {
  const rng = S.courseRng;
  const diff = DIFFS[S.difficulty];
  while (S.genZ < upto) {
    const z = S.genZ;
    S.genZ += 150; S.genStep++;
    // a ring every other step while the leg still has rings queued
    if (S.phase === 'rings' && S.ringQueue.length && S.genStep % 2 === 1) {
      const r = S.ringQueue.shift();
      S.entities.push({ kind: 'ring', x: r.x, y: r.y, z, done: false, pulse: rng() * 6 });
      continue;
    }
    if (S.genStep % 6 === 4) { // a lighthouse mail beacon on the coast below
      S.entities.push({ kind: 'beacon', x: (rng() - 0.5) * 96, y: 0, z,
                        done: false, seed: rng() * 100 });
      continue;
    }
    const roll = rng();
    const density = diff.obstacle * (0.75 + S.leg * 0.16);
    if (roll < 0.34 * density) {
      const kinds = ['storm', 'balloon', 'tower', 'birds'];
      const kind = kinds[Math.floor(rng() * kinds.length)];
      S.entities.push({
        kind, z, done: false, seed: rng() * 100,
        x: (rng() - 0.5) * 120,
        y: kind === 'tower' ? 0 : 34 + rng() * 74,
        h: 34 + rng() * 30, vx: kind === 'birds' ? (rng() < 0.5 ? -7 : 7) : 0,
      });
    } else if (roll < 0.34 * density + 0.3) {
      S.entities.push({ kind: rng() < 0.6 ? 'star' : 'fuel', z, done: false,
                        x: (rng() - 0.5) * 110, y: 30 + rng() * 80, seed: rng() * 100 });
    } else if (roll < 0.34 * density + 0.52) {
      S.entities.push({ kind: 'cloud', z, done: false, seed: rng() * 100,
                        x: (rng() - 0.5) * 300, y: 80 + rng() * 70, s: 30 + rng() * 40 });
    }
  }
}
function nextRing() { return S.entities.find(e => e.kind === 'ring' && !e.done) || null; }
function runway() { return S.entities.find(e => e.kind === 'runway') || null; }
function say(text, seconds = 2.4) { S.message = text; S.messageT = seconds; statusEl.textContent = text; }

// ---------- sound (all synthesized, starts on first user gesture) ----------
const AudioFX = {
  ctx: null, engine: null, engineGain: null, windGain: null,
  ensure() {
    if (this.ctx || SHOT) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const c = this.ctx;
      this.engine = c.createOscillator(); this.engine.type = 'sawtooth';
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
      this.engineGain = c.createGain(); this.engineGain.gain.value = 0;
      this.engine.connect(lp).connect(this.engineGain).connect(c.destination);
      this.engine.start();
      const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const noise = c.createBufferSource(); noise.buffer = buf; noise.loop = true;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900;
      this.windGain = c.createGain(); this.windGain.gain.value = 0;
      noise.connect(bp).connect(this.windGain).connect(c.destination);
      noise.start();
    } catch { this.ctx = null; }
  },
  update() {
    if (!this.ctx) return;
    const on = S.screen === 'play' && !S.muted;
    const t = this.ctx.currentTime;
    this.engine.frequency.setTargetAtTime(52 + P.throttle * 74 + (input.boost ? 22 : 0), t, 0.1);
    this.engineGain.gain.setTargetAtTime(on ? 0.045 + P.throttle * 0.05 : 0, t, 0.15);
    this.windGain.gain.setTargetAtTime(on ? clamp((P.speed - 90) / 160, 0, 1) * 0.05 : 0, t, 0.2);
  },
  tone(freq, dur, type = 'sine', vol = 0.16, slide = 0) {
    if (!this.ctx || S.muted) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = freq;
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), c.currentTime + dur);
    g.gain.setValueAtTime(vol, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + dur);
  },
  chime(combo) { this.tone(660 + combo * 60, 0.22, 'sine', 0.18); this.tone(990 + combo * 60, 0.3, 'sine', 0.1); },
  thud() { this.tone(90, 0.35, 'triangle', 0.3, -50); },
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone(f, 0.4, 'triangle', 0.16), i * 130)); },
};

// ---------- simulation ----------
function burst(x, y, color, n = 16, spread = 26) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (0.3 + Math.random()) * spread;
    S.particles.push({ x, y, z: 6, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
                       life: 0.7 + Math.random() * 0.5, color, size: 1.6 + Math.random() * 2.4 });
  }
}
function damage(amount, why) {
  if (S.invuln > 0) return;
  S.hull -= amount; S.invuln = 1.1; S.flash = 1; S.shake = 1; S.combo = 0;
  logEvent('damage', why);
  AudioFX.thud(); say(why, 2.2);
  burst(P.x, P.y, '#ff8a5c', 20, 34);
  if (S.hull <= 0) gameOver('hull');
}
function gameOver(cause) {
  S.screen = 'over'; S.hull = Math.max(0, S.hull);
  if (S.score > S.best) { S.best = S.score; localStorage.setItem('ember-mail-best', String(S.best)); }
  const titles = { hull: 'Down in the shallows', time: 'Dark on the ember coast', ground: 'A very firm arrival' };
  const texts = {
    hull: 'The old girl took one knock too many and settled onto the lagoon. The lighthouse keeper is already rowing out with the mailbag.',
    time: 'The sun dropped behind the volcano and the beacons took over the coast. Undelivered mail waits for dawn.',
    ground: 'Ember-lit fields are beautiful from above and surprisingly final from inside them.',
  };
  document.getElementById('endKicker').textContent = `LEG ${S.leg} · ${DIFFS[S.difficulty].name.toUpperCase()}`;
  document.getElementById('endTitle').textContent = titles[cause] || titles.hull;
  document.getElementById('endText').textContent = texts[cause] || texts.hull;
  document.getElementById('endStats').innerHTML = [
    ['Score', S.score], ['Best', S.best],
    ['Gates', `${S.ringsHit}/${S.ringsTotal}`], ['Landings', S.landings],
    ['Mail delivered', `${S.parcelsDelivered}/${S.parcelsDropped}`], ['Parcels left', S.parcels],
    ['Best combo', `×${S.bestCombo}`], ['Distance', `${(S.distance / 1000).toFixed(1)} km`],
  ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  endPanel.classList.remove('hidden'); panel.classList.add('hidden');
  statusEl.textContent = `Flight over. Score ${S.score}.`;
}
function legComplete() {
  S.landings++;
  const bonus = 400 + Math.round(S.timeLeft) * 6 + Math.round(S.hull) * 2;
  addScore('landings', bonus);
  logEvent('landing', `Leg ${S.leg} touchdown, bonus ${bonus}`);
  S.hull = Math.min(100, S.hull + 18); S.boost = 100;
  S.parcels = Math.min(5, S.parcels + 2);
  S.legClearT = 2.6; AudioFX.fanfare();
  say(`Touchdown! Leg ${S.leg} clear — bonus ${bonus}. Refuelled, patched, rolling again…`, 3.4);
  burst(P.x, P.y + 6, '#ffd166', 42, 44);
  startLeg(S.leg + 1);
  P.y = Math.max(P.y, 44); P.x *= 0.4;
}

// ---------- ember ambience: drifting sparks off the volcanic coast ----------
// A purely cosmetic particle layer, separate from gameplay particles: warm
// sparks rise from the shore fields, drift with the wind, and fade out.
// They are seeded once, recycled forever, and never affect scoring.
const embers = [];
function seedEmbers() {
  embers.length = 0;
  for (let i = 0; i < 90; i++) {
    embers.push({
      x: (Math.random() - 0.5) * 340,
      y: Math.random() * 90,
      z: Math.random() * 1600,
      rise: 2.5 + Math.random() * 5,
      sway: Math.random() * Math.PI * 2,
      size: 0.8 + Math.random() * 1.7,
    });
  }
}
seedEmbers();
function updateEmbers(dt, dz) {
  for (const e of embers) {
    e.z -= dz * 0.96;
    e.y += e.rise * dt;
    e.sway += dt * 1.7;
    e.x += Math.sin(e.sway) * dt * 3 + S.wind * dt * 0.35;
    if (e.z < -30 || e.y > 150) {
      e.z = 1500 + Math.random() * 300;
      e.y = Math.random() * 26;
      e.x = (Math.random() - 0.5) * 340;
    }
  }
}
function drawEmbers() {
  ctx.save();
  for (const e of embers) {
    if (e.z < 24) continue;
    const p = project(e.x, e.y, e.z);
    if (p.x < -20 || p.x > W + 20 || p.y < -20 || p.y > H + 20) continue;
    const flicker = 0.55 + 0.45 * Math.sin(S.elapsed * 6 + e.sway * 3);
    const r = Math.max(0.7, e.size * p.k * 0.5);
    ctx.globalAlpha = 0.5 * flicker;
    ellipse(p.x, p.y, r * 2.4, r * 2.4, 'rgba(255,138,60,0.35)');
    ctx.globalAlpha = 0.9 * flicker;
    ellipse(p.x, p.y, r, r, '#ffb340');
  }
  ctx.restore();
}

// ---------- achievements: small toasts for mail-run milestones ----------
// Each achievement fires once per run, queues a toast under the compass,
// and is listed on the flight-over card. They reward the parcel game and
// clean flying, not just gate threading.
const ACHIEVEMENTS = [
  { id: 'first-mail', label: 'First delivery', test: () => S.parcelsDelivered >= 1 },
  { id: 'bullseye', label: 'Bullseye postman', test: () => S.bullseyes >= 1 },
  { id: 'combo-5', label: 'Combo ×5', test: () => S.bestCombo >= 5 },
  { id: 'clean-leg', label: 'Clean leg, hull intact', test: () => S.landings >= 1 && S.hull >= 99 },
  { id: 'three-legs', label: 'Three legs before dark', test: () => S.landings >= 3 },
  { id: 'mail-5', label: 'Five parcels home', test: () => S.parcelsDelivered >= 5 },
];
const earned = new Set();
let toastQueue = [];
let toastT = 0;
function checkAchievements() {
  for (const a of ACHIEVEMENTS) {
    if (!earned.has(a.id) && a.test()) {
      earned.add(a.id);
      toastQueue.push(a.label);
      AudioFX.tone(880, 0.16, 'triangle', 0.12);
      AudioFX.tone(1320, 0.22, 'triangle', 0.1);
    }
  }
}
function drawToasts() {
  if (toastT > 0) toastT -= 1 / 60;
  if (toastT <= 0 && toastQueue.length) toastT = 3.2;
  if (toastT <= 0 || !toastQueue.length) return;
  const label = toastQueue[0];
  if (toastT <= 1 / 60) toastQueue.shift();
  const alpha = clamp(Math.min(toastT, 3.2 - toastT + 0.4), 0, 1);
  ctx.save();
  ctx.globalAlpha = alpha;
  const wdt = 252;
  rr(V.cx - wdt / 2, 104, wdt, 40, 20, 'rgba(34,26,58,0.82)');
  ctx.strokeStyle = 'rgba(255,209,102,0.8)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(V.cx - wdt / 2, 104, wdt, 40, 20); ctx.stroke();
  text('✦ ' + label, V.cx, 125, 15.5, '#ffd166', 'center', 800);
  ctx.restore();
}

function dropParcel() {
  // F key: release one parcel; it keeps some forward speed under canopy.
  if (S.screen !== 'play') return;
  if (S.parcels <= 0) { say('Parcel bay empty — deliver one to restock.', 1.8); return; }
  S.parcels--; S.parcelsDropped++;
  S.entities.push({ kind: 'parcel', x: P.x, y: P.y - 5, z: 14, done: false,
                    vx: P.vx * 0.35, vy: -7, seed: Math.random() * 100 });
  AudioFX.tone(520, 0.22, 'sine', 0.12, -260);
  say('Parcel away!', 1.1);
}
function landParcel(e) {
  e.done = true;
  let best = null, bestD = 1e9;
  for (const b of S.entities) {
    if (b.kind !== 'beacon' || b.done) continue;
    const dist = Math.hypot(e.x - b.x, (e.z - b.z) * 0.55);
    if (dist < bestD) { bestD = dist; best = b; }
  }
  if (best && bestD <= 30) {
    best.done = true; S.parcelsDelivered++;
    S.combo++; S.bestCombo = Math.max(S.bestCombo, S.combo);
    const pts = bestD <= 13 ? 450 : 300;
    if (bestD <= 13) S.bullseyes++;
    addScore('mail', pts);
    logEvent('mail', `Parcel delivered +${pts}`);
    S.parcels = Math.min(5, S.parcels + 1); S.timeLeft += 3;
    AudioFX.chime(3);
    say(bestD <= 13 ? `Bullseye delivery! +${pts}` : `Mail delivered! +${pts}`, 2.0);
    burst(best.x, 10, '#ffd166', 30, 40);
  } else {
    say('Parcel in the drink — release earlier, line up on the beacon.', 2.0);
    AudioFX.tone(240, 0.25, 'sine', 0.1, -80);
    burst(e.x, 4, '#bfe0ec', 16, 26);
  }
}

function update(dt) {
  if (S.screen !== 'play') return;
  S.elapsed += dt;
  S.messageT = Math.max(0, S.messageT - dt);
  S.flash = Math.max(0, S.flash - dt * 2.2);
  S.shake = Math.max(0, S.shake - dt * 2.6);
  S.invuln = Math.max(0, S.invuln - dt);
  S.legClearT = Math.max(0, S.legClearT - dt);

  // steering: keyboard axes, or pointer position relative to centre
  let steerX = input.right - input.left;
  let steerY = input.up - input.down;
  if (input.pointer) {
    steerX = clamp(input.pointer.x * 1.6, -1, 1);
    steerY = clamp(-input.pointer.y * 1.6, -1, 1);
  }
  if (input.thrUp) P.throttle = clamp(P.throttle + dt * 0.55, 0, 1);
  if (input.thrDown) P.throttle = clamp(P.throttle - dt * 0.55, 0, 1);
  const boosting = input.boost && S.boost > 0;
  if (boosting) S.boost = Math.max(0, S.boost - dt * 26);
  else S.boost = Math.min(100, S.boost + dt * 3.2);

  const targetSpeed = 86 + P.throttle * 104 + (boosting ? 34 : 0) - steerY * 9;
  P.speed += clamp(targetSpeed - P.speed, -26 * dt, 20 * dt);
  const authority = clamp(P.speed / 130, 0.45, 1.25); // sluggish when slow: near-stall feel
  P.bank = lerp(P.bank, steerX * 0.95, 1 - Math.exp(-dt * 5.2));
  P.pitch = lerp(P.pitch, steerY * 0.55, 1 - Math.exp(-dt * 4.6));
  P.heading = (P.heading + P.bank * 26 * dt + 360) % 360;

  // wind gusts grow with leg and difficulty
  S.windT -= dt;
  if (S.windT <= 0) {
    S.windT = 2.6 + Math.random() * 2.4;
    S.wind = (Math.random() - 0.5) * 2 * DIFFS[S.difficulty].wind * (2.2 + S.leg * 1.5);
  }
  P.vx = lerp(P.vx, steerX * 44 * authority + S.wind, 1 - Math.exp(-dt * 3.4));
  const stall = P.speed < 96;
  P.vy = lerp(P.vy, steerY * 34 * authority - (stall ? 17 : 0) + (P.speed - 128) * 0.045,
              1 - Math.exp(-dt * 3.2));
  P.x = clamp(P.x + P.vx * dt, -WORLD_X, WORLD_X);
  P.y += P.vy * dt;
  if (P.y >= ALT_MAX) { P.y = ALT_MAX; P.vy = Math.min(P.vy, 0); }
  if (P.y <= ALT_MIN) {
    if (S.phase !== 'landing' || P.speed > 158) { P.y = ALT_MIN + 4; P.vy = 12; damage(14, 'Ground strike! Climb, climb!'); if (S.screen !== 'play') return; }
    else P.y = ALT_MIN;
  }
  P.prop += dt * (14 + P.throttle * 46);

  const dz = P.speed * dt * 1.55;
  S.distance += dz;
  S.timeLeft -= dt;
  if (S.timeLeft <= 0) { S.timeLeft = 0; gameOver('time'); return; }
  if (S.timeLeft < 10.05 && Math.floor(S.timeLeft) !== Math.floor(S.timeLeft + dt)) AudioFX.tone(880, 0.09, 'square', 0.05);

  for (const c of S.clouds) {
    c.z -= dz * 0.92;
    if (c.z < -160) { c.z += 2760; c.x = (Math.random() - 0.5) * 560; }
  }
  S.genZ -= dz;
  generateAhead(2600);

  for (const e of S.entities) {
    if (e.kind !== 'parcel' || e.done) continue;
    e.vy = Math.max(e.vy - 26 * dt, -19);       // parachute caps the fall
    e.y += e.vy * dt; e.x += (e.vx + S.wind * 0.6) * dt;
    e.z += P.speed * 0.62 * dt;                 // falls behind the plane
    if (e.y <= 2) landParcel(e);
  }
  for (const e of S.entities) {
    const prevZ = e.z;
    e.z -= dz;
    if (e.kind === 'birds') e.x += e.vx * dt;
    if (e.done || prevZ <= 0 || e.z > 0) continue;
    // the entity just crossed the plane's z: judge it
    const dx = P.x - e.x, dy = P.y - e.y;
    if (e.kind === 'ring') {
      e.done = true; S.ringsTotal++;
      const ring = nextRing();
      if (Math.hypot(dx, dy) <= RING_RADIUS) {
        S.combo++; S.bestCombo = Math.max(S.bestCombo, S.combo);
        S.ringsHit++; S.legRings++;
        const pts = 100 + S.combo * 25 + (Math.hypot(dx, dy) < 6 ? 50 : 0);
        addScore('gates', pts);
        logEvent('gate', `Gate ${S.legRings}/${RINGS_PER_LEG} +${pts}`);
        S.boost = Math.min(100, S.boost + 16);
        S.timeLeft += 2.5;
        AudioFX.chime(S.combo);
        say(Math.hypot(dx, dy) < 6 ? `Dead centre! +${pts}` : `Gate ${S.legRings}/${RINGS_PER_LEG}  +${pts}  combo ×${S.combo}`, 1.7);
        burst(e.x, e.y, '#ffd166', 26, 38);
        if (S.legRings >= RINGS_PER_LEG && S.phase === 'rings') {
          S.phase = 'landing';
          S.entities.push({ kind: 'runway', x: 0, y: 0, z: Math.max(1150, (ring ? ring.z : 0) + 1150), done: false });
          S.timeLeft += 26;
          say('All gates! Runway ahead — slow down, line up, sink to the strip.', 3.6);
        }
      } else {
        S.combo = 0;
        say('Missed the gate — the next one still counts.', 1.9);
        AudioFX.tone(220, 0.25, 'sine', 0.1, -70);
        if (!nextRing() && S.phase === 'rings') { // ran out of rings: still land to finish the leg
          S.phase = 'landing';
          S.entities.push({ kind: 'runway', x: 0, y: 0, z: 1150, done: false });
          S.timeLeft += 26;
          say('Gates done — bring her home to the runway.', 3.2);
        }
      }
    } else if (e.kind === 'star' || e.kind === 'fuel') {
      if (Math.hypot(dx, dy) <= 15) {
        e.done = true;
        if (e.kind === 'star') { addScore('pickups', 150); say('Golden star +150', 1.4); burst(e.x, e.y, '#ffe29a', 18, 30); }
        else { S.boost = 100; S.timeLeft += 5; say('Fuel drum — boost full, +5s', 1.6); burst(e.x, e.y, '#8ef0c1', 18, 30); }
        AudioFX.tone(1180, 0.18, 'sine', 0.12);
      }
    } else if (e.kind === 'runway') {
      const aligned = Math.abs(P.x) <= 15, low = P.y <= 34, slow = P.speed <= 156;
      if (aligned && low && slow) { e.done = true; legComplete(); return; }
      e.z = 1250; // go around: the strip comes back
      S.timeLeft = Math.max(6, S.timeLeft - 4);
      say(!aligned ? 'Go around — you were off the centreline. (−4s)'
        : !low ? 'Go around — too high over the threshold. Sink lower. (−4s)'
        : 'Go around — too hot. Throttle back below 156 kt. (−4s)', 3.2);
      AudioFX.tone(330, 0.3, 'triangle', 0.12, -90);
    } else if (e.kind !== 'cloud' && e.kind !== 'beacon' && e.kind !== 'parcel') {
      const hitR = e.kind === 'storm' ? 21 : e.kind === 'balloon' ? 14 : e.kind === 'birds' ? 13 : 11;
      const hitY = e.kind === 'tower' ? (P.y < e.h ? 0 : 999) : dy;
      if (Math.hypot(dx, hitY) <= hitR) {
        e.done = true;
        const why = { storm: 'Through the storm cell — hull groaning!', balloon: 'Clipped the balloon rigging!',
                      birds: 'Bird strike! Feathers everywhere.', tower: 'Scraped the radio tower!' }[e.kind];
        damage(DIFFS[S.difficulty].dmg + S.leg, why);
        if (S.screen !== 'play') return;
      }
    }
  }
  S.entities = S.entities.filter(e => e.z > -260 && !(e.done && e.z < -30));

  // wingtip trails + exhaust
  if (Math.abs(P.bank) > 0.45 || boosting) {
    for (const side of [-1, 1]) {
      S.particles.push({ x: P.x + side * 15, y: P.y - 1, z: 4, vx: -P.vx * 0.2, vy: -3,
                         life: 0.55, color: boosting ? '#ffb340' : 'rgba(255,255,255,0.85)', size: 2.2 });
    }
  }
  for (const p of S.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.z -= dz * 0.55; p.life -= dt; }
  S.particles = S.particles.filter(p => p.life > 0 && p.z > -80);
  updateEmbers(dt, dz);
  checkAchievements();
  AudioFX.update();
}

// ---------- rendering ----------
let W = 1280, H = 800, DPR = 1;
function resize() {
  DPR = Math.min(1.6, window.devicePixelRatio || 1);
  W = window.innerWidth; H = window.innerHeight;
  canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
}
window.addEventListener('resize', resize); resize();

const V = { cx: 0, horizon: 0, camY: 0 };
function project(x, y, z) {
  const k = 880 / (Math.max(z, -60) + 190);
  return { x: V.cx + (x - P.x * 0.82) * k, y: V.horizon - (y - V.camY) * k, k };
}
function poly(points, fill) {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
}
function ellipse(x, y, rx, ry, fill) {
  ctx.beginPath(); ctx.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, Math.PI * 2);
  ctx.fillStyle = fill; ctx.fill();
}
function rr(x, y, w, h, r, fill) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
}
function text(str, x, y, size, color, align = 'left', weight = 700) {
  ctx.font = `${weight} ${size}px "Avenir Next","Segoe UI",system-ui,sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

// island field: deterministic blobs in 640-unit super-cells of world space
function landAt(wx, wz) {
  const cell = 640, gx = Math.floor(wx / cell), gz = Math.floor(wz / cell);
  let best = -1;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const h = hash2(gx + i, gz + j);
    if (h < 0.34) continue; // open sea super-cell
    const cxw = (gx + i + 0.2 + hash2(gx + i, gz + j + 50) * 0.6) * cell;
    const czw = (gz + j + 0.2 + hash2(gx + i + 50, gz + j) * 0.6) * cell;
    const radius = 150 + h * 230;
    const d = Math.hypot(wx - cxw, (wz - czw) * 0.82) / radius;
    best = Math.max(best, 1 - d);
  }
  return best; // >0 land, higher = deeper inland / higher ground
}
const LAND_COLORS = ['#7a8c3f', '#97a344', '#b5a04a', '#c98a3d', '#5f7d3a', '#a86a35'];
const SEA_COLORS = ['#274b6d', '#2c5578', '#234263', '#31597e'];

function drawSky() {
  const g = ctx.createLinearGradient(0, 0, 0, V.horizon * 1.25);
  g.addColorStop(0, '#2c2a5e'); g.addColorStop(0.42, '#7a4a7d');
  g.addColorStop(0.74, '#d97b5a'); g.addColorStop(1, '#ffc46b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, V.horizon + 2);
  // sun with halo, drifting slowly with heading
  const sunX = W * 0.74 - ((P.heading - 42) * 2.2), sunY = V.horizon - H * 0.13;
  const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 190);
  halo.addColorStop(0, 'rgba(255,236,180,0.95)'); halo.addColorStop(0.25, 'rgba(255,205,110,0.45)');
  halo.addColorStop(1, 'rgba(255,205,110,0)');
  ctx.fillStyle = halo; ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ellipse(sunX, sunY, 46, 46, '#ffdf9e');
  // distant volcano / island silhouettes (parallax by heading + distance)
  for (let layer = 0; layer < 2; layer++) {
    const base = V.horizon + 2, amp = layer ? 54 : 92;
    ctx.beginPath(); ctx.moveTo(0, base);
    const off = P.heading * (layer ? 3.2 : 1.7) + S.distance * (layer ? 0.012 : 0.005);
    for (let x = 0; x <= W; x += 16) {
      const n = Math.sin((x + off) * 0.004 + layer * 9) * 0.55
              + Math.sin((x + off) * 0.011 + layer * 4) * 0.3
              + Math.sin((x + off) * 0.027) * 0.15;
      ctx.lineTo(x, base - Math.max(0, n + 0.42) * amp);
    }
    ctx.lineTo(W, base); ctx.closePath();
    ctx.fillStyle = layer ? 'rgba(58,42,84,0.82)' : 'rgba(112,74,104,0.55)';
    ctx.fill();
  }
  // high clouds behind everything
  for (const c of S.clouds) {
    if (c.z < 240) continue;
    const p = project(c.x, c.y, c.z);
    if (p.x < -260 || p.x > W + 260 || p.y > V.horizon + 30) continue;
    drawCloud(p.x, p.y, c.s * p.k * 0.5, c.dark, 0.78);
  }
}
function drawCloud(x, y, s, dark, alpha = 1) {
  ctx.save(); ctx.globalAlpha = alpha;
  const body = dark ? '#40354e' : '#ffe4d6', shade = dark ? '#2e2638' : '#f2c4b8';
  ellipse(x, y + s * 0.16, s * 1.15, s * 0.42, shade);
  ellipse(x - s * 0.55, y, s * 0.62, s * 0.4, body);
  ellipse(x + s * 0.1, y - s * 0.24, s * 0.78, s * 0.52, body);
  ellipse(x + s * 0.68, y + s * 0.02, s * 0.58, s * 0.38, body);
  if (dark) { // rain skirt + lightning flicker
    ctx.strokeStyle = 'rgba(160,190,220,0.5)'; ctx.lineWidth = Math.max(1, s * 0.03);
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath(); ctx.moveTo(x + i * s * 0.3, y + s * 0.42);
      ctx.lineTo(x + i * s * 0.3 - s * 0.12, y + s * 0.95); ctx.stroke();
    }
  }
  ctx.restore();
}
function drawTerrain() {
  // sea base below horizon
  const g = ctx.createLinearGradient(0, V.horizon, 0, H);
  g.addColorStop(0, '#2c5578'); g.addColorStop(1, '#16283f');
  ctx.fillStyle = g; ctx.fillRect(0, V.horizon, W, H - V.horizon);
  const row = 46, baseWz = Math.floor(S.distance / row) * row;
  const features = [];
  for (let r = 42; r >= -1; r--) {
    const wz0 = baseWz + r * row, z0 = wz0 - S.distance, z1 = z0 + row;
    if (z1 < -40) continue;
    for (let gx = -9; gx <= 9; gx++) {
      const wx0 = gx * row, wx1 = wx0 + row;
      const land = landAt(wx0 + row / 2, wz0 + row / 2);
      const h = hash2(gx, Math.floor(wz0 / row));
      let color;
      if (land > 0.34) color = LAND_COLORS[Math.floor(h * LAND_COLORS.length)];
      else if (land > 0.1) color = h < 0.5 ? '#a8a04a' : '#c98a3d';       // shore fields
      else if (land > -0.015) color = '#d9a05f';                              // sand rim
      else color = SEA_COLORS[Math.floor(h * SEA_COLORS.length)];
      const a = project(wx0, 0, Math.max(z0, -30)), b = project(wx1, 0, Math.max(z0, -30));
      const c = project(wx1, 0, z1), d = project(wx0, 0, z1);
      if (z0 < 0) { // nearest row runs off the bottom of the frame
        a.x = V.cx + (a.x - V.cx) * 2.1; b.x = V.cx + (b.x - V.cx) * 2.1;
        a.y = H + 40; b.y = H + 40;
      }
      if (Math.max(a.y, b.y) < V.horizon - 4) continue;
      poly([a, b, c, d], color);
      if (land > 0.12 && z0 > 30 && z0 < 760 && h > 0.62) {
        features.push({ x: wx0 + row * (0.25 + h * 0.5), z: z0 + row * 0.5, h, land });
      }
    }
  }
  // trees and village houses on near land, far-to-near
  features.sort((a, b) => b.z - a.z);
  for (const f of features) {
    const p = project(f.x, 0, f.z), s = p.k;
    if (p.x < -60 || p.x > W + 60) continue;
    if (f.h > 0.9) { // house with a red roof
      rr(p.x - 4.4 * s, p.y - 4.6 * s, 8.8 * s, 4.6 * s, 0.6 * s, '#fff3da');
      poly([{ x: p.x - 5.6 * s, y: p.y - 4.6 * s }, { x: p.x, y: p.y - 8.2 * s },
            { x: p.x + 5.6 * s, y: p.y - 4.6 * s }], '#c8432b');
    } else { // palm-ish tree: trunk + canopy blobs
      ctx.strokeStyle = '#6b4a2a'; ctx.lineWidth = Math.max(1, 0.55 * s);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + 0.8 * s, p.y - 5.4 * s); ctx.stroke();
      ellipse(p.x + 0.8 * s, p.y - 6.4 * s, 3.6 * s, 2.5 * s, '#4a6b2f');
      ellipse(p.x - 1.6 * s, p.y - 5.4 * s, 2.6 * s, 1.9 * s, '#2c9448');
      ellipse(p.x + 3.2 * s, p.y - 5.4 * s, 2.6 * s, 1.9 * s, '#2c9448');
    }
  }
  // sun glitter on the sea
  ctx.fillStyle = 'rgba(255,230,170,0.5)';
  for (let i = 0; i < 42; i++) {
    const z = 120 + hash2(i, Math.floor(S.distance / 90)) * 1500;
    const p = project(90 + (hash2(i, 7) - 0.5) * 190, 0, z);
    if (p.y > V.horizon && p.y < H) ctx.fillRect(p.x, p.y, 3 + p.k * 7, 1.6);
  }
}

function drawRunway(e) {
  const near = project(e.x, 0, e.z), far = project(e.x, 0, e.z + 720);
  const wN = 24 * near.k, wF = 24 * far.k;
  // island apron + strip
  poly([{ x: near.x - wN * 2.1, y: near.y + 6 }, { x: near.x + wN * 2.1, y: near.y + 6 },
        { x: far.x + wF * 2.1, y: far.y }, { x: far.x - wF * 2.1, y: far.y }], '#8a7a3d');
  poly([{ x: near.x - wN, y: near.y }, { x: near.x + wN, y: near.y },
        { x: far.x + wF, y: far.y }, { x: far.x - wF, y: far.y }], '#39424e');
  // threshold bars + centreline dashes
  for (let i = -3; i <= 3; i++) {
    const bx = e.x + i * 4.8;
    const a = project(bx - 1.5, 0, e.z + 4), b = project(bx + 1.5, 0, e.z + 4);
    const c = project(bx + 1.5, 0, e.z + 34), d = project(bx - 1.5, 0, e.z + 34);
    poly([a, b, c, d], '#ffffff');
  }
  for (let i = 0; i < 10; i++) {
    const a = project(e.x, 0, e.z + 50 + i * 66), b = project(e.x, 0, e.z + 84 + i * 66);
    poly([{ x: a.x - 0.7 * a.k, y: a.y }, { x: a.x + 0.7 * a.k, y: a.y },
          { x: b.x + 0.7 * b.k, y: b.y }, { x: b.x - 0.7 * b.k, y: b.y }], '#ffe9a8');
  }
  // edge lights + PAPI glide lights + windsock + tower hut
  const t = S.elapsed * 2.4;
  for (let i = 0; i <= 11; i++) {
    const p = project(e.x, 0, e.z + i * 62), on = Math.sin(t - i * 0.9) > 0;
    for (const side of [-1, 1]) ellipse(p.x + side * 25.5 * p.k, p.y - 1.2 * p.k,
      Math.max(1.4, 0.85 * p.k), Math.max(1.4, 0.85 * p.k), on ? '#ffd166' : '#8a6a2a');
  }
  for (let i = 1; i <= 5; i++) {
    const p = project(e.x, 0, e.z - i * 46);
    if (e.z - i * 46 > 16) ellipse(p.x, p.y - 1.4 * p.k, Math.max(1.6, 1.05 * p.k), Math.max(1.6, 1.05 * p.k), '#ffffff');
  }
  const hut = project(e.x + 40, 0, e.z + 150);
  rr(hut.x - 6 * hut.k, hut.y - 9 * hut.k, 12 * hut.k, 9 * hut.k, hut.k, '#fff3da');
  poly([{ x: hut.x - 7.4 * hut.k, y: hut.y - 9 * hut.k }, { x: hut.x, y: hut.y - 14 * hut.k },
        { x: hut.x + 7.4 * hut.k, y: hut.y - 9 * hut.k }], '#0f6f7a');
  rr(hut.x - 3.4 * hut.k, hut.y - 7.6 * hut.k, 6.8 * hut.k, 3.4 * hut.k, 0.5 * hut.k, '#bfe9ff');
  const sock = project(e.x - 30, 0, e.z + 60);
  ctx.strokeStyle = '#e8eef2'; ctx.lineWidth = Math.max(1, 0.5 * sock.k);
  ctx.beginPath(); ctx.moveTo(sock.x, sock.y); ctx.lineTo(sock.x, sock.y - 11 * sock.k); ctx.stroke();
  const flap = Math.sin(S.elapsed * 5) * 0.8;
  poly([{ x: sock.x, y: sock.y - 11 * sock.k },
        { x: sock.x + (7 + S.wind) * sock.k, y: sock.y - (10.2 - flap) * sock.k },
        { x: sock.x, y: sock.y - 9.2 * sock.k }], '#ff7a2e');
}
function drawEntity(e, isNext) {
  const p = project(e.x, e.y, e.z), s = p.k;
  if (p.x < -320 || p.x > W + 320 || p.y < -320 || p.y > H + 320) return;
  const t = S.elapsed;
  if (e.kind === 'ring') {
    const r = RING_RADIUS * s;
    const gold = isNext;
    ctx.save();
    ctx.shadowColor = gold ? 'rgba(255,180,40,0.9)' : 'rgba(90,200,230,0.55)';
    ctx.shadowBlur = gold ? 26 : 10;
    ctx.lineWidth = Math.max(2, r * 0.13);
    ctx.strokeStyle = gold ? '#ffb340' : 'rgba(120,215,240,0.8)';
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(1, r * 0.045); ctx.strokeStyle = gold ? '#fff0c0' : '#dff6ff';
    ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.9, 0, Math.PI * 2); ctx.stroke();
    // chevrons pointing in, and a pulsing beacon on the next ring
    ctx.fillStyle = gold ? '#ffd166' : 'rgba(160,225,245,0.8)';
    for (let i = 0; i < 4; i++) {
      const a = t * (gold ? 1.4 : 0.5) + i * Math.PI / 2 + e.pulse;
      const cxp = p.x + Math.cos(a) * r, cyp = p.y + Math.sin(a) * r;
      ellipse(cxp, cyp, Math.max(1.6, r * 0.07), Math.max(1.6, r * 0.07), ctx.fillStyle);
    }
    if (gold) {
      const bob = Math.sin(t * 3.2) * r * 0.08;
      poly([{ x: p.x - r * 0.22, y: p.y - r * 1.45 + bob }, { x: p.x + r * 0.22, y: p.y - r * 1.45 + bob },
            { x: p.x, y: p.y - r * 1.12 + bob }], '#ffb340');
    }
    ctx.restore();
  } else if (e.kind === 'storm') {
    drawCloud(p.x, p.y, 17 * s, true, 0.96);
    if (Math.sin(t * 7 + e.seed) > 0.86) { // lightning
      ctx.strokeStyle = '#ffe97a'; ctx.lineWidth = Math.max(1.4, 0.5 * s);
      ctx.beginPath(); let lx = p.x, ly = p.y + 6 * s; ctx.moveTo(lx, ly);
      for (let i = 0; i < 4; i++) { lx += (hash2(i, e.seed) - 0.5) * 9 * s; ly += 6 * s; ctx.lineTo(lx, ly); }
      ctx.stroke();
    }
  } else if (e.kind === 'cloud') {
    drawCloud(p.x, p.y, e.s * s * 0.4, false, 0.85);
  } else if (e.kind === 'balloon') {
    const bobY = p.y + Math.sin(t * 1.3 + e.seed) * 2.2 * s;
    const stripes = ['#ff5a4e', '#fff3da', '#ffb340', '#0f8b8d', '#ff5a4e'];
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.ellipse(p.x, bobY, 9.5 * s, 11.5 * s, 0, Math.PI * (0.5 + i * 0.2), Math.PI * (0.5 + (i + 1) * 0.2));
      ctx.lineTo(p.x, bobY + 11.5 * s); ctx.closePath();
      ctx.fillStyle = stripes[i]; ctx.fill();
    }
    ctx.strokeStyle = 'rgba(60,40,20,0.8)'; ctx.lineWidth = Math.max(1, 0.35 * s);
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(p.x + side * 6.4 * s, bobY + 8.6 * s);
      ctx.lineTo(p.x + side * 2.6 * s, bobY + 15.4 * s); ctx.stroke();
    }
    rr(p.x - 3.2 * s, bobY + 15.2 * s, 6.4 * s, 4.6 * s, 0.8 * s, '#8a5a33');
  } else if (e.kind === 'tower') {
    const base = project(e.x, 0, e.z), top = project(e.x, e.h, e.z);
    ctx.strokeStyle = '#5a3b3b'; ctx.lineWidth = Math.max(1.2, 0.8 * s);
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(base.x + side * 5.4 * s, base.y);
      ctx.lineTo(top.x + side * 1.1 * s, top.y); ctx.stroke();
    }
    ctx.lineWidth = Math.max(1, 0.45 * s); ctx.strokeStyle = '#7a4a4a';
    for (let i = 1; i < 5; i++) {
      const y0 = lerp(base.y, top.y, i / 5), wdt = lerp(5.4, 1.1, i / 5) * s;
      ctx.beginPath(); ctx.moveTo(base.x - wdt, y0); ctx.lineTo(base.x + wdt, y0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(base.x - wdt, y0); ctx.lineTo(base.x + wdt, lerp(base.y, top.y, (i + 1) / 5)); ctx.stroke();
    }
    const blink = Math.sin(t * 4 + e.seed) > 0;
    ellipse(top.x, top.y - 1.6 * s, Math.max(1.6, 1.1 * s), Math.max(1.6, 1.1 * s), blink ? '#ff4444' : '#7a2222');
    ctx.strokeStyle = '#444'; ctx.beginPath(); ctx.moveTo(top.x, top.y);
    ctx.lineTo(top.x, top.y - 6 * s); ctx.stroke();
  } else if (e.kind === 'birds') {
    ctx.strokeStyle = '#22303c'; ctx.lineWidth = Math.max(1.2, 0.55 * s); ctx.lineCap = 'round';
    for (let i = 0; i < 7; i++) {
      const bx = p.x + (i - 3) * 5.2 * s + Math.abs(i - 3) * 1.4 * s * Math.sign(e.vx);
      const by = p.y + Math.abs(i - 3) * 2.6 * s + Math.sin(t * 6 + i) * 0.8 * s;
      const flap = Math.sin(t * 11 + i * 1.3) * 2.4 * s;
      ctx.beginPath();
      ctx.moveTo(bx - 3.4 * s, by - flap); ctx.quadraticCurveTo(bx, by + 1.2 * s, bx + 3.4 * s, by - flap);
      ctx.stroke();
    }
  } else if (e.kind === 'star' || e.kind === 'fuel') {
    const bobY = p.y + Math.sin(t * 2.6 + e.seed) * 1.8 * s;
    ctx.save(); ctx.shadowBlur = 16;
    if (e.kind === 'star') {
      ctx.shadowColor = 'rgba(255,210,80,0.95)';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5 + t * 1.2;
        const rad = (i % 2 ? 3.4 : 7.6) * s;
        const px = p.x + Math.cos(a) * rad, py = bobY + Math.sin(a) * rad;
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.closePath(); ctx.fillStyle = '#ffd166'; ctx.fill();
      ctx.strokeStyle = '#b97a00'; ctx.lineWidth = Math.max(1, 0.4 * s); ctx.stroke();
    } else {
      ctx.shadowColor = 'rgba(90,240,170,0.9)';
      rr(p.x - 4.6 * s, bobY - 6 * s, 9.2 * s, 12 * s, 1.6 * s, '#1fae6b');
      rr(p.x - 4.6 * s, bobY - 1.8 * s, 9.2 * s, 3.4 * s, 0.6 * s, '#fff3da');
      text('F', p.x, bobY - 0.1 * s, Math.max(7, 5.4 * s), '#0d5c38', 'center', 800);
    }
    ctx.restore();
  } else if (e.kind === 'beacon') {
    // lighthouse mail target: striped tower, rotating beam, ground rings
    const base = project(e.x, 0, e.z), top = project(e.x, 30, e.z);
    for (const [rad, col] of [[26, 'rgba(255,209,102,0.30)'],
                              [17, 'rgba(255,246,227,0.4)'],
                              [8.5, e.done ? 'rgba(46,255,161,0.75)'
                                           : 'rgba(255,90,78,0.8)']]) {
      ctx.beginPath();
      ctx.ellipse(base.x, base.y, rad * s, rad * s * 0.30, 0, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
    }
    const tw = 4.6 * s;
    for (let i = 0; i < 4; i++) {
      const y0 = lerp(base.y, top.y, i / 4), y1 = lerp(base.y, top.y, (i + 1) / 4);
      const w0 = tw * (1 - i * 0.13), w1 = tw * (1 - (i + 1) * 0.13);
      poly([{ x: base.x - w0, y: y0 }, { x: base.x + w0, y: y0 },
            { x: base.x + w1, y: y1 }, { x: base.x - w1, y: y1 }],
           i % 2 ? '#fff3da' : '#c8432b');
    }
    rr(top.x - 3.4 * s, top.y - 4.6 * s, 6.8 * s, 4.6 * s, 0.8 * s, '#2c3646');
    const lampOn = !e.done && Math.sin(t * 2.6 + e.seed) > -0.2;
    ellipse(top.x, top.y - 2.3 * s, Math.max(1.8, 2.1 * s),
            Math.max(1.8, 2.1 * s), lampOn ? '#ffe97a' : '#8a7a4a');
    if (lampOn) { // sweeping beam
      const ba = Math.sin(t * 1.4 + e.seed) * 0.9;
      ctx.save(); ctx.globalAlpha = 0.20;
      poly([{ x: top.x, y: top.y - 2.3 * s },
            { x: top.x + Math.cos(ba) * 64 * s,
              y: top.y - 2.3 * s + Math.sin(ba) * 20 * s - 7 * s },
            { x: top.x + Math.cos(ba) * 64 * s,
              y: top.y - 2.3 * s + Math.sin(ba) * 20 * s + 7 * s }],
           '#ffe97a');
      ctx.restore();
    }
    if (!e.done) text('MAIL', base.x, base.y + 7 * s, Math.max(8, 5.6 * s),
                      'rgba(255,246,227,0.95)', 'center', 800);
  } else if (e.kind === 'parcel') {
    // parcel under a striped parachute
    const sway = Math.sin(t * 3.4 + e.seed) * 1.6 * s;
    ctx.beginPath(); ctx.arc(p.x + sway, p.y - 4.4 * s, 6.4 * s, Math.PI, 0);
    ctx.closePath(); ctx.fillStyle = '#ff8a5c'; ctx.fill();
    ctx.beginPath(); ctx.arc(p.x + sway, p.y - 4.4 * s, 3.6 * s, Math.PI, 0);
    ctx.closePath(); ctx.fillStyle = '#fff3da'; ctx.fill();
    ctx.strokeStyle = 'rgba(60,40,20,0.85)';
    ctx.lineWidth = Math.max(1, 0.35 * s);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(p.x + sway + side * 6.2 * s, p.y - 4.4 * s);
      ctx.lineTo(p.x + side * 2.2 * s, p.y + 1.4 * s); ctx.stroke();
    }
    rr(p.x - 3.1 * s, p.y + 1.2 * s, 6.2 * s, 5.0 * s, 0.7 * s, '#b07a3f');
    ctx.fillStyle = '#8a5a33';
    ctx.fillRect(p.x - 0.7 * s, p.y + 1.2 * s, 1.4 * s, 5.0 * s);
    rr(p.x - 1.9 * s, p.y + 2.6 * s, 3.8 * s, 2.2 * s, 0.4 * s, '#fff3da');
  }
}
function drawEntities() {
  const sorted = [...S.entities].sort((a, b) => b.z - a.z);
  const ring = nextRing();
  for (const e of sorted) {
    if (e.z < (e.kind === 'runway' || e.kind === 'cloud' || e.kind === 'beacon' ? -40 : 8)) continue;
    if (e.kind === 'runway') drawRunway(e);
    else drawEntity(e, e === ring);
  }
  for (const p of S.particles) {
    const s = project(p.x, p.y, Math.max(p.z, 2));
    ellipse(s.x, s.y, p.size * s.k * 0.55, p.size * s.k * 0.55, p.color);
  }
}

// the mail plane, chase view: cream fuselage, teal wings, red cheatline, lit nav lights
function drawPlane() {
  const bob = Math.sin(S.elapsed * 2.1) * 3;
  const x = V.cx + P.vx * 1.15, y = H * 0.70 - P.pitch * 46 + bob;
  const u = Math.min(W, H) / 46; // plane scale unit
  ctx.save();
  ctx.translate(x, y); ctx.rotate(P.bank * 0.72);
  if (S.invuln > 0 && Math.floor(S.elapsed * 14) % 2) ctx.globalAlpha = 0.55;
  // shadow of the wings on the airframe + main wing
  const wingGrad = ctx.createLinearGradient(-13 * u, 0, 13 * u, 0);
  wingGrad.addColorStop(0, '#0b5e57'); wingGrad.addColorStop(0.5, '#14a08e'); wingGrad.addColorStop(1, '#0b5e57');
  poly([{ x: -13.4 * u, y: 0.6 * u }, { x: -3.4 * u, y: -1.5 * u }, { x: 3.4 * u, y: -1.5 * u },
        { x: 13.4 * u, y: 0.6 * u }, { x: 12.6 * u, y: 2.3 * u }, { x: -12.6 * u, y: 2.3 * u }], wingGrad);
  // wing stripes + ailerons
  ctx.fillStyle = '#fff3da';
  ctx.fillRect(-11.6 * u, 0.55 * u, 1.5 * u, 1.6 * u);
  ctx.fillRect(10.1 * u, 0.55 * u, 1.5 * u, 1.6 * u);
  // fuselage (rear three-quarter): tapered body up to the nose
  const bodyGrad = ctx.createLinearGradient(-3 * u, 0, 3 * u, 0);
  bodyGrad.addColorStop(0, '#e8d9b8'); bodyGrad.addColorStop(0.5, '#fff8e6'); bodyGrad.addColorStop(1, '#d9c69c');
  ctx.beginPath();
  ctx.moveTo(-2.5 * u, 4.6 * u);
  ctx.quadraticCurveTo(-3.1 * u, -1 * u, -1.7 * u, -4.6 * u);
  ctx.quadraticCurveTo(-0.8 * u, -6.6 * u, 0, -6.8 * u);
  ctx.quadraticCurveTo(0.8 * u, -6.6 * u, 1.7 * u, -4.6 * u);
  ctx.quadraticCurveTo(3.1 * u, -1 * u, 2.5 * u, 4.6 * u);
  ctx.quadraticCurveTo(0, 5.6 * u, -2.5 * u, 4.6 * u);
  ctx.closePath(); ctx.fillStyle = bodyGrad; ctx.fill();
  ctx.strokeStyle = 'rgba(120,90,50,0.35)'; ctx.lineWidth = 1.2; ctx.stroke();
  // cheatline + tail fin + tailplane
  ctx.fillStyle = '#c8432b'; ctx.fillRect(-2.62 * u, 2.5 * u, 5.24 * u, 0.85 * u);
  poly([{ x: -0.55 * u, y: 4.4 * u }, { x: 0, y: 1.2 * u }, { x: 0.55 * u, y: 4.4 * u }], '#e8a33d');
  poly([{ x: -5.6 * u, y: 5.1 * u }, { x: 5.6 * u, y: 5.1 * u },
        { x: 4.7 * u, y: 6.3 * u }, { x: -4.7 * u, y: 6.3 * u }], '#14a08e');
  // canopy with sky reflection
  const canGrad = ctx.createLinearGradient(0, -5.4 * u, 0, -1.6 * u);
  canGrad.addColorStop(0, '#cfeeff'); canGrad.addColorStop(0.55, '#5fa8c9'); canGrad.addColorStop(1, '#2c5f7d');
  ctx.beginPath(); ctx.ellipse(0, -3.4 * u, 1.55 * u, 2.15 * u, 0, 0, Math.PI * 2);
  ctx.fillStyle = canGrad; ctx.fill();
  ctx.beginPath(); ctx.ellipse(-0.55 * u, -4.3 * u, 0.5 * u, 0.95 * u, -0.4, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill();
  // pilot helmet dot
  ellipse(0, -3.1 * u, 0.62 * u, 0.62 * u, '#ffb340');
  // propeller disc + blades at the nose
  ctx.save(); ctx.translate(0, -6.7 * u);
  ctx.beginPath(); ctx.ellipse(0, 0, 4.6 * u, 1.15 * u, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(40,40,48,0.16)'; ctx.fill();
  ctx.strokeStyle = 'rgba(40,40,48,0.4)'; ctx.lineWidth = 1.4; ctx.stroke();
  const pa = P.prop;
  ctx.strokeStyle = 'rgba(52,40,28,0.85)'; ctx.lineWidth = 0.55 * u; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(Math.cos(pa) * -4.3 * u, Math.sin(pa) * -1.05 * u);
  ctx.lineTo(Math.cos(pa) * 4.3 * u, Math.sin(pa) * 1.05 * u); ctx.stroke();
  ellipse(0, 0, 0.72 * u, 0.55 * u, '#c8432b');
  ctx.restore();
  // landing gear hint + nav lights (port red, starboard green, strobe white)
  ctx.fillStyle = '#333c44';
  rr(-2.2 * u, 4.9 * u, 0.9 * u, 1.5 * u, 0.4 * u, '#333c44');
  rr(1.3 * u, 4.9 * u, 0.9 * u, 1.5 * u, 0.4 * u, '#333c44');
  const strobe = Math.sin(S.elapsed * 6.5) > 0.82;
  ellipse(-13.2 * u, 1.1 * u, 0.5 * u, 0.5 * u, '#ff3333');
  ellipse(13.2 * u, 1.1 * u, 0.5 * u, 0.5 * u, '#2eff7a');
  if (strobe) ellipse(0, 5.6 * u, 0.65 * u, 0.65 * u, '#ffffff');
  ctx.restore();
  // soft shadow on the ground below
  const sh = project(P.x, 0, 26);
  ctx.save(); ctx.globalAlpha = clamp(0.34 - P.y / 520, 0.05, 0.3);
  ellipse(sh.x, Math.min(sh.y, H - 26), 120, 17, '#06222e');
  ctx.restore();
}
function drawCockpit() {
  const u = Math.min(W, H) / 46;
  // nose + prop ahead
  ctx.save(); ctx.translate(V.cx + P.vx * 0.7, H * 0.86 - P.pitch * 30); ctx.rotate(P.bank * 0.25);
  poly([{ x: -5.4 * u, y: 7 * u }, { x: -1.5 * u, y: -3.4 * u }, { x: 1.5 * u, y: -3.4 * u },
        { x: 5.4 * u, y: 7 * u }], '#e8d9b8');
  ctx.beginPath(); ctx.ellipse(0, -3.8 * u, 6.4 * u, 1.7 * u, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(40,40,48,0.18)'; ctx.fill();
  ctx.strokeStyle = 'rgba(52,40,28,0.8)'; ctx.lineWidth = 0.7 * u; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(Math.cos(P.prop) * -6 * u, -3.8 * u + Math.sin(P.prop) * -1.55 * u);
  ctx.lineTo(Math.cos(P.prop) * 6 * u, -3.8 * u + Math.sin(P.prop) * 1.55 * u); ctx.stroke();
  ctx.restore();
  // glareshield + pillars
  poly([{ x: 0, y: H }, { x: 0, y: H * 0.8 }, { x: W * 0.16, y: H * 0.9 }, { x: W * 0.16, y: H }], '#17242e');
  poly([{ x: W, y: H }, { x: W, y: H * 0.8 }, { x: W * 0.84, y: H * 0.9 }, { x: W * 0.84, y: H }], '#17242e');
  rr(W * 0.16, H * 0.9, W * 0.68, H * 0.1, 18, '#1d2f3c');
  text('EMBER COAST MAIL · PK-EMB', V.cx, H * 0.955, 13, '#ffb340', 'center', 800);
}

// ---------- HUD: lit instruments ----------
function gauge(x, y, r, value, min, max, label, unit, danger) {
  ctx.save();
  ellipse(x, y, r, r, 'rgba(10,30,44,0.82)');
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,214,150,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
  for (let i = 0; i <= 10; i++) {
    const a = a0 + (a1 - a0) * i / 10;
    ctx.strokeStyle = danger && i >= 8 ? '#ff5a4e' : '#cfe6ef';
    ctx.lineWidth = i % 5 === 0 ? 2.6 : 1.4;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * r * 0.8, y + Math.sin(a) * r * 0.8);
    ctx.lineTo(x + Math.cos(a) * r * 0.93, y + Math.sin(a) * r * 0.93);
    ctx.stroke();
  }
  const frac = clamp((value - min) / (max - min), 0, 1);
  const na = a0 + (a1 - a0) * frac;
  ctx.strokeStyle = '#ffb340'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(255,180,64,0.8)'; ctx.shadowBlur = 7;
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(na) * r * 0.74, y + Math.sin(na) * r * 0.74); ctx.stroke();
  ctx.shadowBlur = 0;
  ellipse(x, y, r * 0.11, r * 0.11, '#ffd166');
  text(String(Math.round(value)), x, y + r * 0.42, r * 0.34, '#fff6e3', 'center', 800);
  text(`${label} ${unit}`, x, y + r * 0.68, r * 0.19, '#9fc6d6', 'center', 700);
  ctx.restore();
}
function horizonBall(x, y, r) {
  ctx.save();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
  ctx.translate(x, y); ctx.rotate(-P.bank * 0.8);
  const off = P.pitch * r * 0.55;
  ctx.fillStyle = '#3f8fc4'; ctx.fillRect(-r * 1.4, -r * 1.4 + off, r * 2.8, r * 1.4);
  ctx.fillStyle = '#7a5a33'; ctx.fillRect(-r * 1.4, off, r * 2.8, r * 1.4);
  ctx.fillStyle = '#fff6e3'; ctx.fillRect(-r * 1.4, off - 1.2, r * 2.8, 2.4);
  ctx.restore();
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,214,150,0.65)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - r * 0.62, y); ctx.lineTo(x - r * 0.2, y); ctx.lineTo(x, y + r * 0.16);
  ctx.lineTo(x + r * 0.2, y); ctx.lineTo(x + r * 0.62, y); ctx.stroke();
  text('ATT', x, y + r * 0.72, r * 0.2, '#9fc6d6', 'center', 700);
}
function bar(x, y, w, frac, color, label) {
  rr(x, y, w, 13, 6.5, 'rgba(10,30,44,0.72)');
  if (frac > 0) rr(x + 2, y + 2, Math.max(8, (w - 4) * clamp(frac, 0, 1)), 9, 4.5, color);
  text(label, x + w + 10, y + 7, 12.5, '#eaf6fb', 'left', 700);
}
// ---------- minimap: a little radar of the coast ahead ----------
// The plane sits at the bottom centre; gates are gold rings, beacons are
// lighthouse dots with a target ring, hazards are red, the runway is a
// green strip. Range is about 1,600 world units ahead, compressed with a
// square-root scale so near objects stay readable.
function drawMinimap() {
  if (S.screen !== 'play' && S.screen !== 'pause') return;
  const mw = 148, mh = 196;
  const mx = W - 18 - mw, my = 118;
  rr(mx, my, mw, mh, 14, 'rgba(16,20,44,0.66)');
  ctx.strokeStyle = 'rgba(255,214,150,0.4)';
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.roundRect(mx, my, mw, mh, 14); ctx.stroke();
  text('COAST RADAR', mx + mw / 2, my + 15, 10.5, '#ffb340', 'center', 800);
  const px = mx + mw / 2, py = my + mh - 26;
  const scaleX = (mw / 2 - 12) / 92;
  const scaleZ = (mh - 58) / Math.sqrt(1600);
  // range rings
  ctx.strokeStyle = 'rgba(160,200,230,0.22)';
  ctx.lineWidth = 1;
  for (const rz of [300, 700, 1200]) {
    const ry = Math.sqrt(rz) * scaleZ;
    ctx.beginPath();
    ctx.ellipse(px, py, mw / 2 - 12, ry, 0, Math.PI, Math.PI * 2);
    ctx.stroke();
  }
  const plot = (e) => ({
    x: px + clamp(e.x - P.x * 0.35, -92, 92) * scaleX,
    y: py - Math.sqrt(clamp(e.z, 0, 1600)) * scaleZ,
  });
  for (const e of S.entities) {
    if (e.done || e.z < 0 || e.z > 1600) continue;
    const q = plot(e);
    if (e.kind === 'ring') {
      const isNext = e === nextRing();
      ctx.beginPath();
      ctx.arc(q.x, q.y, isNext ? 6 : 4, 0, Math.PI * 2);
      ctx.strokeStyle = isNext ? '#ffb340' : 'rgba(120,215,240,0.85)';
      ctx.lineWidth = isNext ? 2.4 : 1.6;
      ctx.stroke();
    } else if (e.kind === 'beacon') {
      ctx.beginPath();
      ctx.arc(q.x, q.y, 7, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,209,102,0.75)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ellipse(q.x, q.y, 2.6, 2.6, '#ffe97a');
      if (Math.sin(S.elapsed * 4 + e.seed) > 0.4) {
        ellipse(q.x, q.y, 4.6, 4.6, 'rgba(255,233,122,0.35)');
      }
    } else if (e.kind === 'runway') {
      rr(q.x - 5, q.y - 16, 10, 26, 3, '#2effa1');
      text('RWY', q.x, q.y + 16, 8.5, '#2effa1', 'center', 800);
    } else if (e.kind === 'parcel') {
      ellipse(q.x, q.y, 3, 3, '#ff8a5c');
    } else if (e.kind === 'star' || e.kind === 'fuel') {
      ellipse(q.x, q.y, 2.2, 2.2, e.kind === 'star' ? '#ffd166' : '#2effa1');
    } else if (e.kind !== 'cloud') {
      ellipse(q.x, q.y, 3.2, 3.2, 'rgba(255,90,78,0.9)');
    }
  }
  // the plane, a little teal arrow banked with the aircraft
  ctx.save();
  ctx.translate(px + clamp(P.x * 0.35, -30, 30) * scaleX, py);
  ctx.rotate(P.bank * 0.5);
  poly([{ x: 0, y: -9 }, { x: 7, y: 7 }, { x: 0, y: 3.4 }, { x: -7, y: 7 }],
       '#14a08e');
  ctx.restore();
  text('▲ you', px, my + mh - 9, 9.5, '#9fc6d6', 'center', 700);
}

// ---------- flight logbook (L): the mail run, written down ----------
// Every notable event of the run is timestamped into a logbook the pilot
// can open mid-flight with L. It doubles as the debrief: gate splits,
// parcel outcomes, damage and landings, in the order they happened.
const logbook = [];
let logOpen = false;
function logEvent(kind, detail) {
  const t = Math.max(0, Math.floor(S.elapsed));
  const stamp = `${String(Math.floor(t / 60)).padStart(2, '0')}:` +
                `${String(t % 60).padStart(2, '0')}`;
  logbook.push({ stamp, kind, detail });
  if (logbook.length > 60) logbook.shift();
}
const LOG_ICONS = {
  gate: '◎', mail: '✉', miss: '○', damage: '⚠',
  landing: '🛬', leg: '✦', note: '·',
};
function drawLogbook() {
  if (!logOpen) return;
  ctx.save();
  ctx.fillStyle = 'rgba(10,14,34,0.55)';
  ctx.fillRect(0, 0, W, H);
  const bw = Math.min(560, W - 48);
  const rows = logbook.slice(-16);
  const bh = 108 + Math.max(rows.length, 1) * 27;
  const bx = V.cx - bw / 2, by = H / 2 - bh / 2;
  rr(bx, by, bw, bh, 18, 'rgba(34,26,58,0.94)');
  ctx.strokeStyle = 'rgba(255,214,150,0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 18); ctx.stroke();
  text('FLIGHT LOGBOOK', V.cx, by + 34, 19, '#ffd166', 'center', 800);
  text(`Leg ${S.leg} · score ${S.score} · gates ${S.ringsHit}/${S.ringsTotal}` +
       ` · mail ${S.parcelsDelivered}/${S.parcelsDropped}`,
       V.cx, by + 60, 13, '#bfe0ec', 'center', 700);
  if (!rows.length) {
    text('Nothing logged yet — thread a gate or drop a parcel.',
         V.cx, by + 96, 14, '#fff6e3', 'center', 600);
  }
  rows.forEach((row, i) => {
    const y = by + 94 + i * 27;
    text(row.stamp, bx + 74, y, 13, '#9fc6d6', 'right', 700);
    text(LOG_ICONS[row.kind] || '·', bx + 96, y, 14, '#ffb340', 'center', 800);
    text(row.detail, bx + 116, y, 14, '#fff6e3', 'left', 600);
  });
  text('L closes the logbook', V.cx, by + bh - 18, 11.5, '#9fc6d6',
       'center', 700);
  ctx.restore();
}

// ---------- score breakdown: where the points came from ----------
// Tracked separately from the headline score so the debrief can show the
// shape of a run: gates reward precision, mail rewards aim, landings
// reward bringing the old girl home in one piece.
const scoreParts = { gates: 0, mail: 0, pickups: 0, landings: 0 };
function addScore(part, pts) {
  S.score += pts;
  if (part in scoreParts) scoreParts[part] += pts;
}
function scoreSummaryLines() {
  const total = Math.max(1, S.score);
  const pct = (v) => `${Math.round((v / total) * 100)}%`;
  return [
    `Gates ${scoreParts.gates} (${pct(scoreParts.gates)})`,
    `Mail ${scoreParts.mail} (${pct(scoreParts.mail)})`,
    `Pickups ${scoreParts.pickups} (${pct(scoreParts.pickups)})`,
    `Landings ${scoreParts.landings} (${pct(scoreParts.landings)})`,
  ];
}

// ---------- route briefing: what the next minute holds ----------
// A one-line forecast under the compass, recomputed from the course
// ahead: nearest gate, nearest beacon, nearest hazard. It teaches new
// pilots to look ahead instead of chasing the pointer.
function routeBriefing() {
  let gate = null, beacon = null, hazard = null;
  for (const e of S.entities) {
    if (e.done || e.z < 0) continue;
    if (e.kind === 'ring' && (!gate || e.z < gate.z)) gate = e;
    if (e.kind === 'beacon' && (!beacon || e.z < beacon.z)) beacon = e;
    if (['storm', 'balloon', 'tower', 'birds'].includes(e.kind) &&
        (!hazard || e.z < hazard.z)) hazard = e;
  }
  const parts = [];
  if (S.phase === 'landing') parts.push('runway ahead — slow and sink');
  else if (gate) parts.push(`gate ${Math.round(gate.z * 3.2)} m`);
  if (beacon && S.parcels > 0) {
    parts.push(`beacon ${Math.round(beacon.z * 3.2)} m — F to drop`);
  }
  if (hazard && hazard.z < 700) {
    const names = { storm: 'ash storm', balloon: 'balloon',
                    tower: 'tower', birds: 'bird flock' };
    parts.push(`${names[hazard.kind]} ${Math.round(hazard.z * 3.2)} m`);
  }
  return parts.join('  ·  ');
}
function drawBriefing() {
  if (S.screen !== 'play') return;
  const line = routeBriefing();
  if (!line) return;
  ctx.save();
  ctx.font = '700 13px "Avenir Next","Segoe UI",system-ui,sans-serif';
  const wdt = ctx.measureText(line).width + 36;
  rr(V.cx - wdt / 2, H - 44, wdt, 30, 15, 'rgba(16,20,44,0.6)');
  text(line, V.cx, H - 28, 13, '#ffe9c4', 'center', 700);
  ctx.restore();
}

// ---------- dusk forecast: a flavour line that tracks the light ----------
// The clock is the real pressure of the run, so the forecast names the
// stage of dusk the pilot is in and what it means for the mail. It sits
// under the briefing line and changes colour as the light fails.
function duskStage() {
  const total = DIFFS[S.difficulty].time;
  const frac = clamp(S.timeLeft / total, 0, 1);
  if (frac > 0.66) return { label: 'Golden hour — plenty of light',
                            color: '#ffd166' };
  if (frac > 0.4) return { label: 'Sun on the volcano — keep moving',
                           color: '#ffb340' };
  if (frac > 0.18) return { label: 'Beacons lit — dusk is coming',
                            color: '#ff8a5c' };
  return { label: 'Last light — land the mail now', color: '#ff5a4e' };
}
function drawDuskForecast() {
  if (S.screen !== 'play') return;
  const stage = duskStage();
  const wind = Math.abs(S.wind) < 1
    ? 'wind calm'
    : `wind ${S.wind > 0 ? '→' : '←'} ${Math.abs(Math.round(S.wind * 2))} kt`;
  const line = `${stage.label}  ·  ${wind}  ·  parcels ${S.parcels}`;
  ctx.save();
  ctx.font = '700 12px "Avenir Next","Segoe UI",system-ui,sans-serif';
  const wdt = ctx.measureText(line).width + 32;
  rr(V.cx - wdt / 2, H - 78, wdt, 26, 13, 'rgba(16,20,44,0.5)');
  text(line, V.cx, H - 64, 12, stage.color, 'center', 700);
  ctx.restore();
}

// ---------- help overlay (H): controls without leaving the flight ----------
let helpOpen = false;
const HELP_ROWS = [
  ['← → ↑ ↓ / WASD', 'steer, climb and sink'],
  ['F', 'drop a parcel onto a lighthouse beacon'],
  ['Shift / Ctrl', 'throttle up / down'],
  ['Space', 'boost while the meter lasts'],
  ['Mouse / drag', 'steer toward the pointer'],
  ['C', 'chase / cockpit view'],
  ['P', 'pause'],
  ['M', 'sound on / off'],
  ['H', 'this help'],
  ['L', 'flight logbook'],
  ['Enter', 'start / restart'],
];
function drawHelp() {
  if (!helpOpen) return;
  ctx.save();
  ctx.fillStyle = 'rgba(10,14,34,0.55)';
  ctx.fillRect(0, 0, W, H);
  const bw = Math.min(520, W - 48), bh = 92 + HELP_ROWS.length * 30;
  const bx = V.cx - bw / 2, by = H / 2 - bh / 2;
  rr(bx, by, bw, bh, 18, 'rgba(34,26,58,0.94)');
  ctx.strokeStyle = 'rgba(255,214,150,0.55)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(bx, by, bw, bh, 18); ctx.stroke();
  text('EMBER COAST MAIL RUN', V.cx, by + 34, 19, '#ffd166', 'center', 800);
  text('Thread the gates · drop the mail · land before dark',
       V.cx, by + 60, 13, '#bfe0ec', 'center', 700);
  HELP_ROWS.forEach(([key, what], i) => {
    const y = by + 94 + i * 30;
    text(key, bx + 196, y, 14, '#ffb340', 'right', 800);
    text(what, bx + 212, y, 14, '#fff6e3', 'left', 600);
  });
  ctx.restore();
}

function drawHUD() {
  if (S.screen === 'title') return;
  const pad = 18;
  // score block
  rr(pad, pad, 196, 74, 14, 'rgba(10,30,44,0.66)');
  text(`LEG ${S.leg} · ${DIFFS[S.difficulty].name.toUpperCase()}`, pad + 14, pad + 17, 11.5, '#ffb340');
  text(String(S.score).padStart(6, '0'), pad + 14, pad + 44, 30, '#fff6e3', 'left', 800);
  text(S.phase === 'rings' ? `Gates ${S.legRings}/${RINGS_PER_LEG} · Parcels ${S.parcels}` : 'LANDING — line up & sink',
       pad + 14, pad + 66, 12.5, '#bfe0ec');
  if (S.combo >= 2) { rr(pad + 206, pad + 28, 118, 32, 16, 'rgba(10,30,44,0.66)'); text(`COMBO ×${S.combo}`, pad + 265, pad + 45, 16, '#ffd166', 'center', 800); }
  // timer + hull + boost
  const tw = 210, tx = W - pad - tw - 86;
  rr(tx - 12, pad, tw + 104, 74, 14, 'rgba(10,30,44,0.66)');
  const urgent = S.timeLeft < 11;
  text(`${Math.floor(S.timeLeft / 60)}:${String(Math.floor(S.timeLeft % 60)).padStart(2, '0')}`,
       tx, pad + 24, 30, urgent && Math.floor(S.elapsed * 2) % 2 ? '#ff5a4e' : '#fff6e3', 'left', 800);
  text('DUSK', tx + 86, pad + 24, 11, '#9fc6d6');
  bar(tx, pad + 42, tw, S.hull / 100, S.hull > 45 ? '#2effa1' : S.hull > 22 ? '#ffb340' : '#ff5a4e',
      `HULL ${Math.max(0, Math.round(S.hull))}%`);
  bar(tx, pad + 60, tw, S.boost / 100, '#ffb340', 'BOOST');
  // compass tape
  const cw = Math.min(430, W * 0.42), cx0 = V.cx - cw / 2;
  rr(cx0, pad, cw, 40, 12, 'rgba(10,30,44,0.66)');
  ctx.save(); ctx.beginPath(); ctx.roundRect(cx0 + 4, pad + 3, cw - 8, 34, 9); ctx.clip();
  const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let d = -70; d <= 70; d += 5) {
    const heading = ((Math.round((P.heading + d) / 5) * 5) % 360 + 360) % 360;
    const x = V.cx + (heading - P.heading + (heading - P.heading > 180 ? -360 : heading - P.heading < -180 ? 360 : 0)) * (cw / 130);
    if (x < cx0 + 8 || x > cx0 + cw - 8) continue;
    ctx.strokeStyle = '#cfe6ef'; ctx.lineWidth = heading % 45 === 0 ? 2.2 : 1.1;
    ctx.beginPath(); ctx.moveTo(x, pad + 26); ctx.lineTo(x, pad + (heading % 45 === 0 ? 15 : 20)); ctx.stroke();
    if (names[heading]) text(names[heading], x, pad + 10, 12, heading === 0 ? '#ffb340' : '#eaf6fb', 'center', 800);
  }
  ctx.restore();
  poly([{ x: V.cx - 7, y: pad + 40 }, { x: V.cx + 7, y: pad + 40 }, { x: V.cx, y: pad + 49 }], '#ffb340');
  text(`${String(Math.round(P.heading) % 360).padStart(3, '0')}°`, V.cx, pad + 61, 14, '#fff6e3', 'center', 800);
  // instruments bottom corners
  const r = clamp(Math.min(W, H) * 0.085, 46, 74);
  gauge(pad + r, H - pad - r, r, P.y * 24, 0, 3600, 'ALT', 'FT');
  horizonBall(pad + r * 3.25, H - pad - r, r * 0.92);
  gauge(W - pad - r, H - pad - r, r, P.speed, 40, 240, 'SPEED', 'KT', true);
  // throttle lever beside the speed gauge
  const thX = W - pad - r * 2.45, thY = H - pad - r * 2;
  rr(thX, thY, 15, r * 2, 7, 'rgba(10,30,44,0.72)');
  rr(thX + 2.5, thY + (1 - P.throttle) * (r * 2 - 22) + 2, 10, 18, 5, '#ffb340');
  text('THR', thX + 7, thY - 12, 11, '#9fc6d6', 'center', 700);
  // wind readout
  if (Math.abs(S.wind) > 2.2) {
    text(`WIND ${S.wind > 0 ? '→' : '←'} ${Math.abs(Math.round(S.wind * 2))} kt`,
         V.cx, pad + 86, 13, '#bfe0ec', 'center', 700);
  }
  // next objective pointer
  const target = S.phase === 'rings' ? nextRing() : runway();
  if (target && S.screen === 'play') {
    const ty = target.kind === 'runway' ? 26 : target.y;
    const p = project(target.x, ty, Math.max(target.z, 30));
    const dx = p.x - V.cx, dy = p.y - H * 0.46;
    const dist = Math.hypot(dx, dy), maxD = Math.min(W, H) * 0.31;
    const px = V.cx + dx * Math.min(1, maxD / Math.max(dist, 1));
    const py = H * 0.46 + dy * Math.min(1, maxD / Math.max(dist, 1));
    if (dist > 70) {
      ctx.save(); ctx.translate(px, py); ctx.rotate(Math.atan2(dy, dx));
      poly([{ x: 15, y: 0 }, { x: -8, y: -8.5 }, { x: -3.5, y: 0 }, { x: -8, y: 8.5 }],
           target.kind === 'runway' ? '#2effa1' : '#ffb340');
      ctx.restore();
    }
    text(`${target.kind === 'runway' ? 'RUNWAY' : 'NEXT GATE'} ${Math.max(0, Math.round(target.z * 3.2))} m`,
         px, py + 26, 12, 'rgba(255,246,227,0.92)', 'center', 700);
  }
  // landing checklist
  if (S.phase === 'landing' && S.screen === 'play') {
    const checks = [
      ['Centreline', Math.abs(P.x) <= 15], ['Low enough', P.y <= 34], ['Slow enough', P.speed <= 156],
    ];
    const bx = W - pad - 196, by = 118;
    rr(bx, by, 196, 86, 14, 'rgba(10,30,44,0.7)');
    text('LANDING CHECK', bx + 14, by + 16, 11.5, '#2effa1');
    checks.forEach(([label, ok], i) => {
      text(ok ? '✓' : '○', bx + 16, by + 38 + i * 19, 14, ok ? '#2effa1' : '#ffb340', 'center', 800);
      text(label, bx + 32, by + 38 + i * 19, 13.5, '#eaf6fb');
    });
  }
  // centre message + warnings
  if (S.messageT > 0 && S.message) {
    ctx.save(); ctx.globalAlpha = clamp(S.messageT, 0, 1);
    const mSize = clamp(W * 0.021, 17, 27);
    ctx.font = `800 ${mSize}px "Avenir Next","Segoe UI",system-ui,sans-serif`;
    const mW = ctx.measureText(S.message).width + 44;
    rr(V.cx - mW / 2, H * 0.185 - mSize * 0.95, mW, mSize * 1.9, mSize * 0.95, 'rgba(10,30,44,0.62)');
    text(S.message, V.cx, H * 0.185, mSize, '#fff6e3', 'center', 800);
    ctx.restore();
  }
  if (P.speed < 96 && S.screen === 'play' && Math.floor(S.elapsed * 3) % 2) {
    text('⚠ STALL — nose down or add power', V.cx, H * 0.24, 19, '#ff5a4e', 'center', 800);
  } else if (P.y < 24 && S.phase !== 'landing' && S.screen === 'play') {
    text('⚠ LOW — climb!', V.cx, H * 0.24, 19, '#ffb340', 'center', 800);
  }
  if (S.legClearT > 0) {
    ctx.save(); ctx.globalAlpha = clamp(S.legClearT, 0, 1);
    text(`✦ LEG ${S.leg - 1} CLEAR ✦`, V.cx, H * 0.3, 40, '#ffd166', 'center', 800);
    ctx.restore();
  }
}
function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  V.cx = W / 2; V.camY = P.y * 0.7 + 20;
  V.horizon = H * 0.44 + P.pitch * H * 0.055 + clamp((P.y - 70) * 0.55, -26, 30);
  if (S.shake > 0) {
    ctx.translate((Math.random() - 0.5) * 13 * S.shake, (Math.random() - 0.5) * 11 * S.shake);
  }
  drawSky(); drawTerrain(); drawEntities(); drawEmbers();
  if (S.cockpit) drawCockpit(); else drawPlane();
  // vignette + damage flash
  const vg = ctx.createRadialGradient(V.cx, H / 2, Math.min(W, H) * 0.42, V.cx, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(4,20,32,0.34)');
  ctx.fillStyle = vg; ctx.fillRect(-20, -20, W + 40, H + 40);
  if (S.flash > 0) { ctx.fillStyle = `rgba(255,60,40,${S.flash * 0.22})`; ctx.fillRect(-20, -20, W + 40, H + 40); }
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  drawHUD();
  drawMinimap();
  drawBriefing();
  drawDuskForecast();
  drawToasts();
  drawHelp();
  drawLogbook();
}

// ---------- input ----------
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ShiftLeft: 'thrUp', ShiftRight: 'thrUp', ControlLeft: 'thrDown', ControlRight: 'thrDown',
  Space: 'boost',
};
function startGame() {
  AudioFX.ensure();
  resetRun(Number(document.getElementById('difficulty').value));
  S.screen = 'play';
  panel.classList.add('hidden'); endPanel.classList.add('hidden');
  statusEl.textContent = 'Takeoff. Thread the gates, drop the mail.';
}
document.getElementById('startBtn').addEventListener('click', startGame);
document.getElementById('againBtn').addEventListener('click', startGame);
document.getElementById('menuBtn').addEventListener('click', () => {
  S.screen = 'title'; endPanel.classList.add('hidden'); panel.classList.remove('hidden');
  resetRun(S.difficulty); refreshBest();
});
function refreshBest() {
  document.getElementById('bestLine').textContent = S.best
    ? `Best score on this machine: ${S.best}` : 'First flight on this machine — make it count.';
}
window.addEventListener('keydown', (ev) => {
  if (KEYMAP[ev.code]) { input[KEYMAP[ev.code]] = 1; input.pointer = null; ev.preventDefault(); }
  if (ev.code === 'Enter' && S.screen !== 'play') startGame();
  if (ev.code === 'KeyP' && (S.screen === 'play' || S.screen === 'pause')) {
    S.screen = S.screen === 'play' ? 'pause' : 'play';
    pauseTag.classList.toggle('hidden', S.screen !== 'pause');
  }
  if (ev.code === 'KeyM') { S.muted = !S.muted; say(S.muted ? 'Sound off' : 'Sound on', 1.2); }
  if (ev.code === 'KeyC') { S.cockpit = !S.cockpit; say(S.cockpit ? 'Cockpit view' : 'Chase view', 1.2); }
  if (ev.code === 'KeyF') dropParcel();
  if (ev.code === 'KeyH') helpOpen = !helpOpen;
  if (ev.code === 'KeyL') logOpen = !logOpen;
});
window.addEventListener('keyup', (ev) => { if (KEYMAP[ev.code]) input[KEYMAP[ev.code]] = 0; });
function pointerSteer(ev) {
  input.pointer = { x: (ev.clientX / W) * 2 - 1, y: (ev.clientY / H) * 2 - 1 };
}
canvas.addEventListener('pointerdown', (ev) => { AudioFX.ensure(); pointerSteer(ev); });
canvas.addEventListener('pointermove', (ev) => { if (ev.buttons || ev.pointerType === 'mouse') pointerSteer(ev); });
canvas.addEventListener('pointerup', () => { input.pointer = null; });
canvas.addEventListener('pointerleave', () => { input.pointer = null; });

// ---------- screenshot scenes: real gameplay, flown by a simple autopilot ----------
function autopilotStep(dt) {
  const target = S.phase === 'rings' ? nextRing() : runway();
  const tx = target ? target.x : 0;
  const ty = !target ? 64 : target.kind === 'runway' ? clamp(16 + target.z * 0.03, 18, 52) : target.y;
  input.left = P.x > tx + 3 ? 1 : 0; input.right = P.x < tx - 3 ? 1 : 0;
  input.up = P.y < ty - 3 ? 1 : 0; input.down = P.y > ty + 3 ? 1 : 0;
  input.thrUp = S.phase === 'landing' ? 0 : P.throttle < 0.62 ? 1 : 0;
  input.thrDown = S.phase === 'landing' && P.throttle > 0.3 ? 1 : 0;
  input.boost = 0;
  update(dt);
}
function stageShot(name) {
  resetRun(1);
  const step = 1 / 30;
  if (name === 'title') {
    S.screen = 'title';
    for (let i = 0; i < 90; i++) { S.distance += 128 * step * 1.55; S.elapsed += step; }
    let ringCount = 0;
    S.entities = S.entities.filter(e => (e.kind === 'ring' && ++ringCount <= 2) || e.z > 900);
    const ring = nextRing(); if (ring) { ring.z = 300; ring.x = 42; ring.y = 88; }
    const ring2 = S.entities.filter(e => e.kind === 'ring')[1];
    if (ring2) { ring2.z = 760; ring2.x = -18; ring2.y = 70; }
    P.x = -6; P.y = 64; P.bank = 0.34; P.heading = 48; P.speed = 142;
    return;
  }
  S.screen = 'play'; panel.classList.add('hidden');
  if (name === 'gates' || name === 'rings') {
    for (let i = 0; i < 30 * 30 && S.screen === 'play'; i++) {
      autopilotStep(step);
      const r = nextRing();
      if (S.legRings >= 3 && r && r.z > 150 && r.z < 265) break;
    }
    // stage the mail run in frame: beacon ahead-left, parcel under canopy
    S.entities.push({ kind: 'beacon', x: P.x - 30, y: 0, z: 430,
                      done: false, seed: 2 });
    S.entities.push({ kind: 'parcel', x: P.x - 14, y: P.y - 22, z: 120,
                      done: false, vx: 0, vy: -16, seed: 4 });
    S.parcels = 2; S.parcelsDropped = 1;
    say('Parcel away — beacon ahead!', 2.4);
  } else if (name === 'storm') {
    startLeg(3); S.score = 2450; S.hull = 74; S.combo = 4;
    for (let i = 0; i < 30 * 30 && S.screen === 'play'; i++) {
      autopilotStep(step);
      const r = nextRing();
      if (S.legRings >= 2 && r && r.z > 190 && r.z < 300) break;
    }
    // bring a storm cell and a balloon into frame beside the course
    S.entities.push({ kind: 'storm', x: P.x - 44, y: P.y + 14, z: 330, done: false, seed: 3 });
    S.entities.push({ kind: 'balloon', x: P.x + 52, y: P.y + 20, z: 520, done: false, seed: 5 });
    S.wind = 6.5; say('Leg 3 — ash storm on the course. Hold her steady!', 2.6);
  } else if (name === 'landing') {
    S.legRings = RINGS_PER_LEG; S.phase = 'landing'; S.score = 3900; S.combo = 6; S.hull = 88;
    S.entities = S.entities.filter(e => e.kind !== 'ring');
    S.entities.push({ kind: 'runway', x: 0, y: 0, z: 560, done: false });
    P.x = 7; P.y = 37; P.speed = 138; P.throttle = 0.36; P.bank = -0.16; P.pitch = -0.14;
    S.timeLeft = 38;
    for (let i = 0; i < 30 * 1.4 && S.screen === 'play'; i++) autopilotStep(step);
    say('Final approach — centreline, sink, flare.', 2.6);
  } else { // 'over' and anything else: fly until the daylight runs out, then show the card
    S.timeLeft = 0.05; update(step);
  }
  input.left = input.right = input.up = input.down = input.thrUp = input.thrDown = 0;
}

// ---------- boot + main loop ----------
resetRun(1);
refreshBest();
if (SHOT) stageShot(SHOT);
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!SHOT) {
    if (S.screen === 'play') update(dt);
    else { // title / over: the world drifts past behind the card
      S.elapsed += dt; S.distance += dt * 62; P.prop += dt * 26;
      for (const c of S.clouds) { c.z -= dt * 58; if (c.z < -160) c.z += 2760; }
      for (const e of S.entities) e.z -= dt * 62;
      S.genZ -= dt * 62; generateAhead(2600);
      S.entities = S.entities.filter(e => e.z > -200);
    }
  }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__emberMail = { S, P, update, startGame, stageShot, autopilotStep, nextRing, dropParcel }; // handy for automated play-tests
