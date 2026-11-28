/* Gloomfall: the room goes dark, rifts crack open in the real walls (in the floor when no wall has been seen), and
   glooms squeeze out, crawl down the wall and come for you and the nest.
     creepers  sneak across the floor and furniture to the nest, and steal its light
     hunters   stalk the floor towards you, then leap at your face
     spitters  find a spot a couple of metres away and spit dark orbs at you
     the Gloom Mother, in the last wave: huge, spits, calls hunters, and her weakness keeps changing
   They move fast when you're not looking at them, and slowly when you are.
   You fight with light from the phone: tap a gloom (or an orb) to fire. The littles, glowing in the nest, choose the
   light: each gloom is weak to one kind (double damage) and scares another (no damage), as in the quests. A little's
   light runs out and refills; the Glimmerkin's own white light never runs out but is weak. Draw a shape and the
   Glimmerkin bursts with light from the nest, stunning everything near it.
   You have five lives: a hunter that reaches you, an orb that hits you, or a creeper that reaches the nest costs one.
   Three waves. Positions are in the nest's frame (the `world` group), as in src/room.js. */
import * as THREE from 'three';
import { routeTo, nearestCell } from './roam.js';

let X = null;
const LIVES = 5, CHARGE = 3, RECHARGE = 2.6;
const F = { on: false, phase: null, wave: 0, waves: 3, t: 0, rifts: [], glooms: [], orbs: [], beams: [], queue: [], spawnT: 0, lives: LIVES, sel: 'glimmer', charge: {}, burstCD: 0, hitT: 0, beatT: 0, threat: 0, seen: new Set(), used: new Set(), beaten: 0, god: false, boss: null };
export const fall = F;
export const fighting = () => F.on;
export function initGloomfall(ctx) { X = ctx; }
const $ = s => document.querySelector(s);
const rand = (a, b) => a + Math.random() * (b - a);
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const camLocal = () => { X.camPose(); return X.world.worldToLocal(X.camPos.clone()); };
const toWorld = p => X.world.localToWorld(p.clone());

/* ---------- meshes ---------- */
let glowTex = null;
function glow() {
  if (glowTex) return glowTex; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); glowTex = new THREE.CanvasTexture(c); return glowTex;
}
function sprite(color, size, opacity) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(size); s.raycast = () => { }; return s; }
/* A rift: a dark jagged hole with a violet rim, and cracks that spread out across the wall as it opens. Built in its
   own plane (x right, y up, z out of the wall) and turned to lie flat on the wall. */
function riftMesh(wall) {
  const g = new THREE.Group(), pts = [], H = wall ? 1.35 : 1;
  for (let i = 0; i < 22; i++) { const a = i / 22 * Math.PI * 2, r = (i % 2 ? 0.09 : 0.19) * rand(0.75, 1.25); pts.push(new THREE.Vector2(Math.cos(a) * r * 0.75, Math.sin(a) * r * H)); }
  const hole = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)), new THREE.MeshBasicMaterial({ color: 0x0a0214 }));
  const rim = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts.map(p => p.clone().multiplyScalar(1.22)))), new THREE.MeshBasicMaterial({ color: 0x9a3cff, transparent: true, opacity: 0.95 }));
  rim.position.z = 0.001; hole.position.z = 0.003; g.add(rim, hole);
  const cracks = [];
  for (let i = 0; i < 9; i++) {      // jagged cracks running out over the wall
    const a = rand(0, Math.PI * 2), len = rand(0.3, 0.75), segs = [], n = 6; let x = Math.cos(a) * 0.15, y = Math.sin(a) * 0.18 * H;
    segs.push(new THREE.Vector3(x, y, 0.002)); for (let k = 1; k <= n; k++) { const b = a + rand(-0.6, 0.6); x += Math.cos(b) * len / n; y += Math.sin(b) * len / n; segs.push(new THREE.Vector3(x, y, 0.002)); }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(segs), new THREE.LineBasicMaterial({ color: 0xc77dff, transparent: true, opacity: 0.9 }));
    line.geometry.setDrawRange(0, 0); g.add(line); cracks.push(line);
  }
  const s = sprite(0x8a2be2, 0.9, 0.5); s.position.z = 0.03; g.add(s);
  g.userData = { rim, s, cracks, H }; g.scale.setScalar(0.001); return g;
}
function gloomMesh(gi, kind) {
  const G = X.GLOOMS[gi], big = kind === 'boss', s = big ? 0.3 : kind === 'hunter' ? 0.095 : kind === 'spitter' ? 0.11 : 0.1;   // metres: as big as a cat, the Mother as big as a dog
  const col = new THREE.Color().setHSL(G.hue / 360, 0.5, big ? 0.2 : 0.28), g = new THREE.Group();
  const mat = new THREE.MeshToonMaterial({ color: col, emissive: new THREE.Color().setHSL(G.hue / 360, 0.8, 0.12) });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat); body.scale.set(s, s * (kind === 'hunter' ? 0.85 : 1.15), s * (kind === 'hunter' ? 1.3 : 1)); body.position.y = s; g.add(body);
  for (let i = 0; i < (big ? 9 : 5); i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(s * 0.28, s * 0.6, 6), mat); const a = i / (big ? 9 : 5) * Math.PI * 2; t.position.set(Math.cos(a) * s * 0.7, s * 0.25, Math.sin(a) * s * 0.7); t.rotation.x = Math.PI; g.add(t); }
  if (kind === 'hunter') for (const sd of [-1, 1]) { const sp = new THREE.Mesh(new THREE.ConeGeometry(s * 0.15, s * 0.7, 5), mat); sp.position.set(sd * s * 0.5, s * 1.7, -s * 0.2); sp.rotation.z = -sd * 0.5; g.add(sp); }
  const eyeCol = kind === 'creeper' ? 0xfff1a8 : 0xff3b3b, eyes = [];
  for (const sd of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: eyeCol })); e.scale.set(s * 0.17, s * (kind === 'creeper' ? 0.26 : 0.12), s * 0.1); e.position.set(sd * s * 0.36, s * 1.3, s * 0.9); e.rotation.z = kind === 'creeper' ? 0 : sd * 0.4; g.add(e); eyes.push(e); const eg = sprite(eyeCol, s * 0.9, 0.7); eg.position.copy(e.position); g.add(eg); }
  if (kind !== 'creeper') { const mouth = new THREE.Mesh(new THREE.TorusGeometry(s * 0.3, s * 0.06, 6, 12, Math.PI), new THREE.MeshBasicMaterial({ color: 0xffffff })); mouth.position.set(0, s * 0.85, s * 0.95); mouth.rotation.z = Math.PI; g.add(mouth); }
  const aura = sprite(new THREE.Color().setHSL(G.hue / 360, 0.9, 0.45), s * 4, big ? 0.5 : 0.3); aura.position.y = s; g.add(aura);
  g.userData = { body, aura, s, mat }; return g;
}
const orbGeo = new THREE.SphereGeometry(0.045, 14, 10);

