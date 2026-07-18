/* ============================================================
   PLUMO — prototipo 2D tipo Kirby (personaje original)
   Canvas + WebAudio, sin dependencias.
   Controles: ←→/AD mover · Z/Espacio saltar+flotar · X/K aspirar,
   escupir o habilidad · ↓/S tragar · M música · R reiniciar
   ============================================================ */
'use strict';

const cv = document.getElementById('cv');
const ctx = cv.getContext('2d');
const W = 960, H = 540;
ctx.setTransform(2, 0, 0, 2, 0, 0); // canvas interno 1920x1080, dibujamos a 960x540

const WORLD_W = 6600;
const WATER_Y = 520;

// ---------- utilidades ----------
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
function srand(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
function rnd(a, b) { return a + Math.random() * (b - a); }
function dist2(ax, ay, bx, by) { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }
function rr(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- audio ----------
let AC = null, master = null, musicGain = null, noiseBuf = null;
let musicOn = true, musStep = 0, musNext = 0;
function initAudio() {
  if (AC) return;
  AC = new (window.AudioContext || window.webkitAudioContext)();
  master = AC.createGain(); master.gain.value = 0.5; master.connect(AC.destination);
  musicGain = AC.createGain(); musicGain.gain.value = 0.16; musicGain.connect(master);
  noiseBuf = AC.createBuffer(1, AC.sampleRate * 0.5, AC.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  musNext = AC.currentTime + 0.1;
}
const nf = n => 440 * Math.pow(2, (n - 69) / 12);
function tone(freq, dur, type, vol, slide, dest) {
  if (!AC) return;
  const o = AC.createOscillator(), g = AC.createGain();
  o.type = type; o.frequency.value = freq;
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), AC.currentTime + dur);
  g.gain.value = vol;
  g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
  o.connect(g); g.connect(dest || master);
  o.start(); o.stop(AC.currentTime + dur + 0.02);
}
function noise(dur, vol, freq) {
  if (!AC) return;
  const s = AC.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
  const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 2000; f.Q.value = 0.8;
  const g = AC.createGain(); g.gain.value = vol;
  g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + dur);
  s.connect(f); f.connect(g); g.connect(master);
  s.start(); s.stop(AC.currentTime + dur + 0.02);
}
const sfx = {
  jump()    { tone(300, 0.18, 'square', 0.10, 620); },
  flutter() { tone(220, 0.12, 'triangle', 0.10, 380); noise(0.08, 0.05, 1200); },
  inhale()  { noise(0.12, 0.06, 900); },
  capture() { tone(500, 0.12, 'square', 0.10, 200); tone(700, 0.08, 'sine', 0.10); },
  spit()    { tone(900, 0.15, 'square', 0.10, 200); noise(0.1, 0.08, 3000); },
  swallow() { tone(400, 0.25, 'sine', 0.14, 90); },
  puffExh() { noise(0.12, 0.08, 1600); tone(500, 0.1, 'sine', 0.06, 200); },
  hurt()    { tone(300, 0.3, 'sawtooth', 0.14, 80); noise(0.15, 0.08, 500); },
  pickup()  { tone(nf(88), 0.09, 'square', 0.08); setTimeout(() => tone(nf(93), 0.14, 'square', 0.08), 70); },
  heart()   { tone(nf(84), 0.1, 'sine', 0.12); setTimeout(() => tone(nf(91), 0.2, 'sine', 0.12), 90); },
  die()     { tone(600, 0.2, 'square', 0.1, 100); noise(0.2, 0.1, 800); },
  fire()    { noise(0.25, 0.12, 1000); tone(180, 0.25, 'sawtooth', 0.07, 60); },
  spark()   { for (let i = 0; i < 4; i++) setTimeout(() => tone(rnd(1500, 3500), 0.05, 'square', 0.06), i * 40); },
  bossHit() { tone(150, 0.25, 'square', 0.16, 60); noise(0.15, 0.1, 400); },
  slam()    { tone(80, 0.4, 'sine', 0.25, 40); noise(0.3, 0.15, 300); },
  fanfare() { [79, 79, 79, 84].forEach((n, i) => setTimeout(() => tone(nf(n), i === 3 ? 0.5 : 0.14, 'square', 0.1), i * 130)); },
  checkpoint(){ [76, 81].forEach((n, i) => setTimeout(() => tone(nf(n), 0.15, 'triangle', 0.12), i * 90)); },
};
const MEL = [72,76,79,76, 81,79,76,74, 72,76,79,81, 84,81,79,76,
             74,77,81,77, 83,81,77,74, 72,76,79,83, 84,79,76,72];
const BASS = [48, 55, 45, 52, 41, 48, 43, 55];
function updateMusic() {
  if (!AC || !musicOn) return;
  while (musNext < AC.currentTime + 0.12) {
    const s = musStep % 32;
    tone(nf(MEL[s]), 0.16, 'triangle', 0.5, 0, musicGain);
    if (s % 2 === 0) tone(nf(MEL[s]) * 2, 0.08, 'square', 0.06, 0, musicGain);
    if (s % 4 === 0) tone(nf(BASS[(musStep >> 2) % 8]), 0.3, 'sine', 0.7, 0, musicGain);
    musStep++;
    musNext += 0.135;
  }
}