/* ---------- start ---------- */
export function startGloomfall() {
  if (F.on) return false;
  const R = X.room, S = X.S(), p = S.pet;
  if (p.asleep) { X.toast(p.name + ' is asleep. Wake it first.'); return false; }
  const floor = R.floor(), fy = floor ? floor.y + floor.shift.y : -0.7, cam = camLocal(), fwd = camFwd();
  // rifts: on real walls, at a height a gloom could squeeze out of, away from the nest, spread around the room,
  // and the first one behind you or off to the side, so you have to turn round to find it
  const walls = R.walls.filter(w => Math.hypot(w.p.x, w.p.z) > 0.7 && w.p.y > fy + 0.25 && w.p.y < fy + 1.6);
  const rifts = [], ang = q => Math.atan2(q.x, q.z), far = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const behind = w => { const d = V(w.p.x - cam.x, 0, w.p.z - cam.z).normalize(); return d.dot(fwd); };
  for (const w of walls.slice().sort((a, b) => behind(a) - behind(b) + rand(-0.4, 0.4))) { const a = ang(w.p); if (rifts.every(r => far(a, r.a) > 0.8 && r.p.distanceTo(w.p) > 0.6)) rifts.push({ p: w.p.clone().addScaledVector(w.n, 0.006), n: w.n.clone(), a, wall: true }); if (rifts.length >= 3) break; }
  if (rifts.length < 2) {
    const cells = R.allCells().filter(q => q.s.kind !== 'nest' && Math.abs(q.p.y - fy) < 0.06 && Math.hypot(q.p.x, q.p.z) > 0.9).sort(() => Math.random() - 0.5);
    for (const q of cells) { const a = ang(q.p); if (rifts.every(r => far(a, r.a) > 0.8)) rifts.push({ p: q.p.clone().add(V(0, 0.004, 0)), n: V(0, 1, 0), a, wall: false }); if (rifts.length >= 2) break; }
  }
  if (!rifts.length || !floor) { X.toast('Look slowly around the room first, at the floor and the walls. The glooms need somewhere to come from.', 3800); return false; }
  Object.assign(F, { on: true, wave: 0, lives: LIVES, glooms: [], orbs: [], beams: [], queue: [], burstCD: 0, hitT: 0, threat: 0, beaten: 0, boss: null, sel: 'glimmer', t: 0 });
  F.used.clear(); F.charge = {}; for (const l of S.littles) F.charge[l.id] = CHARGE;
  F.rifts = rifts.map(r => {
    const m = riftMesh(r.wall); m.position.copy(r.p); X.world.add(m);
    // lie flat on the wall (or the floor): the rift's +z is the surface's normal
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), r.n); if (!r.wall) q.multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), rand(0, 6)));
    m.quaternion.copy(q); return Object.assign(r, { m, open: 0, fy });
  });
  X.A.trick = null; X.setMood('sad', 2); X.stopRoam(); X.goHome();
  F.dim = 1; atmosphere(true); chips(); hud();
  X.sfx('gate'); X.toast('Something is scratching inside the walls… Tap glooms to blast them with light. Your littles choose the colour. Don\'t let them reach you or the nest.', 5600);
  for (const r of F.rifts) X.growlAt(toWorld(r.p));
  nextWave(4);
  return true;
}
function camFwd() { const f = V(0, 0, -1).applyQuaternion(X.camQ); f.applyAxisAngle(V(0, 1, 0), -X.world.rotation.y); f.y = 0; return f.lengthSq() > 1e-6 ? f.normalize() : V(0, 0, -1); }

/* ---------- waves ---------- */
const WAVES = [
  ['creeper', 'creeper', 'hunter', 'creeper', 'hunter', 'creeper'],
  ['hunter', 'creeper', 'spitter', 'hunter', 'creeper', 'hunter', 'spitter', 'creeper'],
  ['boss', 'hunter', 'spitter', 'creeper', 'hunter', 'hunter', 'spitter', 'creeper', 'hunter']
];
function nextWave(delay) {
  F.wave++; F.phase = 'rest'; F.t = -delay; F.queue = WAVES[F.wave - 1].slice(); F.spawnT = 0;
  if (F.wave > 1) X.toast(F.wave === F.waves ? 'The walls are shaking. Something big is coming through…' : 'Wave ' + F.wave + ' of ' + F.waves + '. They\'re getting bolder.', 3000);
  hud();
}
function win() {
  const S = X.S(), p = S.pet, dust = 20 + F.lives * 6;
  S.dust += dust; p.joy = Math.min(100, p.joy + 20); S.j.gloomfall = (S.j.gloomfall || 0) + 1; S.j.gloomBest = Math.max(S.j.gloomBest || 0, F.lives);
  for (const id of F.used) { const l = S.littles.find(z => z.id === id); if (l) l.xp = (l.xp || 0) + 1; }
  X.gainXp(3); X.sfx('win'); X.setMood('happy', 3); X.A.trick = { k: 'spin', t: 0, good: true, dur: 1.4 };
  for (const r of F.rifts) X.burst(toWorld(r.p), 30, 'star', { v: 0.15, up: 0.1 });
  X.toast('The rifts seal shut and the light comes back. ' + F.beaten + ' glooms beaten with ' + F.lives + ' of ' + LIVES + ' lives left. +' + dust + ' stardust, and every little who lent its light grew stronger.', 6000);
  end();
}
function lose() {
  const S = X.S(); S.pet.joy = Math.max(0, S.pet.joy - 10);
  X.sfx('miss'); X.setMood('sad', 3); flash(1.5);
  X.toast('The dark closes in… The glooms giggle and slip back into the walls. Use each little\'s light on the glooms it\'s strong against, and keep turning round.', 6000);
  end();
}
export function endGloomfall() { if (F.on) { X.toast('The glooms slink back into the walls. For now.', 2400); end(); } }
function end() {
  for (const g of F.glooms) X.world.remove(g.m);
  for (const o of F.orbs) X.world.remove(o.m);
  for (const b of F.beams) X.scene.remove(b.m);
  for (const r of F.rifts) { const m = r.m; X.anim(0.8, u => m.scale.setScalar(Math.max(0.001, 1 - u))).then(() => X.world.remove(m)); }
  Object.assign(F, { glooms: [], orbs: [], beams: [], rifts: [], on: false, phase: null, boss: null });
  atmosphere(false); X.save(); X.hud(); hud();
}

/* ---------- the dark: lights dim, the screen's edges close in with the threat, a heartbeat quickens ---------- */
let drone = null;
function atmosphere(on) {
  document.body.classList.toggle('fighting', on); $('#gf').classList.toggle('on', on);
  const ac = X.audio && X.audio();
  if (on && ac && !drone) {
    const o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = 43; o2.type = 'sine'; o2.frequency.value = 61.5;
    g.gain.value = 0.0001; g.gain.exponentialRampToValueAtTime(0.03, ac.currentTime + 3); o.connect(g); o2.connect(g); g.connect(ac.destination); o.start(); o2.start(); drone = { o, o2, g };
  } else if (!on && drone && ac) { const d = drone; drone = null; d.g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 1); setTimeout(() => { try { d.o.stop(); d.o2.stop(); } catch (e) { } }, 1200); }
  X.setLight(on ? 0.35 : 1);
  if (!on) { $('#gf-dark').style.opacity = 0; $('#gf-hit').style.opacity = 0; }
}
function heartbeat() { const ac = X.audio && X.audio(); if (!ac) return; const t = ac.currentTime; [0, 0.16].forEach((a, i) => { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(i ? 52 : 62, t + a); o.frequency.exponentialRampToValueAtTime(34, t + a + 0.12); g.gain.setValueAtTime(0.0001, t + a); g.gain.exponentialRampToValueAtTime(0.25 * (0.4 + F.threat * 0.6), t + a + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + a + 0.15); o.connect(g).connect(ac.destination); o.start(t + a); o.stop(t + a + 0.2); }); }
function scream() { const ac = X.audio && X.audio(); if (!ac) return; const t = ac.currentTime, o = ac.createOscillator(), o2 = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o2.type = 'square'; o.frequency.setValueAtTime(380, t); o.frequency.exponentialRampToValueAtTime(1400, t + 0.5); o2.frequency.setValueAtTime(395, t); o2.frequency.exponentialRampToValueAtTime(1100, t + 0.5); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6); o.connect(g); o2.connect(g); g.connect(ac.destination); o.start(t); o2.start(t); o.stop(t + 0.65); o2.stop(t + 0.65); }
function flash(k) { F.hitT = Math.max(F.hitT, k || 1); try { navigator.vibrate && navigator.vibrate([120, 60, 220]); } catch (e) { } }
function hurtYou(what) {
  if (!F.on) return; flash(1); X.sfx('hit');
  if (F.god) { X.toast(what + ' (no lives lost: practice)', 1200); return; }
  F.lives--; X.toast(what + ' ' + (F.lives > 0 ? F.lives + ' li' + (F.lives === 1 ? 'fe' : 'ves') + ' left.' : ''), 2200); hud();
  if (F.lives <= 0) lose();
}