// ---------- entrada ----------
const keys = {}, pressed = {};
addEventListener('keydown', e => {
  if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
  if (!e.repeat) { keys[e.code] = true; pressed[e.code] = true; }
  initAudio();
  if (AC && AC.state === 'suspended') AC.resume();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('pointerdown', () => { initAudio(); if (AC && AC.state === 'suspended') AC.resume(); });
const kLeft  = () => keys.ArrowLeft || keys.KeyA;
const kRight = () => keys.ArrowRight || keys.KeyD;
const kDownP = () => pressed.ArrowDown || pressed.KeyS;
const kJumpP = () => pressed.KeyZ || pressed.Space;
const kActP  = () => pressed.KeyX || pressed.KeyK;
const kAct   = () => keys.KeyX || keys.KeyK;

// ---------- nivel ----------
const segs = [
  { x0: -300, x1: 900,  y: 460 },
  { x0: 980,  x1: 1560, y: 430 },
  { x0: 1640, x1: 2200, y: 460 },
  { x0: 2200, x1: 2520, y: 400 },
  { x0: 2520, x1: 3200, y: 440 },
  { x0: 3320, x1: 4000, y: 460 },
  { x0: 4000, x1: 4620, y: 410 },
  { x0: 4740, x1: 6900, y: 460 },
];
const plats = [
  { x: 520,  y: 340, w: 130 }, { x: 1080, y: 310, w: 120 }, { x: 1260, y: 245, w: 120 },
  { x: 1900, y: 350, w: 140 }, { x: 2700, y: 330, w: 130 }, { x: 2905, y: 258, w: 120 },
  { x: 3500, y: 350, w: 130 }, { x: 3660, y: 268, w: 120 }, { x: 4200, y: 300, w: 140 },
  { x: 4900, y: 350, w: 130 }, { x: 5060, y: 278, w: 120 },
];
const cps = [120, 1700, 3400, 5000];
const ENEMY_DEFS = [
  { t: 'rolo',   x: 620  }, { t: 'rolo',   x: 1250 }, { t: 'zumbi',  x: 1380, y: 300 },
  { t: 'brasa',  x: 1800 }, { t: 'rolo',   x: 2060 }, { t: 'zumbi',  x: 2360, y: 270 },
  { t: 'rolo',   x: 2820 }, { t: 'chispa', x: 3010, y: 300 }, { t: 'rolo',   x: 3620 },
  { t: 'brasa',  x: 3920 }, { t: 'zumbi',  x: 4310, y: 280 }, { t: 'rolo',   x: 4450 },
  { t: 'chispa', x: 4860, y: 310 }, { t: 'rolo',   x: 5150 },
];
function fruitArc(list, cx, cy, n, rad) {
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (0.15 + 0.7 * i / (n - 1));
    list.push({ x: cx - Math.cos(a) * rad, y: cy - Math.sin(a) * rad * 0.8, got: false, ph: Math.random() * 6 });
  }
}
function buildFruits() {
  const f = [];
  fruitArc(f, 400, 440, 5, 120);
  [560, 585, 610].forEach(x => f.push({ x, y: 305, got: false, ph: Math.random() * 6 }));
  fruitArc(f, 1310, 230, 5, 100);
  fruitArc(f, 1950, 320, 4, 90);
  fruitArc(f, 2360, 380, 5, 110);
  [2955, 2985].forEach(x => f.push({ x, y: 225, got: false, ph: Math.random() * 6 }));
  fruitArc(f, 3700, 240, 5, 100);
  fruitArc(f, 4260, 270, 4, 90);
  fruitArc(f, 5110, 245, 5, 100);
  fruitArc(f, 5350, 430, 5, 120);
  return f;
}
const HEART_DEFS = [ { x: 3400, y: 400 }, { x: 5300, y: 400 } ];

// ---------- estado del juego ----------
let state = 'title'; // title | play | win | over
let t = 0, score = 0, shake = 0, winT = 0, overT = 0;
let camX = 0, camY = 0;
let enemies = [], fruits = [], heartsPick = [], projs = [], parts = [], cpsDone = [];
let boss = null, doorOpen = false, bossActive = false;

const P = {
  x: 120, y: 300, vx: 0, vy: 0, r: 22, face: 1,
  onGround: false, coyote: 0, jbuf: 0,
  puffed: false, inhaling: false, mouthFull: false, storedType: null,
  ability: null, abilityT: 0, abilityCd: 0,
  hp: 3, invuln: 0, sx: 1, sy: 1, blink: 0, walkT: 0,
};

function spawnEnemy(d) {
  const e = { t: d.t, x: d.x, y: d.y || 0, vx: 0, vy: 0, hp: 1, dir: -1, r: 18,
              anchor: { x: d.x, y: d.y || 0 }, ph: Math.random() * 6, hit: 0, sucked: false, dead: false };
  if (d.t === 'rolo')  { e.y = groundTopAt(d.x) - 18; e.vx = -40; }
  if (d.t === 'brasa') { e.y = groundTopAt(d.x) - 18; e.r = 17; }
  if (d.t === 'zumbi' || d.t === 'chispa') e.y = d.y;
  return e;
}
function resetGame() {
  Object.assign(P, { x: 120, y: 300, vx: 0, vy: 0, face: 1, onGround: false, coyote: 0, jbuf: 0,
    puffed: false, inhaling: false, mouthFull: false, storedType: null, ability: null,
    abilityT: 0, abilityCd: 0, hp: 3, invuln: 0, sx: 1, sy: 1, walkT: 0 });
  enemies = ENEMY_DEFS.map(spawnEnemy);
  fruits = buildFruits();
  heartsPick = HEART_DEFS.map(h => ({ ...h, got: false, ph: Math.random() * 6 }));
  projs = []; parts = []; cpsDone = cps.map(() => false); cpsDone[0] = true;
  boss = { x: 5980, y: 405, vx: 0, vy: 0, r: 52, hp: 8, maxHp: 8, onGround: false,
           hopT: 1.2, hopN: 0, hit: 0, dead: false, deathT: 0, squash: 1 };
  doorOpen = false; bossActive = false;
  score = 0; shake = 0; camX = 0; camY = 0; winT = 0; overT = 0;
}
resetGame();

// ---------- terreno ----------
function groundTopAt(x) {
  let top = Infinity;
  for (const s of segs) if (x >= s.x0 && x <= s.x1) top = Math.min(top, s.y);
  return top === Infinity ? 9999 : top;
}
function landOn(ent, prevBottom) {
  // devuelve la Y de superficie donde aterriza, o null
  let best = null;
  const bottom = ent.y + ent.r;
  if (ent.vy < 0) return null;
  for (const s of segs) {
    if (ent.x > s.x0 - 4 && ent.x < s.x1 + 4 && prevBottom <= s.y + 0.01 && bottom >= s.y)
      if (best === null || s.y < best) best = s.y;
  }
  for (const p of plats) {
    if (ent.x > p.x - 4 && ent.x < p.x + p.w + 4 && prevBottom <= p.y + 0.01 && bottom >= p.y)
      if (best === null || p.y < best) best = p.y;
  }
  return best;
}

// ---------- partículas ----------
function puff(x, y, n, col, spd, size, life, grav) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = rnd(0.2, 1) * spd;
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.5, 1) * life,
                 max: life, size: rnd(0.6, 1.2) * size, col, grav: grav || 0, shape: 'c' });
  }
}
function stars(x, y, n, col) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = rnd(80, 260);
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: rnd(0.4, 0.8),
                 max: 0.8, size: rnd(4, 8), col, grav: 500, shape: 's', rot: rnd(0, 6) });
  }
}
function drawStarShape(x, y, r, rot) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + i * Math.PI / 5, rr2 = i % 2 ? r * 0.45 : r;
    ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rr2, y + Math.sin(a) * rr2);
  }
  ctx.closePath();
}

// ---------- daño al jugador ----------
function hurt(fromX) {
  if (P.invuln > 0 || state !== 'play') return;
  P.hp--; P.invuln = 1.6;
  P.vx = (P.x < fromX ? -1 : 1) * 260; P.vy = -300;
  P.puffed = false; P.inhaling = false;
  shake = 8; sfx.hurt();
  puff(P.x, P.y, 12, '#ff6b9d', 180, 5, 0.5);
  if (P.hp <= 0) { state = 'over'; overT = 0; sfx.die(); }
}
function respawn() {
  let cp = cps[0];
  for (let i = 0; i < cps.length; i++) if (cpsDone[i]) cp = cps[i];
  P.x = cp; P.y = 250; P.vx = 0; P.vy = 0; P.puffed = false;
  hurt(P.x + 1);
  P.invuln = 2;
}

// ---------- habilidades ----------
const ABILITY_OF = { brasa: 'fuego', chispa: 'chispa' };
function useAbility() {
  if (P.abilityCd > 0) return;
  if (P.ability === 'fuego') {
    P.abilityCd = 0.55; P.abilityT = 0.4; sfx.fire();
    for (let i = 0; i < 14; i++) {
      const a = rnd(-0.3, 0.3), s = rnd(280, 480);
      projs.push({ type: 'flame', x: P.x + P.face * 20, y: P.y - 2,
                   vx: Math.cos(a) * s * P.face, vy: Math.sin(a) * s - 20,
                   life: rnd(0.25, 0.42), r: rnd(8, 14) });
    }
  } else if (P.ability === 'chispa') {
    P.abilityCd = 0.7; P.abilityT = 0.45; sfx.spark();
    projs.push({ type: 'spark', x: P.x, y: P.y, life: 0.45, r: 85 });
  }
}