/* ---------- glooms ---------- */
function spawn(kind) {
  const R = X.room, r = kind === 'boss' ? F.rifts[0] : F.rifts[(Math.random() * F.rifts.length) | 0];
  const gi = (Math.random() * X.GLOOMS.length) | 0, m = gloomMesh(gi, kind), s = m.userData.s;
  const start = r.p.clone().addScaledVector(r.n, 0.01); m.position.copy(start); m.scale.setScalar(0.001); X.world.add(m);
  const g = { gi, kind, m, p: start.clone(), hp: kind === 'boss' ? 16 : kind === 'creeper' ? 2 : kind === 'spitter' ? 3 : 2, plan: [], step: null, stun: 0, wob: Math.random() * 6, dead: false, born: 0, spitT: rand(2, 3), callT: 8, weakT: 0, onWall: r.wall, n: r.n.clone() };
  g.max = g.hp;
  // squeeze out of the rift, then crawl straight down the wall to the floor
  g.plan.push({ k: 'emerge', to: start.clone().addScaledVector(r.n, s * 0.9) });
  if (r.wall) { const down = start.clone().addScaledVector(r.n, s * 1.1); down.y = r.fy; g.plan.push({ k: 'climb', to: down }); }
  F.glooms.push(g); if (kind === 'boss') F.boss = g;
  X.growlAt(toWorld(start)); X.sfx('gate');
  if (kind === 'boss') { scream(); X.toast('The Gloom Mother! Her weakness keeps changing: watch her colour and switch littles.', 4200); }
  else if (!F.seen.has(kind)) { F.seen.add(kind); X.toast(kind === 'hunter' ? 'A hunter, with red eyes. It will come for you and leap at your face. Blast it before it gets close!' : kind === 'spitter' ? 'A spitter. It hides and spits dark orbs at you. Tap the orbs to pop them.' : 'A creeper: it sneaks to the nest to steal its light.', 3800); }
}
/* After it reaches the floor: where it goes next. */
function plan(g) {
  const R = X.room, floor = R.floor(), cam = camLocal(), nest = R.surfs.find(s => s.kind === 'nest');
  const here = R.on(g.p) || floor; if (!here) return;
  const route = (to, s) => { if (s && s !== here) { const rt = routeTo(here, s); if (rt) for (const b of rt) { g.plan.push({ k: 'walk', to: b.from }); g.plan.push({ k: 'hop', to: b.to }); } else g.plan.push({ k: 'hop', to: nearestCell(s, g.p) }); } g.plan.push({ k: 'walk', to }); };
  if (g.kind === 'creeper' || g.kind === 'boss') { if (nest) route(V(rand(-0.03, 0.03), nest.y + nest.shift.y, rand(-0.03, 0.03)), nest); g.plan.push({ k: 'raid' }); }
  else if (g.kind === 'hunter') { const to = floorNear(cam, 0.5); route(to, floor); g.plan.push({ k: 'pounce' }); }
  else { const to = sniperSpot(cam); route(to, R.on(to) || floor); g.plan.push({ k: 'spit' }); }
}
function floorNear(cam, ahead) {
  const R = X.room, f = R.floor(), want = cam.clone().addScaledVector(camFwd(), ahead); let best = null, bd = 1e9;
  for (const c of f.cells.values()) { const q = R.cellPos(f, c); const d = Math.hypot(q.x - want.x, q.z - want.z); if (d < bd) { bd = d; best = q; } }
  return best || V(want.x, f.y + f.shift.y, want.z);
}
/* A spitter's spot: 1.3 to 2.6 m from you, preferably half hidden behind something real. */
function sniperSpot(cam) {
  const R = X.room; let best = null, bs = -1e9;
  for (const q of R.allCells()) {
    const d = Math.hypot(q.p.x - cam.x, q.p.z - cam.z); if (d < 1.2 || d > 2.8 || q.s.kind === 'nest') continue;
    const hid = X.hiddenFromCam(toWorld(q.p.clone().add(V(0, 0.03, 0)))), up = X.hiddenFromCam(toWorld(q.p.clone().add(V(0, 0.14, 0))));
    const sc = (hid === true && up === false ? 3 : 0) + (R.covered(q.s, q.c) ? 1 : 0) - Math.abs(d - 1.8) + rand(0, 1); if (sc > bs) { bs = sc; best = q.p.clone(); }
  }
  return best || floorNear(cam, 1.8);
}
function seen(g) {   // on screen and not behind something real
  const at = toWorld(g.p.clone().add(V(0, g.m.userData.s, 0))), s = X.toScreen(at);
  const on = s.front && s.x > 0 && s.y > 0 && s.x < innerWidth && s.y < innerHeight; if (!on) return false;
  return X.hiddenFromCam(at) !== true;
}
function moveGloom(g, dt) {
  if (g.dead) return;
  const s = g.m.userData.s;
  if (g.stun > 0) { g.stun -= dt; g.m.rotation.z = Math.sin(X.T() * 30) * 0.25; return; } g.m.rotation.z = 0;
  // they hurry when you're not looking, and creep when you are
  const look = seen(g), pace = (look ? 0.6 : 2.0) * (1 + (F.wave - 1) * 0.15);
  if (!g.step && g.plan.length) { g.step = g.plan.shift(); g.step.t = 0; g.step.from = g.p.clone(); }
  if (!g.step) plan(g);
  const st = g.step; if (!st) return;
  st.t += dt;
  const cam = camLocal();
  if (st.k === 'emerge') { const u = Math.min(1, st.t / 1.2); g.m.scale.setScalar(Math.max(0.001, u)); g.p.lerpVectors(st.from, st.to, u); if (g.onWall) g.m.lookAt(toWorld(g.p.clone().add(g.n))); else g.m.rotation.y = Math.atan2(camLocal().x - g.p.x, camLocal().z - g.p.z); if (u >= 1) g.step = null; }
  else if (st.k === 'climb') {
    const d = st.to.y - g.p.y, sp = 0.16 * pace; g.m.lookAt(toWorld(g.p.clone().add(g.n)));
    g.m.rotateX(Math.PI / 2 * 0.8);      // head down the wall
    if (Math.abs(d) > 0.005) g.p.y += Math.sign(d) * Math.min(Math.abs(d), sp * dt); else { g.step = null; g.onWall = false; g.m.rotation.set(0, 0, 0); }
  } else if (st.k === 'walk') {
    const d = st.to.clone().sub(g.p), dist = Math.hypot(d.x, d.z), sp = (g.kind === 'hunter' ? 0.14 : g.kind === 'boss' ? 0.06 : 0.09) * pace;
    if (dist > 0.01) { const k = Math.min(1, sp * dt / dist); g.p.x += d.x * k; g.p.z += d.z * k; g.p.y += (st.to.y - g.p.y) * Math.min(1, dt * 8); g.m.rotation.y = Math.atan2(d.x, d.z); }
    else g.step = null;
    if (g.kind === 'hunter' && Math.hypot(g.p.x - cam.x, g.p.z - cam.z) < 1.25) { g.step = null; g.plan = [{ k: 'pounce' }]; }
  } else if (st.k === 'hop') {
    const dur = 0.5 + st.from.distanceTo(st.to) * 0.5, u = Math.min(1, st.t / dur);
    g.p.lerpVectors(st.from, st.to, u); g.p.y += Math.max(0.05, st.to.y - st.from.y + 0.08) * 4 * u * (1 - u); if (u >= 1) g.step = null;
  } else if (st.k === 'pounce') {
    // crouch, shriek, then fly at your face
    if (!st.leap) { st.leap = true; st.wind = 0.8; scream(); g.m.userData.mat.emissive.setHSL(0, 1, 0.3); }
    if (st.t < st.wind) { g.m.scale.set(1.15, 0.8, 1.15); faceCam(g, cam); }
    else {
      if (!st.from2) { st.from2 = g.p.clone(); st.tl = 0; }
      st.tl += dt; const target = cam.clone().add(V(0, -0.05, 0)), dur = Math.max(0.9, st.from2.distanceTo(target) / 1.3), u = Math.min(1, st.tl / dur);
      g.p.lerpVectors(st.from2, target, u); g.p.y += 0.25 * 4 * u * (1 - u); g.m.scale.setScalar(1 + u * 0.6); faceCam(g, cam);
      if (u >= 1) { kill(g, true); X.burst(X.camPos.clone(), 12, 'dot', { v: 0.1, up: 0.05, color: 0x220033 }); hurtYou('A hunter got you!'); return; }
    }
  } else if (st.k === 'spit') {
    faceCam(g, cam); g.spitT -= dt;
    if (g.spitT <= 0) { g.spitT = rand(3, 4.5) / (1 + (F.wave - 1) * 0.2); spit(g); }
    if (st.t > 14) { g.step = null; g.plan = []; }      // moves somewhere new now and then
  } else if (st.k === 'raid') {
    if (g.kind === 'boss') { st.t = 0; faceCam(g, cam); if (g.raidT === undefined) g.raidT = 0; g.raidT += dt; if (g.raidT > 6) { g.raidT = 0; hurtYou('The Gloom Mother is draining the nest!'); } }
    else { kill(g, true); X.burst(toWorld(V(0, 0.05, 0)), 14, 'dot', { v: 0.08, up: 0.06, color: 0x5a1a7a }); X.setMood('sad', 2); hurtYou('A creeper stole the nest\'s light!'); return; }
  }
  if (g.kind === 'boss') bossTick(g, dt, cam);
  g.m.position.copy(g.p);
  const w = Math.sin(X.T() * (look ? 3 : 9) + g.wob) * 0.08; g.m.userData.body.scale.set(s * (1 + w), s * (g.kind === 'hunter' ? 0.85 : 1.15) * (1 - w), s * (g.kind === 'hunter' ? 1.3 : 1));
}
function faceCam(g, cam) { g.m.rotation.y = Math.atan2(cam.x - g.p.x, cam.z - g.p.z); }
function spit(g) {
  const from = g.p.clone().add(V(0, g.m.userData.s * 1.3, 0)), m = new THREE.Mesh(orbGeo, new THREE.MeshBasicMaterial({ color: 0x14001f }));
  const halo = sprite(0x7a00ff, 0.14, 0.7); m.add(halo); m.position.copy(from); X.world.add(m);
  F.orbs.push({ m, p: from, v: 0.55 + F.wave * 0.08, wob: Math.random() * 6 }); X.growlAt(toWorld(from), true);
}
function bossTick(g, dt, cam) {
  // her weakness changes every few seconds, among the kinds you have
  g.weakT -= dt;
  if (g.weakT <= 0) {
    g.weakT = 6; const kinds = [...new Set(X.S().littles.map(l => l.kind))], pool = kinds.length ? kinds : Object.keys(X.KINDS);
    g.weak = pool[(Math.random() * pool.length) | 0]; const h = X.EL_HUE[g.weak]; g.m.userData.mat.emissive.setHSL(h / 360, 0.9, 0.25); g.m.userData.aura.material.color.setHSL(h / 360, 0.9, 0.5);
    hud(true);
  }
  g.spitT -= dt; if (g.spitT <= 0) { g.spitT = 3.5; spit(g); }
  g.callT -= dt; if (g.callT <= 0) { g.callT = 11; F.queue.push('hunter'); X.growlAt(toWorld(g.p)); }
}
function kill(g, quiet) {
  if (g.dead) return; g.dead = true; if (!quiet) F.beaten++;
  const m = g.m, k0 = m.scale.x; X.anim(0.35, u => m.scale.setScalar(Math.max(0.001, k0 * (1 + u * 0.5 - u * u * 1.5)))).then(() => X.world.remove(m));
  if (g === F.boss) F.boss = null;
}

/* ---------- light from the phone ---------- */
function power() {
  if (F.sel === 'glimmer') return { el: null, name: X.S().pet.name, ok: true };
  const l = X.S().littles.find(z => z.id === F.sel); if (!l) { F.sel = 'glimmer'; return power(); }
  return { el: l.kind, el2: l.kind2, l, name: l.name, ok: (F.charge[l.id] || 0) >= 1 };
}
function beam(toW, col) {
  X.camPose(); const from = X.camPos.clone().add(V(0, -0.06, 0).applyQuaternion(X.camQ)).add(V(0, 0, -0.1).applyQuaternion(X.camQ));
  const geo = new THREE.BufferGeometry().setFromPoints([from, toW]), m = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 1 }));
  X.scene.add(m); F.beams.push({ m, t: 0 }); X.burst(toW, 8, 'star', { v: 0.08, up: 0.04, g: 0, life: 0.5, color: col });
}
export function tap(x, y) {
  if (!F.on) return false;
  // orbs first: they're the danger
  let best = null, bd = 48;
  for (const o of F.orbs) { const s = X.toScreen(toWorld(o.p)); const d = Math.hypot(s.x - x, s.y - y); if (s.front && d < bd) { bd = d; best = { o }; } }
  const live = F.glooms.filter(g => !g.dead && g.born > 0.6);
  const h = X.rayAt(x, y).intersectObjects(live.map(g => g.m), true);
  if (!best && h.length) { const g = live.find(z => { let o = h[0].object; while (o) { if (o === z.m) return true; o = o.parent; } return false; }); if (g) best = { g }; }
  if (!best) { bd = 52; for (const g of live) { const s = X.toScreen(toWorld(g.p.clone().add(V(0, g.m.userData.s, 0)))); const d = Math.hypot(s.x - x, s.y - y); if (s.front && d < bd) { bd = d; best = { g }; } } }
  if (!best) return false;
  const pw = power();
  if (!pw.ok) { X.toast(pw.name + '\'s light is still filling up. Use another little, or ' + X.S().pet.name + '\'s white light.', 1600); X.sfx('no'); return true; }
  const col = pw.el ? new THREE.Color().setHSL(X.EL_HUE[pw.el] / 360, 0.9, 0.65).getHex() : 0xfff6d0;
  if (pw.l) { F.charge[pw.l.id] -= 1; F.used.add(pw.l.id); }
  X.sfx('skill');
  if (best.o) { const o = best.o; beam(toWorld(o.p), col); X.world.remove(o.m); F.orbs.splice(F.orbs.indexOf(o), 1); X.sfx('pop'); chips(); return true; }
  const g = best.g, G = X.GLOOMS[g.gi], at = toWorld(g.p.clone().add(V(0, g.m.userData.s, 0)));
  beam(at, col);
  const kinds = [pw.el, pw.el2].filter(Boolean), weak = g.kind === 'boss' ? g.weak : G.weak;
  let dmg = 1; if (kinds.includes(weak)) dmg = 3; else if (pw.el && pw.el === G.scares && g.kind !== 'boss') dmg = 0;
  if (g.step && g.step.k === 'pounce' && g.step.from2) dmg = Math.max(dmg, 2);      // a leaping hunter is easier to knock down
  if (!pw.el) dmg = g.kind === 'boss' ? 0.5 : 1;
  if (dmg === 0) { X.floatText(at, 'It laughs!', '#d9a6ff'); X.toast(pw.name + ' is scared of the ' + G.name + ': its light does nothing. ' + X.KINDS[G.weak].label + ' light is strongest.', 2600); X.growlAt(at, true); chips(); return true; }
  g.hp -= dmg; g.stun = Math.max(g.stun, dmg >= 3 ? 0.9 : 0.35); X.sfx('hit');
  if (dmg >= 3) X.floatText(at, 'Weak to ' + X.KINDS[weak].label + '!');
  if (g.hp <= 0) { kill(g); X.floatText(at, g.kind === 'boss' ? 'The Gloom Mother falls!' : 'Gone!'); X.sfx('pop'); X.burst(at, 20, 'star', { v: 0.14, up: 0.08, color: col }); }
  chips(); hud(true); return true;
}
/* A shape drawn: a burst of light from the Glimmerkin at the nest. Known tricks make a bigger one. */
export function burst(k) {
  if (!F.on) return false;
  if (F.burstCD > 0) { X.toast('Still glowing from the last burst: ' + Math.ceil(F.burstCD) + ' s.', 1400); return true; }
  const known = (X.S().pet.tricks[k] || 0) >= 5, r = known ? 0.9 : 0.6;
  F.burstCD = known ? 10 : 14; X.A.trick = { k, t: 0, good: true, dur: 1 };
  X.burst(toWorld(X.A.off.clone().add(V(0, 0.06, 0))), known ? 50 : 26, 'star', { v: known ? 0.4 : 0.25, up: 0.05, g: 0, life: 1 }); X.sfx('grow');
  let n = 0; for (const g of F.glooms) if (!g.dead && Math.hypot(g.p.x, g.p.z) < r) { g.hp -= g.kind === 'boss' ? 1 : 2; g.stun = 3; n++; if (g.hp <= 0) kill(g); }
  X.floatText(X.head(), n ? 'Glimmer burst! ' + n + ' stunned' : 'Glimmer burst!');
  hud(true); return true;
}