// ---------- update jugador ----------
function updatePlayer(dt) {
  const prevBottom = P.y + P.r;
  const dir = (kRight() ? 1 : 0) - (kLeft() ? 1 : 0);
  const accel = P.onGround ? 2600 : 1600;
  const maxV = P.puffed ? 200 : 265;
  if (dir !== 0 && !P.inhaling) {
    P.vx += dir * accel * dt;
    P.face = dir;
    if (P.onGround) P.walkT += dt * Math.abs(P.vx) * 0.05;
  } else {
    const fr = P.onGround ? 2200 : 400;
    if (P.vx > 0) P.vx = Math.max(0, P.vx - fr * dt);
    else P.vx = Math.min(0, P.vx + fr * dt);
  }
  P.vx = clamp(P.vx, -maxV, maxV);

  // salto / flotar
  if (kJumpP()) P.jbuf = 0.12;
  P.jbuf -= dt; P.coyote -= dt;
  if (P.jbuf > 0 && (P.onGround || P.coyote > 0)) {
    P.vy = -600; P.onGround = false; P.coyote = 0; P.jbuf = 0;
    P.sx = 0.72; P.sy = 1.3; sfx.jump();
    puff(P.x, P.y + P.r, 6, '#ffffff', 90, 4, 0.35);
  } else if (P.jbuf > 0 && !P.onGround && !P.mouthFull) {
    // hincharse y aletear
    P.jbuf = 0;
    if (!P.puffed) { P.puffed = true; P.inhaling = false; }
    P.vy = Math.min(P.vy, -230);
    P.sx = 1.2; P.sy = 0.85; sfx.flutter();
    puff(P.x, P.y + P.r * 1.1, 5, '#e8dcff', 110, 4, 0.4);
  }

  // gravedad
  const grav = P.puffed ? 420 : 1900;
  P.vy += grav * dt;
  P.vy = Math.min(P.vy, P.puffed ? 110 : 900);

  // acciones con X
  if (P.mouthFull) {
    P.inhaling = false;
    if (kActP()) {
      // escupir estrella
      P.mouthFull = false; P.storedType = null;
      projs.push({ type: 'star', x: P.x + P.face * 24, y: P.y - 2, vx: P.face * 640, vy: 0, life: 1.1, r: 14, rot: 0 });
      sfx.spit(); shake = 3;
      P.sx = 1.25; P.sy = 0.8;
    } else if (kDownP()) {
      // tragar
      P.ability = ABILITY_OF[P.storedType] || null;
      P.mouthFull = false; P.storedType = null;
      sfx.swallow();
      puff(P.x, P.y, 10, P.ability === 'fuego' ? '#ff9d4d' : P.ability === 'chispa' ? '#ffe94d' : '#cbb4ff', 140, 5, 0.5);
      P.sx = 0.8; P.sy = 1.15;
    }
  } else if (P.puffed) {
    if (kActP()) {
      // exhalar soplido
      P.puffed = false;
      projs.push({ type: 'airpuff', x: P.x + P.face * 22, y: P.y, vx: P.face * 420, vy: 0, life: 0.35, r: 12 });
      sfx.puffExh();
    }
  } else if (P.ability) {
    if (kActP()) useAbility();
    if (kDownP() && P.onGround) {
      // soltar habilidad
      puff(P.x, P.y - 20, 12, '#ffffff', 150, 5, 0.5);
      P.ability = null;
    }
  } else {
    P.inhaling = kAct();
    if (P.inhaling) {
      if (Math.random() < 0.5) sfxInhaleTick();
      // partículas de succión
      for (let i = 0; i < 2; i++) {
        const a = rnd(-0.5, 0.5);
        const d = rnd(90, 160);
        parts.push({ x: P.x + P.face * Math.cos(a) * d, y: P.y + Math.sin(a) * d * 0.7,
                     vx: 0, vy: 0, life: 0.3, max: 0.3, size: rnd(2, 4), col: '#ffffff',
                     grav: 0, shape: 'c', suck: true });
      }
    }
  }
  P.abilityCd -= dt; P.abilityT -= dt;

  // integrar
  P.x += P.vx * dt;
  P.y += P.vy * dt;
  P.x = clamp(P.x, P.r, WORLD_W - P.r);

  // aterrizar
  const gy = landOn(P, prevBottom);
  const wasAir = !P.onGround;
  if (gy !== null) {
    P.y = gy - P.r; P.vy = 0;
    if (wasAir) {
      P.sx = 1.28; P.sy = 0.74;
      if (P.puffed) sfx.puffExh();
      puff(P.x, P.y + P.r, 5, 'rgba(255,255,255,0.9)', 70, 3.5, 0.3);
    }
    P.onGround = true; P.coyote = 0.1; P.puffed = false;
  } else {
    if (P.onGround) P.coyote = 0.1;
    P.onGround = false;
  }

  // caída al agua
  if (P.y > WATER_Y + 40) { splash(P.x); respawn(); }

  // checkpoints
  for (let i = 0; i < cps.length; i++) {
    if (!cpsDone[i] && P.x > cps[i]) { cpsDone[i] = true; sfx.checkpoint(); puff(cps[i], groundTopAt(cps[i]) - 40, 14, '#7dffb0', 160, 5, 0.6); }
  }

  // animación
  P.sx = lerp(P.sx, 1, 1 - Math.pow(0.0001, dt));
  P.sy = lerp(P.sy, 1, 1 - Math.pow(0.0001, dt));
  P.invuln -= dt;
  P.blink -= dt;
  if (P.blink < -3) P.blink = 0.13;

  // activar jefe
  if (!bossActive && !boss.dead && P.x > 5560) { bossActive = true; shake = 6; sfx.bossHit(); }
}
let inhTick = 0;
function sfxInhaleTick() { if (t - inhTick > 0.18) { inhTick = t; sfx.inhale(); } }
function splash(x) {
  for (let i = 0; i < 16; i++)
    parts.push({ x: x + rnd(-15, 15), y: WATER_Y, vx: rnd(-100, 100), vy: rnd(-350, -120),
                 life: rnd(0.4, 0.8), max: 0.8, size: rnd(3, 6), col: '#8fd7ff', grav: 800, shape: 'c' });
}

// ---------- update enemigos ----------
function updateEnemies(dt) {
  for (const e of enemies) {
    if (e.dead) continue;
    e.hit -= dt; e.ph += dt;

    // succión por aspirado
    if (P.inhaling && !P.mouthFull) {
      const dx = e.x - P.x, dy = e.y - P.y;
      const inCone = Math.sign(dx) === P.face && Math.abs(dx) < 185 && Math.abs(dy) < 95;
      if (inCone) {
        e.sucked = true;
        e.x -= dx * 6 * dt + P.face * 120 * dt;
        e.y -= dy * 6 * dt;
        if (dist2(e.x, e.y, P.x + P.face * 14, P.y) < 30 * 30) {
          e.dead = true; P.mouthFull = true; P.storedType = e.t; P.inhaling = false;
          sfx.capture(); P.sx = 1.3; P.sy = 0.8;
          continue;
        }
      } else e.sucked = false;
    } else e.sucked = false;
    if (e.sucked) continue;

    if (e.t === 'rolo') {
      const prevBottom = e.y + e.r;
      e.vy = (e.vy || 0) + 1900 * dt;
      e.y += e.vy * dt;
      const gy = landOn(e, prevBottom);
      if (gy !== null) { e.y = gy - e.r; e.vy = 0; }
      e.x += e.vx * dt;
      const ahead = e.x + Math.sign(e.vx) * 22;
      if (groundTopAt(ahead) > 900 || Math.abs(e.x - e.anchor.x) > 130) e.vx = -e.vx;
      e.dir = Math.sign(e.vx) || -1;
    } else if (e.t === 'zumbi') {
      e.x = e.anchor.x + Math.sin(e.ph * 1.2) * 90;
      e.y = e.anchor.y + Math.sin(e.ph * 2.6) * 26;
      e.dir = Math.cos(e.ph * 1.2) > 0 ? 1 : -1;
    } else if (e.t === 'brasa') {
      if (Math.random() < dt * 0.7 && e.vy === 0) e.vy = -260;
      const prevBottom = e.y + e.r;
      e.vy += 1500 * dt;
      e.y += e.vy * dt;
      const gy = landOn(e, prevBottom);
      if (gy !== null) { e.y = gy - e.r; e.vy = 0; }
      if (Math.random() < dt * 12)
        parts.push({ x: e.x + rnd(-8, 8), y: e.y - e.r, vx: rnd(-15, 15), vy: rnd(-70, -30),
                     life: rnd(0.3, 0.6), max: 0.6, size: rnd(2.5, 5), col: Math.random() < 0.5 ? '#ff9d4d' : '#ffd24d', grav: -100, shape: 'c' });
    } else if (e.t === 'chispa') {
      e.x = e.anchor.x + Math.sin(e.ph * 2.1) * 60;
      e.y = e.anchor.y + Math.sin(e.ph * 3.4) * 34;
      if (Math.random() < dt * 8)
        parts.push({ x: e.x + rnd(-10, 10), y: e.y + rnd(-10, 10), vx: rnd(-40, 40), vy: rnd(-40, 40),
                     life: 0.2, max: 0.2, size: rnd(1.5, 3), col: '#ffe94d', grav: 0, shape: 'c' });
    }

    // contacto con el jugador
    if (dist2(e.x, e.y, P.x, P.y) < (e.r + P.r - 6) ** 2) hurt(e.x);
  }
  enemies = enemies.filter(e => !e.dead);
}
function killEnemy(e, big) {
  e.dead = true; score += 30; sfx.die();
  stars(e.x, e.y, big ? 10 : 6, '#ffe94d');
  puff(e.x, e.y, 8, '#ffffff', 150, 5, 0.4);
}

// ---------- proyectiles ----------
function updateProjs(dt) {
  for (const p of projs) {
    p.life -= dt;
    if (p.type === 'star') {
      p.x += p.vx * dt; p.rot += dt * 14;
      for (const e of enemies) if (!e.dead && dist2(p.x, p.y, e.x, e.y) < (p.r + e.r) ** 2) { killEnemy(e); p.life = 0; stars(p.x, p.y, 8, '#ffe94d'); break; }
      if (bossActive && !boss.dead && dist2(p.x, p.y, boss.x, boss.y) < (p.r + boss.r) ** 2) { hitBoss(2); p.life = 0; stars(p.x, p.y, 8, '#ffe94d'); }
    } else if (p.type === 'airpuff') {
      p.x += p.vx * dt;
      for (const e of enemies) if (!e.dead && dist2(p.x, p.y, e.x, e.y) < (p.r + e.r) ** 2) { killEnemy(e); p.life = 0; break; }
      if (bossActive && !boss.dead && dist2(p.x, p.y, boss.x, boss.y) < (p.r + boss.r) ** 2) { hitBoss(1); p.life = 0; }
    } else if (p.type === 'flame') {
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= Math.pow(0.05, dt); p.r *= Math.pow(0.3, dt);
      for (const e of enemies) if (!e.dead && dist2(p.x, p.y, e.x, e.y) < (p.r + e.r) ** 2) { killEnemy(e); break; }
      if (bossActive && !boss.dead && boss.hit <= 0 && dist2(p.x, p.y, boss.x, boss.y) < (p.r + boss.r) ** 2) hitBoss(1);
    } else if (p.type === 'spark') {
      p.x = P.x; p.y = P.y;
      for (const e of enemies) if (!e.dead && dist2(p.x, p.y, e.x, e.y) < (p.r + e.r) ** 2) killEnemy(e);
      if (bossActive && !boss.dead && boss.hit <= 0 && dist2(p.x, p.y, boss.x, boss.y) < (p.r + boss.r) ** 2) hitBoss(1);
    } else if (p.type === 'shockwave') {
      p.x += p.vx * dt;
      if (P.onGround && Math.abs(p.x - P.x) < 34 && Math.abs(groundTopAt(p.x) - (P.y + P.r)) < 30) hurt(p.x);
      if (Math.random() < dt * 30)
        parts.push({ x: p.x, y: groundTopAt(p.x), vx: rnd(-30, 30), vy: rnd(-160, -60),
                     life: 0.35, max: 0.35, size: rnd(3, 5), col: '#c8f57d', grav: 500, shape: 'c' });
    }
  }
  projs = projs.filter(p => p.life > 0);
}

// ---------- jefe ----------
function hitBoss(dmg) {
  if (boss.dead || boss.hit > 0) return;
  boss.hp -= dmg; boss.hit = 0.45; shake = 6; sfx.bossHit();
  puff(boss.x, boss.y, 10, '#d0ff9e', 200, 6, 0.4);
  if (boss.hp <= 0) {
    boss.dead = true; boss.deathT = 0; score += 500;
    shake = 14;
  }
}
function updateBoss(dt) {
  if (boss.dead) {
    boss.deathT += dt;
    if (boss.deathT < 1.6 && Math.random() < dt * 18)
      puff(boss.x + rnd(-40, 40), boss.y + rnd(-40, 40), 4, Math.random() < 0.5 ? '#d0ff9e' : '#ffffff', 200, 7, 0.5);
    if (boss.deathT > 1.6 && !doorOpen) {
      doorOpen = true; sfx.fanfare();
      stars(6250, 380, 24, '#ffe94d');
    }
    return;
  }
  boss.hit -= dt;
  boss.squash = lerp(boss.squash, 1, 1 - Math.pow(0.001, dt));
  if (!bossActive) return;
  const prevBottom = boss.y + boss.r;
  boss.vy += 1700 * dt;
  boss.y += boss.vy * dt;
  boss.x += boss.vx * dt;
  boss.x = clamp(boss.x, 5620, 6480);
  const gy = landOn(boss, prevBottom);
  if (gy !== null) {
    if (!boss.onGround && boss.vy > 400) {
      // aterrizaje: onda expansiva
      shake = Math.min(12, boss.vy * 0.016); sfx.slam();
      boss.squash = 0.6;
      puff(boss.x, gy, 14, '#c8f57d', 220, 6, 0.5);
      if (boss.vy > 640) {
        projs.push({ type: 'shockwave', x: boss.x - boss.r, y: gy, vx: -320, life: 1.4 });
        projs.push({ type: 'shockwave', x: boss.x + boss.r, y: gy, vx: 320, life: 1.4 });
      }
    }
    boss.y = gy - boss.r; boss.vy = 0; boss.vx *= 0.6; boss.onGround = true;
  } else boss.onGround = false;

  boss.hopT -= dt;
  if (boss.hopT <= 0 && boss.onGround) {
    boss.hopN++;
    const big = boss.hopN % 3 === 0;
    boss.vy = big ? -780 : -470;
    boss.vx = clamp((P.x - boss.x) * (big ? 1.1 : 0.8), -260, 260);
    boss.hopT = big ? 2.0 : 1.25;
    boss.squash = 1.35;
  }
  if (dist2(boss.x, boss.y, P.x, P.y) < (boss.r + P.r - 8) ** 2) hurt(boss.x);
}

// ---------- coleccionables ----------
function updatePickups(dt) {
  for (const f of fruits) {
    if (f.got) continue;
    f.ph += dt;
    if (dist2(f.x, f.y, P.x, P.y) < (P.r + 12) ** 2) {
      f.got = true; score += 10; sfx.pickup();
      stars(f.x, f.y, 4, '#ff8fb5');
    }
  }
  for (const h of heartsPick) {
    if (h.got) continue;
    h.ph += dt;
    if (dist2(h.x, h.y, P.x, P.y) < (P.r + 14) ** 2) {
      h.got = true; sfx.heart();
      P.hp = Math.min(3, P.hp + 1);
      puff(h.x, h.y, 12, '#ff6b9d', 160, 5, 0.6);
    }
  }
  // puerta
  if (doorOpen && dist2(6250, 400, P.x, P.y) < 55 * 55 && state === 'play') {
    state = 'win'; winT = 0; sfx.fanfare();
  }
}

// ---------- partículas update ----------
function updateParts(dt) {
  for (const p of parts) {
    if (p.suck) {
      const tx = P.x + P.face * 16, ty = P.y;
      p.x = lerp(p.x, tx, 1 - Math.pow(0.00001, dt));
      p.y = lerp(p.y, ty, 1 - Math.pow(0.00001, dt));
    } else {
      p.vy += (p.grav || 0) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }
    p.life -= dt;
    if (p.rot !== undefined) p.rot += dt * 6;
  }
  parts = parts.filter(p => p.life > 0);
  if (parts.length > 500) parts.splice(0, parts.length - 500);
}

// ============================================================
//  DIBUJO
// ============================================================
function drawBackground() {
  // cielo
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#7ec8ff');
  sky.addColorStop(0.55, '#b8e6ff');
  sky.addColorStop(0.78, '#ffeed6');
  sky.addColorStop(1, '#ffd9a8');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // sol
  const sx = 780, sy = 95;
  const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, 130);
  sg.addColorStop(0, 'rgba(255,250,220,0.95)');
  sg.addColorStop(0.25, 'rgba(255,240,180,0.55)');
  sg.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(sx - 130, sy - 130, 260, 260);
  ctx.fillStyle = '#fff8dc';
  ctx.beginPath(); ctx.arc(sx, sy, 38, 0, 7); ctx.fill();

  // nubes lejanas
  for (let i = 0; i < 14; i++) {
    const wx = (srand(i) * 7500 + t * (6 + srand(i + 7) * 8)) % 7500 - 200;
    const x = wx - camX * 0.18;
    if (x < -200 || x > W + 200) continue;
    const y = 40 + srand(i + 50) * 150, s = 0.7 + srand(i + 99) * 0.9;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(x, y, 26 * s, 0, 7);
    ctx.arc(x + 24 * s, y - 10 * s, 20 * s, 0, 7);
    ctx.arc(x + 46 * s, y + 2 * s, 22 * s, 0, 7);
    ctx.fill();
    ctx.fillStyle = 'rgba(190,215,255,0.35)';
    ctx.beginPath(); ctx.ellipse(x + 22 * s, y + 12 * s, 42 * s, 8 * s, 0, 0, 7); ctx.fill();
  }

  ridge(0.3, 330, 70, '#a8b8e8', 1);
  ridge(0.45, 375, 55, '#8fa3d9', 2.4);
  ridge(0.62, 415, 45, '#7d94c9', 4.1);

  // agua global
  const wg = ctx.createLinearGradient(0, WATER_Y, 0, H);
  wg.addColorStop(0, '#4db8e8');
  wg.addColorStop(1, '#1a5c9e');
  ctx.fillStyle = wg;
  ctx.fillRect(0, WATER_Y - camY, W, H - WATER_Y + camY + 50);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let x = 0; x < W; x += 4) {
    const wy = WATER_Y - camY + Math.sin((x + camX) * 0.03 + t * 2.2) * 2.5;
    ctx.fillRect(x, wy, 3, 2);
  }
}
function ridge(par, base, amp, color, seed) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let sx2 = 0; sx2 <= W + 40; sx2 += 40) {
    const wx = camX * par + sx2;
    const y = base - camY * par + Math.sin(wx * 0.0021 + seed) * amp + Math.sin(wx * 0.0052 + seed * 2.7) * amp * 0.45;
    ctx.lineTo(sx2, y);
  }
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();
}