/* ---------- each frame ---------- */
export function tickGloomfall(dt) {
  if (!F.on) return;
  F.t += dt; F.burstCD = Math.max(0, F.burstCD - dt);
  for (const l of X.S().littles) if ((F.charge[l.id] ?? CHARGE) < CHARGE) F.charge[l.id] = Math.min(CHARGE, (F.charge[l.id] || 0) + dt / RECHARGE);
  for (const r of F.rifts) {
    r.open = Math.min(1, r.open + dt * 0.5); const u = r.m.userData;
    r.m.scale.setScalar(Math.max(0.001, Math.min(1, r.open * 1.6) * (1 + Math.sin(X.T() * 3) * 0.04)));
    u.cracks.forEach((c, i) => c.geometry.setDrawRange(0, Math.floor(Math.min(1, Math.max(0, r.open * 1.4 - i * 0.04)) * 7)));
    u.s.material.opacity = 0.35 + Math.sin(X.T() * 5 + r.a) * 0.15; u.rim.material.opacity = 0.75 + Math.sin(X.T() * 7 + r.a) * 0.2;
  }
  if (F.phase === 'rest' && F.t >= 0) F.phase = 'wave';
  if (F.phase === 'wave') {
    if (F.queue.length && (F.spawnT -= dt) <= 0) { F.spawnT = Math.max(1.8, 4 - F.wave * 0.6) * rand(0.7, 1.3); spawn(F.queue.shift()); }
    for (const g of F.glooms) { g.born += dt; moveGloom(g, dt); if (!F.on) return; }
    F.glooms = F.glooms.filter(g => !g.dead || g.m.parent);
    // orbs drift at your face; pop them before they reach you
    const cam = camLocal();
    for (const o of F.orbs.slice()) {
      const d = cam.clone().sub(o.p), dist = d.length(); o.p.addScaledVector(d.normalize(), Math.min(dist, o.v * dt)); o.p.y += Math.sin(X.T() * 6 + o.wob) * 0.002; o.m.position.copy(o.p);
      if (dist < 0.14) { X.world.remove(o.m); F.orbs.splice(F.orbs.indexOf(o), 1); hurtYou('A dark orb hit you!'); if (!F.on) return; }
    }
    if (!F.queue.length && F.glooms.every(g => g.dead)) { for (const o of F.orbs) X.world.remove(o.m); F.orbs = []; if (F.wave >= F.waves) { win(); return; } nextWave(6); }
    // whispers from the ones you can't see
    if (Math.random() < dt * 0.5) { const off = F.glooms.filter(g => !g.dead && !seen(g)); if (off.length) X.growlAt(toWorld(off[(Math.random() * off.length) | 0].p), true); }
  }
  // how close the danger is: darkens the screen's edges and quickens the heartbeat
  const cam = camLocal(); let near = 9;
  for (const g of F.glooms) if (!g.dead) near = Math.min(near, Math.hypot(g.p.x - cam.x, g.p.z - cam.z) - (g.kind === 'hunter' ? 0.4 : 0));
  for (const o of F.orbs) near = Math.min(near, o.p.distanceTo(cam));
  F.threat += (Math.max(0, Math.min(1, (2.6 - near) / 2.2)) - F.threat) * Math.min(1, dt * 3);
  if ((F.beatT -= dt) <= 0) { F.beatT = 1.15 - F.threat * 0.7; if (F.threat > 0.15) heartbeat(); }
  F.hitT = Math.max(0, F.hitT - dt * 1.5);
  $('#gf-dark').style.opacity = String(0.35 + F.threat * 0.55 + Math.sin(X.T() * 8) * 0.03 * F.threat);
  $('#gf-hit').style.opacity = String(Math.min(1, F.hitT));
  for (const b of F.beams.slice()) { b.t += dt; b.m.material.opacity = Math.max(0, 1 - b.t / 0.25); if (b.t > 0.25) { X.scene.remove(b.m); b.m.geometry.dispose(); F.beams.splice(F.beams.indexOf(b), 1); } }
  // the Glimmerkin and littles stay home, huddled and shivering, looking out at the dark
  if (F.threat > 0.3) X.A.wiggle = Math.max(X.A.wiggle, 0.15);
  chipsTick(); hud();
}
/* For the arrow at the screen's edge: the most dangerous gloom (a hunter first, then the closest to you). */
export function threat() {
  const cam = camLocal(), live = F.glooms.filter(g => !g.dead && g.born > 0.6); if (!live.length) return F.orbs.length ? toWorld(F.orbs[0].p) : null;
  live.sort((a, b) => (a.kind === 'hunter' ? -1 : 0) - (b.kind === 'hunter' ? -1 : 0) || Math.hypot(a.p.x - cam.x, a.p.z - cam.z) - Math.hypot(b.p.x - cam.x, b.p.z - cam.z));
  return toWorld(live[0].p.clone().add(V(0, 0.05, 0)));
}

/* ---------- the HUD: wave, lives, and the lights to fire ---------- */
let hudKey = '';
function hud(force) {
  if (!F.on) { hudKey = ''; return; }
  const live = F.glooms.filter(g => !g.dead).length + F.queue.length, b = F.boss;
  const key = F.wave + '|' + F.lives + '|' + live + '|' + F.phase + '|' + Math.ceil(F.burstCD) + '|' + (b ? b.hp + b.weak : '');
  if (key === hudKey && !force) return; hudKey = key;
  $('#gf-top').innerHTML = '<b>Gloomfall · wave ' + F.wave + ' of ' + F.waves + '</b><span class="lives">' + '♥'.repeat(Math.max(0, F.lives)) + '<i>' + '♥'.repeat(Math.max(0, LIVES - F.lives)) + '</i></span>' +
    (b ? '<small class="boss" style="--h:' + X.EL_HUE[b.weak] + '">Gloom Mother ' + Math.ceil(b.hp) + '/' + b.max + ' · weak to ' + X.KINDS[b.weak].label + ' now</small>' : '') +
    '<small>' + (F.phase === 'rest' ? 'Listen… they\'re coming' : live + ' gloom' + (live === 1 ? '' : 's') + ' left') + (F.burstCD > 0 ? ' · burst in ' + Math.ceil(F.burstCD) + ' s' : ' · draw a shape to burst') + '</small>';
}
function chips() {
  const S = X.S(), box = $('#gf-lits');
  box.innerHTML = '<button class="lit' + (F.sel === 'glimmer' ? ' held' : '') + '" data-id="glimmer" style="--h:50"><b>' + X.esc(S.pet.name) + '</b><i>White light</i><u style="width:100%"></u></button>' +
    S.littles.map(l => '<button class="lit' + (F.sel === l.id ? ' held' : '') + '" data-id="' + l.id + '" style="--h:' + X.EL_HUE[l.kind] + '"><b>' + X.esc(l.name) + '</b><i>' + X.KINDS[l.kind].label + (l.kind2 ? ' + ' + X.KINDS[l.kind2].label : '') + '</i><u></u></button>').join('');
  chipsTick();
}
function chipsTick() { for (const b of document.querySelectorAll('#gf-lits .lit')) { const id = b.dataset.id; if (id === 'glimmer') continue; const c = F.charge[id] ?? CHARGE, u = b.querySelector('u'); if (u) u.style.width = (c / CHARGE * 100) + '%'; b.classList.toggle('out', c < 1); } }
export function pickLittle(id) { F.sel = id; chips(); X.sfx('pop'); }