function drawTerrain() {
  for (const s of segs) {
    const x0 = s.x0 - camX, x1 = s.x1 - camX;
    if (x1 < -50 || x0 > W + 50) continue;
    const y = s.y - camY;
    // tierra
    const dg = ctx.createLinearGradient(0, y, 0, y + 160);
    dg.addColorStop(0, '#b57b4e');
    dg.addColorStop(0.25, '#96603c');
    dg.addColorStop(1, '#6e4128');
    ctx.fillStyle = dg;
    rr(x0, y + 6, x1 - x0, 600, 14);
    ctx.fill();
    // motas de tierra
    for (let i = 0; i < (s.x1 - s.x0) / 60; i++) {
      const mx = s.x0 + srand(i * 3.3 + s.x0) * (s.x1 - s.x0) - camX;
      const my = y + 30 + srand(i * 7.7 + s.x0) * 90;
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.beginPath(); ctx.ellipse(mx, my, 6 + srand(i + s.x0) * 8, 4, 0, 0, 7); ctx.fill();
    }
    // hierba
    const gg = ctx.createLinearGradient(0, y - 8, 0, y + 18);
    gg.addColorStop(0, '#9ee86a');
    gg.addColorStop(1, '#4faf3e');
    ctx.fillStyle = gg;
    rr(x0 - 3, y - 6, x1 - x0 + 6, 24, 12);
    ctx.fill();
    // briznas
    ctx.strokeStyle = '#6fd14e';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    for (let gx = s.x0; gx < s.x1; gx += 26) {
      const bx = gx - camX;
      if (bx < -10 || bx > W + 10) continue;
      const sway = Math.sin(t * 2 + gx * 0.05) * 3;
      ctx.beginPath();
      ctx.moveTo(bx, y - 4);
      ctx.quadraticCurveTo(bx + sway, y - 12, bx + sway * 1.6, y - 16 - srand(gx) * 5);
      ctx.stroke();
    }
    // flores
    for (let fx = s.x0; fx < s.x1; fx += 90) {
      if (srand(fx * 1.7) > 0.5) continue;
      const bx = fx - camX;
      if (bx < -10 || bx > W + 10) continue;
      const fy = y - 10;
      const col = ['#ff8fb5', '#ffd24d', '#c9a6ff'][Math.floor(srand(fx) * 3)];
      ctx.fillStyle = col;
      for (let p2 = 0; p2 < 5; p2++) {
        const a = p2 * Math.PI * 2 / 5 + Math.sin(t + fx) * 0.1;
        ctx.beginPath(); ctx.arc(bx + Math.cos(a) * 4, fy + Math.sin(a) * 4, 3, 0, 7); ctx.fill();
      }
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(bx, fy, 2.4, 0, 7); ctx.fill();
    }
  }
  // plataformas flotantes
  for (const p of plats) {
    const x = p.x - camX, y = p.y - camY;
    if (x + p.w < -30 || x > W + 30) continue;
    ctx.fillStyle = 'rgba(0,0,0,0.13)';
    ctx.beginPath(); ctx.ellipse(x + p.w / 2, y + 22, p.w * 0.5, 7, 0, 0, 7); ctx.fill();
    const dg = ctx.createLinearGradient(0, y, 0, y + 26);
    dg.addColorStop(0, '#b57b4e'); dg.addColorStop(1, '#7c4b2e');
    ctx.fillStyle = dg;
    rr(x, y + 5, p.w, 20, 10); ctx.fill();
    const gg = ctx.createLinearGradient(0, y - 6, 0, y + 14);
    gg.addColorStop(0, '#9ee86a'); gg.addColorStop(1, '#4faf3e');
    ctx.fillStyle = gg;
    rr(x - 2, y - 5, p.w + 4, 18, 9); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    rr(x + 4, y - 3, p.w - 8, 4, 2); ctx.fill();
  }
  // banderas de checkpoint
  for (let i = 1; i < cps.length; i++) {
    const x = cps[i] - camX;
    if (x < -30 || x > W + 30) continue;
    const gy = groundTopAt(cps[i]) - camY;
    ctx.strokeStyle = '#8a6a4a'; ctx.lineWidth = 4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x, gy - 58); ctx.stroke();
    const wav = Math.sin(t * 4 + i) * 4;
    ctx.fillStyle = cpsDone[i] ? '#7dffb0' : '#d9d9d9';
    ctx.beginPath();
    ctx.moveTo(x, gy - 58);
    ctx.quadraticCurveTo(x + 16, gy - 54 + wav, x + 30, gy - 50 + wav);
    ctx.quadraticCurveTo(x + 16, gy - 46 + wav * 0.5, x, gy - 40);
    ctx.closePath(); ctx.fill();
  }
}

function drawDoor() {
  const x = 6250 - camX, y = 460 - camY;
  if (x < -80 || x > W + 80) return;
  if (!doorOpen) {
    if (boss.dead) return;
    ctx.globalAlpha = 0.35;
  }
  const pulse = 1 + Math.sin(t * 3) * 0.06;
  const g = ctx.createRadialGradient(x, y - 55, 5, x, y - 55, 80 * pulse);
  g.addColorStop(0, 'rgba(255,240,150,0.8)');
  g.addColorStop(1, 'rgba(255,240,150,0)');
  ctx.fillStyle = g;
  ctx.fillRect(x - 90, y - 145, 180, 160);
  ctx.fillStyle = '#7d5a3a';
  rr(x - 34, y - 100, 68, 100, 30); ctx.fill();
  ctx.fillStyle = '#5e3f26';
  rr(x - 27, y - 92, 54, 92, 24); ctx.fill();
  const ig = ctx.createLinearGradient(0, y - 92, 0, y);
  ig.addColorStop(0, '#ffe98a'); ig.addColorStop(1, '#ffb347');
  ctx.fillStyle = ig;
  rr(x - 22, y - 87, 44, 87, 20); ctx.fill();
  ctx.fillStyle = '#fff';
  drawStarShape(x, y - 50, 14 * pulse, t);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawFruit(f) {
  const x = f.x - camX, y = f.y - camY + Math.sin(f.ph * 2) * 4;
  if (x < -20 || x > W + 20) return;
  ctx.fillStyle = 'rgba(0,0,0,0.1)';
  ctx.beginPath(); ctx.ellipse(x, y + 14, 8, 3, 0, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(x - 3, y - 3, 1, x, y, 11);
  g.addColorStop(0, '#ffb3cd'); g.addColorStop(0.6, '#ff6b9d'); g.addColorStop(1, '#e04a80');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, 10, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(x - 3.5, y - 3.5, 3, 2, -0.6, 0, 7); ctx.fill();
  ctx.strokeStyle = '#7a4a2a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x, y - 9); ctx.quadraticCurveTo(x + 2, y - 14, x + 5, y - 15); ctx.stroke();
  ctx.fillStyle = '#6fd14e';
  ctx.beginPath(); ctx.ellipse(x + 6, y - 14, 5, 2.6, -0.5, 0, 7); ctx.fill();
}
function drawHeartShape(x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.4, y - s * 0.1, x - s * 0.7, y - s * 1.1, x, y - s * 0.35);
  ctx.bezierCurveTo(x + s * 0.7, y - s * 1.1, x + s * 1.4, y - s * 0.1, x, y + s * 0.9);
  ctx.closePath();
}
function drawHeartPick(h) {
  const x = h.x - camX, y = h.y - camY + Math.sin(h.ph * 2) * 5;
  if (x < -20 || x > W + 20) return;
  const g = ctx.createRadialGradient(x, y, 2, x, y, 26);
  g.addColorStop(0, 'rgba(255,120,160,0.5)'); g.addColorStop(1, 'rgba(255,120,160,0)');
  ctx.fillStyle = g; ctx.fillRect(x - 26, y - 26, 52, 52);
  ctx.fillStyle = '#ff5c8a';
  drawHeartShape(x, y, 12); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.beginPath(); ctx.ellipse(x - 4, y - 5, 3, 2, -0.5, 0, 7); ctx.fill();
}

// ---------- dibujo enemigos ----------
function drawEnemy(e) {
  const x = e.x - camX, y = e.y - camY;
  if (x < -60 || x > W + 60) return;
  const gy = groundTopAt(e.x) - camY;
  if (gy < H + 100) {
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    const hh = clamp(1 - (gy - y) / 300, 0.3, 1);
    ctx.beginPath(); ctx.ellipse(x, gy + 3, e.r * hh, 5 * hh, 0, 0, 7); ctx.fill();
  }
  const flash = e.hit > 0 && Math.floor(t * 30) % 2 === 0;
  const wob = e.sucked ? Math.sin(t * 40) * 3 : 0;
  ctx.save();
  ctx.translate(x + wob, y);
  if (e.sucked) ctx.scale(0.9, 1.1);

  if (e.t === 'rolo') {
    const g = ctx.createRadialGradient(-5, -6, 2, 0, 0, e.r + 3);
    g.addColorStop(0, '#ffc48a'); g.addColorStop(0.65, '#ff9d4d'); g.addColorStop(1, '#e07a2e');
    ctx.fillStyle = flash ? '#fff' : g;
    ctx.beginPath(); ctx.arc(0, 0, e.r, 0, 7); ctx.fill();
    // pies
    ctx.fillStyle = '#c95f1e';
    const step = Math.sin(t * 10 + e.ph) * 3;
    ctx.beginPath(); ctx.ellipse(-8, e.r - 3, 7, 5, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(8, e.r - 3 + step * 0.3, 7, 5, 0, 0, 7); ctx.fill();
    // ojos somnolientos
    ctx.fillStyle = '#3a2417';
    ctx.beginPath(); ctx.ellipse(e.dir * 6 - 5, -4, 3, 4.5, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(e.dir * 6 + 5, -4, 3, 4.5, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#c95f1e'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(e.dir * 6 - 9, -9); ctx.lineTo(e.dir * 6 - 1, -8); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(e.dir * 6 + 9, -9); ctx.lineTo(e.dir * 6 + 1, -8); ctx.stroke();
  } else if (e.t === 'zumbi') {
    // alas
    const wa = Math.sin(t * 40) * 0.6;
    ctx.fillStyle = 'rgba(200,230,255,0.7)';
    ctx.save(); ctx.rotate(-0.4 + wa); ctx.beginPath(); ctx.ellipse(-4, -e.r - 4, 12, 6, 0, 0, 7); ctx.fill(); ctx.restore();
    ctx.save(); ctx.rotate(0.4 - wa); ctx.beginPath(); ctx.ellipse(4, -e.r - 4, 12, 6, 0, 0, 7); ctx.fill(); ctx.restore();
    const g = ctx.createRadialGradient(-4, -5, 2, 0, 0, e.r + 2);
    g.addColorStop(0, '#a5e8ff'); g.addColorStop(0.6, '#5cc3f0'); g.addColorStop(1, '#3a92c9');
    ctx.fillStyle = flash ? '#fff' : g;
    ctx.beginPath(); ctx.arc(0, 0, e.r - 2, 0, 7); ctx.fill();
    ctx.fillStyle = '#1e3a52';
    ctx.beginPath(); ctx.arc(e.dir * 5 - 4, -2, 3.2, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(e.dir * 5 + 4, -2, 3.2, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(e.dir * 5 - 3, -3, 1.2, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(e.dir * 5 + 5, -3, 1.2, 0, 7); ctx.fill();
  } else if (e.t === 'brasa') {
    // llama en la cabeza
    const fl = Math.sin(t * 12 + e.ph) * 3;
    const fg = ctx.createLinearGradient(0, -e.r - 22, 0, -e.r + 4);
    fg.addColorStop(0, '#ffe94d'); fg.addColorStop(0.5, '#ff9d4d'); fg.addColorStop(1, '#ff5c3a');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-8, -e.r + 4);
    ctx.quadraticCurveTo(-10, -e.r - 8, 0 + fl * 0.5, -e.r - 18 - fl);
    ctx.quadraticCurveTo(10, -e.r - 8, 8, -e.r + 4);
    ctx.closePath(); ctx.fill();
    const g = ctx.createRadialGradient(-4, -5, 2, 0, 0, e.r + 2);
    g.addColorStop(0, '#ff8a70'); g.addColorStop(0.6, '#e8503a'); g.addColorStop(1, '#b83224');
    ctx.fillStyle = flash ? '#fff' : g;
    ctx.beginPath(); ctx.arc(0, 0, e.r, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(-6, -3, 4, 5, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(6, -3, 4, 5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#3a1208';
    ctx.beginPath(); ctx.arc(-6, -2, 2, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(6, -2, 2, 0, 7); ctx.fill();
  } else if (e.t === 'chispa') {
    const g = ctx.createRadialGradient(-4, -5, 2, 0, 0, e.r + 4);
    g.addColorStop(0, '#fff8b0'); g.addColorStop(0.6, '#ffe94d'); g.addColorStop(1, '#e8b820');
    ctx.fillStyle = flash ? '#fff' : g;
    // cuerpo con puntas
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8 + t * 2;
      const rr2 = e.r * (i % 2 ? 0.82 : 1.05);
      ctx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr2, Math.sin(a) * rr2);
    }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#5c4a08';
    ctx.beginPath(); ctx.arc(-5, -2, 3, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(5, -2, 3, 0, 7); ctx.fill();
    ctx.strokeStyle = '#5c4a08'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 4, 4, 0.2, Math.PI - 0.2); ctx.stroke();
  }
  ctx.restore();
}

function drawBoss() {
  if (boss.dead && boss.deathT > 1.6) return;
  const x = boss.x - camX, y = boss.y - camY;
  if (x < -120 || x > W + 120) return;
  const flash = boss.hit > 0 && Math.floor(t * 30) % 2 === 0;
  const fade = boss.dead ? clamp(1 - boss.deathT / 1.6, 0, 1) : 1;
  const gy = 460 - camY;
  ctx.globalAlpha = fade;
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath(); ctx.ellipse(x, gy + 4, boss.r * 1.05, 9, 0, 0, 7); ctx.fill();
  ctx.save();
  ctx.translate(x, y + boss.r * (1 - boss.squash));
  ctx.scale(2 - boss.squash, boss.squash);
  const wob = Math.sin(t * 3) * 0.04;
  ctx.rotate(wob);
  const g = ctx.createRadialGradient(-15, -18, 5, 0, 0, boss.r + 8);
  g.addColorStop(0, '#d0ff9e'); g.addColorStop(0.55, '#8fd45c'); g.addColorStop(1, '#5a9e38');
  ctx.fillStyle = flash ? '#fff' : g;
  ctx.beginPath();
  ctx.moveTo(-boss.r, boss.r * 0.55);
  ctx.bezierCurveTo(-boss.r * 1.15, -boss.r * 0.8, -boss.r * 0.4, -boss.r * 1.15, 0, -boss.r * 1.05);
  ctx.bezierCurveTo(boss.r * 0.4, -boss.r * 1.15, boss.r * 1.15, -boss.r * 0.8, boss.r, boss.r * 0.55);
  ctx.quadraticCurveTo(0, boss.r * 0.85, -boss.r, boss.r * 0.55);
  ctx.closePath(); ctx.fill();
  // brillo gel
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath(); ctx.ellipse(-boss.r * 0.35, -boss.r * 0.5, boss.r * 0.3, boss.r * 0.18, -0.5, 0, 7); ctx.fill();
  // corona
  ctx.fillStyle = '#ffd24d';
  ctx.beginPath();
  ctx.moveTo(-20, -boss.r - 2);
  ctx.lineTo(-20, -boss.r - 20); ctx.lineTo(-10, -boss.r - 8);
  ctx.lineTo(0, -boss.r - 24); ctx.lineTo(10, -boss.r - 8);
  ctx.lineTo(20, -boss.r - 20); ctx.lineTo(20, -boss.r - 2);
  ctx.closePath(); ctx.fill();
  // cara enfadada
  const dir = Math.sign(P.x - boss.x) || 1;
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(dir * 8 - 14, -14, 9, 11, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(dir * 8 + 14, -14, 9, 11, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#1e3a10';
  ctx.beginPath(); ctx.arc(dir * 8 - 14 + dir * 3, -12, 4.5, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.arc(dir * 8 + 14 + dir * 3, -12, 4.5, 0, 7); ctx.fill();
  ctx.strokeStyle = '#2e5218'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(dir * 8 - 26, -30); ctx.lineTo(dir * 8 - 6, -24); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(dir * 8 + 26, -30); ctx.lineTo(dir * 8 + 6, -24); ctx.stroke();
  ctx.strokeStyle = '#1e3a10'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(dir * 8, 8, 12, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ---------- dibujo jugador ----------
function drawPlayer() {
  if (P.invuln > 0 && state === 'play' && Math.floor(t * 18) % 2 === 0) return;
  const x = P.x - camX, y = P.y - camY;
  const gy = groundTopAt(P.x) - camY;
  if (gy < H + 100) {
    const hh = clamp(1 - (gy - y) / 320, 0.25, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.beginPath(); ctx.ellipse(x, gy + 3, 20 * hh, 5.5 * hh, 0, 0, 7); ctx.fill();
  }
  const puffScale = P.puffed ? 1.28 : P.mouthFull ? 1.18 : 1;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(P.sx * puffScale, P.sy * puffScale);

  const r = P.r;
  // pies
  ctx.fillStyle = '#8a4fd6';
  const walking = Math.abs(P.vx) > 30 && P.onGround;
  const step = walking ? Math.sin(P.walkT * 6) * 6 : 0;
  if (P.puffed) {
    ctx.beginPath(); ctx.ellipse(-10, r - 2, 8, 6, 0.4, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(10, r - 2, 8, 6, -0.4, 0, 7); ctx.fill();
  } else {
    ctx.beginPath(); ctx.ellipse(-9 + step * 0.4, r - 4 - Math.max(0, step) * 0.5, 9, 6.5, 0.2, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(9 - step * 0.4, r - 4 - Math.max(0, -step) * 0.5, 9, 6.5, -0.2, 0, 7); ctx.fill();
  }
  // cuerpo
  const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, 2, 0, 0, r + 5);
  g.addColorStop(0, '#e2ccff');
  g.addColorStop(0.45, '#c9a6ff');
  g.addColorStop(1, '#9b6ef3');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
  // luz de borde
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, r - 1.5, -2.4, -0.9); ctx.stroke();

  // brazos
  ctx.fillStyle = '#b48cf7';
  if (P.inhaling) {
    ctx.beginPath(); ctx.ellipse(-r * 0.95, -2, 6, 8, 0.5, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(r * 0.95, -2, 6, 8, -0.5, 0, 7); ctx.fill();
  } else if (P.puffed) {
    const fl2 = Math.sin(t * 20) * 0.5;
    ctx.beginPath(); ctx.ellipse(-r * 0.95, -4, 7, 9, 0.9 + fl2, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(r * 0.95, -4, 7, 9, -0.9 - fl2, 0, 7); ctx.fill();
  } else {
    ctx.beginPath(); ctx.ellipse(-r * 0.85, 4, 6, 8, 0.3, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(r * 0.85, 4, 6, 8, -0.3, 0, 7); ctx.fill();
  }

  // gorro de habilidad
  if (P.ability === 'fuego') {
    const fl = Math.sin(t * 12) * 2.5;
    const fg = ctx.createLinearGradient(0, -r - 20, 0, -r + 6);
    fg.addColorStop(0, '#ffe94d'); fg.addColorStop(0.5, '#ff9d4d'); fg.addColorStop(1, '#ff5c3a');
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.moveTo(-9, -r + 5);
    ctx.quadraticCurveTo(-11, -r - 6, fl * 0.4, -r - 15 - fl);
    ctx.quadraticCurveTo(11, -r - 6, 9, -r + 5);
    ctx.closePath(); ctx.fill();
  } else if (P.ability === 'chispa') {
    ctx.strokeStyle = '#e8b820'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-6, -r + 4); ctx.lineTo(-9, -r - 10); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(6, -r + 4); ctx.lineTo(9, -r - 10); ctx.stroke();
    const bs = 1 + Math.sin(t * 10) * 0.25;
    ctx.fillStyle = '#ffe94d';
    ctx.beginPath(); ctx.arc(-9, -r - 13, 4 * bs, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.arc(9, -r - 13, 4 * bs, 0, 7); ctx.fill();
  }

  // cara
  const fx = P.face * 7;
  const blinking = P.blink > 0;
  // mejillas
  ctx.fillStyle = 'rgba(255,130,175,0.55)';
  if (P.mouthFull) {
    ctx.beginPath(); ctx.ellipse(fx - 15, 3, 9, 8, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(fx + 15, 3, 9, 8, 0, 0, 7); ctx.fill();
  } else {
    ctx.beginPath(); ctx.ellipse(fx - 13, 4, 5, 3.5, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(fx + 13, 4, 5, 3.5, 0, 0, 7); ctx.fill();
  }
  // ojos
  const eh = blinking ? 1 : 7.5;
  ctx.fillStyle = '#2a1a4a';
  ctx.beginPath(); ctx.ellipse(fx - 6, -5, 3.4, eh, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(fx + 6, -5, 3.4, eh, 0, 0, 7); ctx.fill();
  if (!blinking) {
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(fx - 6.8, -8, 1.4, 2.5, 0, 0, 7); ctx.fill();
    ctx.beginPath(); ctx.ellipse(fx + 5.2, -8, 1.4, 2.5, 0, 0, 7); ctx.fill();
  }
  // boca
  ctx.fillStyle = '#5c2d8a';
  if (P.inhaling) {
    const mo = 7 + Math.sin(t * 25) * 1.5;
    ctx.beginPath(); ctx.ellipse(fx + P.face * 3, 5, mo * 0.8, mo, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#8a4fd6';
    ctx.beginPath(); ctx.ellipse(fx + P.face * 3, 7, mo * 0.5, mo * 0.5, 0, 0, 7); ctx.fill();
  } else if (P.puffed) {
    ctx.beginPath(); ctx.arc(fx, 6, 3, 0, 7); ctx.fill();
  } else if (P.mouthFull) {
    ctx.strokeStyle = '#5c2d8a'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(fx - 4, 7); ctx.lineTo(fx + 4, 7); ctx.stroke();
  } else {
    ctx.strokeStyle = '#5c2d8a'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(fx, 4, 5, 0.25 * Math.PI, 0.75 * Math.PI); ctx.stroke();
  }
  ctx.restore();

  // aura de habilidad activa
  if (P.abilityT > 0 && P.ability === 'chispa') {
    ctx.strokeStyle = `rgba(255,233,77,${P.abilityT * 2})`;
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 5; i++) {
      const a0 = rnd(0, Math.PI * 2);
      ctx.beginPath();
      let px2 = x + Math.cos(a0) * 30, py2 = y + Math.sin(a0) * 30;
      ctx.moveTo(px2, py2);
      for (let s2 = 0; s2 < 3; s2++) {
        px2 += Math.cos(a0) * 18 + rnd(-10, 10);
        py2 += Math.sin(a0) * 18 + rnd(-10, 10);
        ctx.lineTo(px2, py2);
      }
      ctx.stroke();
    }
  }
}

// ---------- dibujo proyectiles / partículas ----------
function drawProjs() {
  for (const p of projs) {
    const x = p.x - camX, y = p.y - camY;
    if (p.type === 'star') {
      const g = ctx.createRadialGradient(x, y, 2, x, y, 24);
      g.addColorStop(0, 'rgba(255,240,150,0.7)'); g.addColorStop(1, 'rgba(255,240,150,0)');
      ctx.fillStyle = g; ctx.fillRect(x - 24, y - 24, 48, 48);
      ctx.fillStyle = '#ffe94d';
      drawStarShape(x, y, 14, p.rot); ctx.fill();
      ctx.strokeStyle = '#e8a820'; ctx.lineWidth = 2;
      drawStarShape(x, y, 14, p.rot); ctx.stroke();
    } else if (p.type === 'airpuff') {
      ctx.strokeStyle = `rgba(255,255,255,${clamp(p.life * 3, 0, 0.9)})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, 12 + (0.35 - p.life) * 40, 0, 7); ctx.stroke();
    } else if (p.type === 'flame') {
      const a = clamp(p.life * 3, 0, 1);
      const g = ctx.createRadialGradient(x, y, 1, x, y, p.r);
      g.addColorStop(0, `rgba(255,240,150,${a})`);
      g.addColorStop(0.5, `rgba(255,140,60,${a * 0.8})`);
      g.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, p.r, 0, 7); ctx.fill();
    } else if (p.type === 'spark') {
      // se dibuja como aura en drawPlayer
    } else if (p.type === 'shockwave') {
      const gy = groundTopAt(p.x) - camY;
      ctx.fillStyle = 'rgba(200,245,125,0.8)';
      ctx.beginPath();
      ctx.moveTo(x - 20, gy);
      ctx.quadraticCurveTo(x, gy - 26 - Math.sin(t * 20) * 4, x + 20, gy);
      ctx.closePath(); ctx.fill();
    }
  }
}
function drawParts() {
  for (const p of parts) {
    const a = clamp(p.life / p.max, 0, 1);
    const x = p.x - camX, y = p.y - camY;
    ctx.globalAlpha = a;
    ctx.fillStyle = p.col;
    if (p.shape === 's') { drawStarShape(x, y, p.size, p.rot || 0); ctx.fill(); }
    else { ctx.beginPath(); ctx.arc(x, y, p.size * (0.5 + a * 0.5), 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
}

// ---------- HUD ----------
function drawHUD() {
  // corazones
  for (let i = 0; i < 3; i++) {
    const x = 34 + i * 34, y = 32;
    ctx.fillStyle = i < P.hp ? '#ff5c8a' : 'rgba(0,0,0,0.25)';
    drawHeartShape(x, y, 12); ctx.fill();
    if (i < P.hp) {
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath(); ctx.ellipse(x - 4, y - 5, 3, 2, -0.5, 0, 7); ctx.fill();
    }
  }
  // puntuación
  ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillText(String(score).padStart(5, '0'), W - 26 + 2, 40 + 2);
  ctx.fillStyle = '#fff';
  ctx.fillText(String(score).padStart(5, '0'), W - 26, 40);
  // habilidad
  if (P.ability || P.mouthFull) {
    const label = P.mouthFull ? '¡LLENO!' : P.ability === 'fuego' ? 'FUEGO' : 'CHISPA';
    const col = P.mouthFull ? '#c9a6ff' : P.ability === 'fuego' ? '#ff9d4d' : '#ffe94d';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    rr(W / 2 - 62, 16, 124, 34, 17); ctx.fill();
    ctx.fillStyle = col;
    ctx.font = 'bold 17px "Trebuchet MS", sans-serif';
    ctx.fillText(label, W / 2, 39);
    if (P.mouthFull) {
      ctx.font = '12px "Trebuchet MS", sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillText('X escupir · ↓ tragar', W / 2, 64);
    }
  }
  // barra de vida del jefe
  if (bossActive && !boss.dead) {
    const bw = 300, bx = W / 2 - bw / 2, by = H - 46;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    rr(bx - 6, by - 6, bw + 12, 26, 13); ctx.fill();
    ctx.fillStyle = '#3a5c22';
    rr(bx, by, bw, 14, 7); ctx.fill();
    const frac = clamp(boss.hp / boss.maxHp, 0, 1);
    if (frac > 0) {
      const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      g.addColorStop(0, '#d0ff9e'); g.addColorStop(1, '#6fd14e');
      ctx.fillStyle = g;
      rr(bx, by, bw * frac, 14, 7); ctx.fill();
    }
    ctx.textAlign = 'center';
    ctx.font = 'bold 14px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText('REY GLUTO', W / 2, by - 12);
  }
  ctx.textAlign = 'left';
}

function drawVignette() {
  const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.45, W / 2, H / 2, H * 0.95);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(30,10,60,0.28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

// ---------- pantallas ----------
function drawTitle() {
  ctx.fillStyle = 'rgba(20,8,50,0.35)';
  ctx.fillRect(0, 0, W, H);
  const bob = Math.sin(t * 2.4) * 8;
  // logo
  ctx.textAlign = 'center';
  ctx.font = 'bold 96px "Trebuchet MS", sans-serif';
  ctx.lineWidth = 12; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#5c2d8a';
  ctx.strokeText('PLUMO', W / 2, 190 + bob * 0.3);
  const lg = ctx.createLinearGradient(0, 120, 0, 200);
  lg.addColorStop(0, '#e2ccff'); lg.addColorStop(1, '#c9a6ff');
  ctx.fillStyle = lg;
  ctx.fillText('PLUMO', W / 2, 190 + bob * 0.3);
  ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText('una aventura esponjosa', W / 2, 228 + bob * 0.3);
  // personaje grande
  const px = W / 2, py = 330 + bob;
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath(); ctx.ellipse(px, 415, 55 - bob, 10, 0, 0, 7); ctx.fill();
  ctx.save();
  ctx.translate(px, py); ctx.scale(2.2, 2.2);
  ctx.fillStyle = '#8a4fd6';
  ctx.beginPath(); ctx.ellipse(-10, 18, 9, 6.5, 0.2, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(10, 18, 9, 6.5, -0.2, 0, 7); ctx.fill();
  const g = ctx.createRadialGradient(-7, -8, 2, 0, 0, 27);
  g.addColorStop(0, '#e2ccff'); g.addColorStop(0.45, '#c9a6ff'); g.addColorStop(1, '#9b6ef3');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, 22, 0, 7); ctx.fill();
  ctx.fillStyle = '#b48cf7';
  ctx.beginPath(); ctx.ellipse(-19, 4, 6, 8, 0.3, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(19, 4, 6, 8, -0.3, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,130,175,0.55)';
  ctx.beginPath(); ctx.ellipse(-13, 4, 5, 3.5, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(13, 4, 5, 3.5, 0, 0, 7); ctx.fill();
  const blink2 = Math.sin(t * 0.9) > 0.97 ? 1 : 7.5;
  ctx.fillStyle = '#2a1a4a';
  ctx.beginPath(); ctx.ellipse(-6, -5, 3.4, blink2, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(6, -5, 3.4, blink2, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.ellipse(-6.8, -8, 1.4, 2.5, 0, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(5.2, -8, 1.4, 2.5, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#5c2d8a'; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(0, 4, 5, 0.25 * Math.PI, 0.75 * Math.PI); ctx.stroke();
  ctx.restore();

  ctx.font = '17px "Trebuchet MS", sans-serif';
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fillText('←→ mover · Z/Espacio saltar (en el aire: flotar) · X aspirar / escupir', W / 2, 460);
  ctx.fillText('↓ tragar para copiar habilidad · M música · R reiniciar', W / 2, 486);
  if (Math.sin(t * 4) > -0.4) {
    ctx.font = 'bold 24px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#ffe94d';
    ctx.fillText('PULSA CUALQUIER TECLA', W / 2, 530 - 8);
  }
  ctx.textAlign = 'left';
}

function drawWin(dt) {
  winT += dt;
  ctx.fillStyle = `rgba(20,8,50,${clamp(winT, 0, 0.5)})`;
  ctx.fillRect(0, 0, W, H);
  if (Math.random() < 0.3) {
    parts.push({ x: camX + rnd(0, W), y: camY - 10, vx: rnd(-40, 40), vy: rnd(60, 160),
                 life: 3, max: 3, size: rnd(4, 8), col: ['#ff8fb5', '#ffe94d', '#7dffb0', '#8fd7ff', '#c9a6ff'][Math.floor(rnd(0, 5))],
                 grav: 60, shape: 's', rot: rnd(0, 6) });
  }
  ctx.textAlign = 'center';
  const s = 1 + Math.max(0, 0.5 - winT) * 3;
  ctx.save();
  ctx.translate(W / 2, 200);
  ctx.scale(s, s);
  ctx.font = 'bold 64px "Trebuchet MS", sans-serif';
  ctx.lineWidth = 10; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#5c2d8a';
  ctx.strokeText('¡NIVEL COMPLETADO!', 0, 0);
  ctx.fillStyle = '#ffe94d';
  ctx.fillText('¡NIVEL COMPLETADO!', 0, 0);
  ctx.restore();
  if (winT > 0.7) {
    ctx.font = 'bold 30px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText(`Puntuación: ${score}`, W / 2, 280);
    const nf2 = fruits.filter(f => f.got).length;
    ctx.font = '22px "Trebuchet MS", sans-serif';
    ctx.fillText(`Bayas: ${nf2} / ${fruits.length}`, W / 2, 318);
  }
  if (winT > 1.4 && Math.sin(t * 4) > -0.4) {
    ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#7dffb0';
    ctx.fillText('Pulsa R para jugar otra vez', W / 2, 400);
  }
  ctx.textAlign = 'left';
}

function drawOver(dt) {
  overT += dt;
  ctx.fillStyle = `rgba(40,5,25,${clamp(overT * 0.8, 0, 0.6)})`;
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.font = 'bold 64px "Trebuchet MS", sans-serif';
  ctx.lineWidth = 10; ctx.lineJoin = 'round';
  ctx.strokeStyle = '#3a0a20';
  ctx.strokeText('¡OH NO!', W / 2, 230);
  ctx.fillStyle = '#ff6b9d';
  ctx.fillText('¡OH NO!', W / 2, 230);
  ctx.font = '22px "Trebuchet MS", sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText('Plumo necesita una siesta…', W / 2, 275);
  if (overT > 1 && Math.sin(t * 4) > -0.4) {
    ctx.font = 'bold 22px "Trebuchet MS", sans-serif';
    ctx.fillStyle = '#ffe94d';
    ctx.fillText('Pulsa R para reintentar', W / 2, 340);
  }
  ctx.textAlign = 'left';
}

// ============================================================
//  BUCLE PRINCIPAL
// ============================================================
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.033);
  last = now;
  t += dt;

  if (pressed.KeyM) { musicOn = !musicOn; }
  if (pressed.KeyR && state !== 'title') { resetGame(); state = 'play'; }

  if (state === 'title') {
    if (Object.keys(pressed).some(k => pressed[k] && k !== 'KeyM')) { state = 'play'; resetGame(); }
    camX = 120 + Math.sin(t * 0.3) * 40;
  } else if (state === 'play') {
    updatePlayer(dt);
    updateEnemies(dt);
    updateBoss(dt);
    updateProjs(dt);
    updatePickups(dt);
  } else {
    // win / over: el mundo sigue animado suavemente
    updateBoss(dt * 0.2);
  }
  updateParts(dt);
  updateMusic();

  // cámara
  const targetX = clamp(P.x - W / 2 + P.face * 50, 0, WORLD_W - W);
  const targetY = clamp(P.y - H * 0.58, -60, 40);
  camX = lerp(camX, state === 'title' ? camX : targetX, 1 - Math.pow(0.002, dt));
  camY = lerp(camY, state === 'title' ? 0 : targetY, 1 - Math.pow(0.008, dt));
  shake = Math.max(0, shake - dt * 22);
  const shx = (Math.random() - 0.5) * shake, shy = (Math.random() - 0.5) * shake;

  // ---- dibujo ----
  ctx.save();
  ctx.translate(shx, shy);
  drawBackground();
  drawTerrain();
  drawDoor();
  for (const h of heartsPick) if (!h.got) drawHeartPick(h);
  for (const f of fruits) if (!f.got) drawFruit(f);
  for (const e of enemies) drawEnemy(e);
  drawBoss();
  drawProjs();
  if (state !== 'title') drawPlayer();
  drawParts();
  ctx.restore();

  drawVignette();
  if (state === 'title') drawTitle();
  else {
    drawHUD();
    if (state === 'win') drawWin(dt);
    if (state === 'over') drawOver(dt);
  }

  for (const k in pressed) pressed[k] = false;
}
requestAnimationFrame(frame);
