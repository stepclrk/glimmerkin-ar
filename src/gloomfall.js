/* Gloomfall: rifts tear open on the room's real walls (or in the floor, far off, when no wall has been seen), and
   glooms crawl out, down to the floor and across the room's real surfaces towards the nest. Tap a gloom to send a
   little flying across the room at it. As in the quests, each gloom is weak to one kind of little (one hit) and scares
   another (who will not go). Draw a shape and the Glimmerkin bursts with light, stunning the glooms near it. Glooms
   that reach the nest steal its light; lose all five and they win. Three waves, then the rifts seal.
   Positions are in the nest's frame (the `world` group), as in src/room.js. */
import * as THREE from 'three';
import { routeTo, nearestCell, goTo, stop as stopRoam, roam } from './roam.js';

let X = null;
const F = { on: false, phase: null, wave: 0, waves: 3, t: 0, rifts: [], glooms: [], toSpawn: 0, spawnT: 0, light: 5, pick: null, burstCD: 0, petT: 0, seen: new Set(), used: new Set(), stats: { beaten: 0 } };
export const fall = F;
export const fighting = () => F.on;
export function initGloomfall(ctx) { X = ctx; }
const $ = s => document.querySelector(s);
const rand = (a, b) => a + Math.random() * (b - a);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/* ---------- meshes ---------- */
let glowTex = null;
function glow() {
  if (glowTex) return glowTex; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); glowTex = new THREE.CanvasTexture(c); return glowTex;
}
function sprite(color, size, opacity) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(size); s.raycast = () => { }; return s; }
function riftMesh(n) {
  const g = new THREE.Group(), pts = [];
  for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2, r = (i % 2 ? 0.05 : 0.11) * (0.8 + Math.random() * 0.4); pts.push(new THREE.Vector2(Math.cos(a) * r * 0.7, Math.sin(a) * r * 1.3)); }
  const crack = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)), new THREE.MeshBasicMaterial({ color: 0x1a0630, side: THREE.DoubleSide }));
  const rim = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts.map(p => p.clone().multiplyScalar(1.18)))), new THREE.MeshBasicMaterial({ color: 0xb057ff, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
  rim.position.z = -0.002; g.add(rim, crack); const s = sprite(0xa040ff, 0.45, 0.55); s.position.z = 0.02; g.add(s); g.userData = { rim, s };
  g.lookAt(n); g.scale.setScalar(0.001); return g;
}
function gloomMesh(gi, big) {
  const G = X.GLOOMS[gi], col = new THREE.Color().setHSL(G.hue / 360, 0.55, 0.32), g = new THREE.Group(), s = big ? 0.075 : 0.05;
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshToonMaterial({ color: col, emissive: new THREE.Color().setHSL(G.hue / 360, 0.8, 0.18) }));
  body.scale.set(s, s * 1.15, s); body.position.y = s; g.add(body);
  for (let i = 0; i < 5; i++) { const t = new THREE.Mesh(new THREE.ConeGeometry(s * 0.28, s * 0.5, 6), body.material); const a = i / 5 * Math.PI * 2; t.position.set(Math.cos(a) * s * 0.7, s * 0.25, Math.sin(a) * s * 0.7); t.rotation.x = Math.PI; g.add(t); }
  for (const sd of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff1a8 })); e.scale.set(s * 0.18, s * 0.26, s * 0.1); e.position.set(sd * s * 0.38, s * 1.25, s * 0.88); g.add(e); }
  const aura = sprite(new THREE.Color().setHSL(G.hue / 360, 0.9, 0.5), s * 4, 0.35); aura.position.y = s; g.add(aura);
  g.userData = { body, aura, s }; return g;
}

/* ---------- start, waves, end ---------- */
export function startGloomfall() {
  if (F.on) return false;
  const R = X.room, S = X.S(), p = S.pet;
  if (p.asleep) { X.toast(p.name + ' is asleep. Wake it first.'); return false; }
  // rifts: wall points well away from the nest, spread around it; else far edges of the floor
  const cands = R.walls.filter(w => Math.hypot(w.p.x, w.p.z) > 0.8 && R.surfs.some(s => s.cells.size > 3 && s.y + s.shift.y < w.p.y - 0.05));
  const rifts = [];
  for (const w of cands.sort(() => Math.random() - 0.5)) { const a = Math.atan2(w.p.x, w.p.z); if (rifts.every(r => Math.abs(Math.atan2(Math.sin(a - r.a), Math.cos(a - r.a))) > 0.9)) rifts.push({ p: w.p.clone().addScaledVector(w.n, 0.01), n: w.n.clone(), a, wall: true }); if (rifts.length >= 2) break; }
  if (rifts.length < 2) {
    const far = R.allCells().filter(q => q.s.kind !== 'nest' && Math.hypot(q.p.x, q.p.z) > 0.9 && R.edge(q.s, q.c)).sort(() => Math.random() - 0.5);
    for (const q of far) { const a = Math.atan2(q.p.x, q.p.z); if (rifts.every(r => Math.abs(Math.atan2(Math.sin(a - r.a), Math.cos(a - r.a))) > 0.9)) rifts.push({ p: q.p.clone().add(V(0, 0.003, 0)), n: V(0, 1, 0), a, wall: false }); if (rifts.length >= 2) break; }
  }
  if (!rifts.length) { X.toast('Look slowly around the room first: the floor, the walls. The glooms need somewhere to come from.', 3600); return false; }
  F.on = true; F.wave = 0; F.light = 5; F.glooms = []; F.pick = null; F.burstCD = 0; F.used.clear(); F.stats.beaten = 0; F.t = 0;
  F.rifts = rifts.map(r => { const m = riftMesh(r.n); m.position.copy(r.p); X.world.add(m); return Object.assign(r, { m, open: 0 }); });
  stopRoam(); lits(); hud();
  X.sfx('gate'); X.toast('The walls are cracking! Glooms are coming for the nest. Tap a gloom to send a little at it. Draw a shape and ' + p.name + ' bursts with light.', 5200);
  for (const r of F.rifts) X.growlAt(X.world.localToWorld(r.p.clone()));
  nextWave(2.5);
  return true;
}
function nextWave(delay) {
  F.wave++; F.phase = 'rest'; F.t = -delay; F.toSpawn = 3 + F.wave * 2; F.spawnT = 0;
  if (F.wave > 1) { F.light = Math.min(5, F.light + 1); X.toast('Wave ' + F.wave + ' of ' + F.waves + '. The nest glows a little brighter.', 2600); }
  hud();
}
function win() {
  const S = X.S(), p = S.pet, dust = 15 + F.light * 5;
  S.dust += dust; p.joy = Math.min(100, p.joy + 15); S.j.gloomfall = (S.j.gloomfall || 0) + 1;
  for (const id of F.used) { const l = S.littles.find(z => z.id === id); if (l) l.xp = (l.xp || 0) + 1; }
  X.gainXp(2); X.sfx('win'); X.setMood('happy', 3); X.A.trick = { k: 'spin', t: 0, good: true, dur: 1.4 };
  for (const r of F.rifts) X.burst(X.world.localToWorld(r.p.clone()), 30, 'star', { v: 0.15, up: 0.1 });
  X.toast('The rifts seal shut! ' + F.stats.beaten + ' glooms chased off, ' + F.light + ' of 5 lights kept. +' + dust + ' stardust, and every little who fought grew stronger.', 5200);
  end();
}
function lose() {
  const S = X.S(); S.pet.joy = Math.max(0, S.pet.joy - 10);
  X.sfx('miss'); X.setMood('sad', 3);
  X.toast('The glooms put out the nest\'s light and slip back through the rifts, giggling. Match each gloom with the kind it is weak to, and try again.', 5200);
  end();
}
export function endGloomfall() { if (F.on) { X.toast('The glooms slink back into the walls.', 2200); end(); } }
function end() {
  for (const g of F.glooms) X.world.remove(g.m);
  for (const r of F.rifts) { const m = r.m; X.anim(0.6, u => m.scale.setScalar(Math.max(0.001, 1 - u))).then(() => X.world.remove(m)); }
  for (const f of X.LC()) if (f.sortie) { f.sortie = null; }
  F.glooms = []; F.rifts = []; F.on = false; F.phase = null; X.save(); X.hud(); hud();
}

/* ---------- glooms ---------- */
function spawn() {
  const r = F.rifts[(Math.random() * F.rifts.length) | 0], R = X.room;
  const big = F.wave >= 3 && Math.random() < 0.3, gi = (Math.random() * X.GLOOMS.length) | 0;
  const m = gloomMesh(gi, big), start = r.p.clone().addScaledVector(r.n, 0.04); if (r.wall) start.y -= 0.04;
  m.position.copy(start); X.world.add(m);
  const g = { gi, m, p: start, hp: big ? 4 : 2, max: big ? 4 : 2, big, plan: [], step: null, stun: 0, surf: null, wob: Math.random() * 6, dead: false };
  // down from the wall to the surface below, then across the room to the nest
  const under = R.under(start.x, start.z, start.y, 3), land = under ? V(start.x, under.y, start.z) : null;
  let s0 = under ? under.s : null;
  if (!land) { const ns = nearest(start); if (!ns) { X.world.remove(m); return; } s0 = ns.s; g.plan.push({ k: 'hop', to: ns.p }); }
  else if (r.wall) g.plan.push({ k: 'hop', to: land.clone().addScaledVector(r.n, 0.08) });
  const nest = R.surfs.find(s => s.kind === 'nest');
  if (nest && s0 !== nest) { const route = routeTo(s0, nest); if (route) for (const b of route) { g.plan.push({ k: 'walk', to: b.from }); g.plan.push({ k: 'hop', to: b.to }); } else g.plan.push({ k: 'hop', to: nearestCell(nest, start) }); }
  g.plan.push({ k: 'walk', to: V(rand(-0.03, 0.03), nest ? nest.y + nest.shift.y : 0, rand(-0.03, 0.03)), last: true });
  F.glooms.push(g);
  X.growlAt(X.world.localToWorld(start.clone()));
  if (!F.seen.has(gi)) { F.seen.add(gi); const G = X.GLOOMS[gi]; X.toast('A ' + G.name + '! Weak to ' + X.KINDS[G.weak].label + ' littles. ' + X.KINDS[G.scares].label + ' littles are scared of it.', 3600); }
}
function nearest(p) { let best = null, bd = 1e9; for (const s of X.room.surfs) { const q = nearestCell(s, p); if (q && q.distanceTo(p) < bd) { bd = q.distanceTo(p); best = { s, p: q }; } } return best; }
function hurt(g, n, el) {
  if (g.dead) return;
  g.hp -= n; const at = X.world.localToWorld(g.p.clone().add(V(0, g.m.userData.s, 0)));
  X.burst(at, 10 + n * 6, 'star', { v: 0.1, up: 0.08, color: el ? new THREE.Color().setHSL(X.EL_HUE[el] / 360, 0.9, 0.65).getHex() : 0xffe27a }); X.sfx('hit');
  g.stun = Math.max(g.stun, 0.6);
  if (g.hp <= 0) {
    g.dead = true; F.stats.beaten++; X.floatText(at, n >= 2 && el ? 'Super!' : 'Gone!'); X.sfx('pop');
    const m = g.m; X.anim(0.4, u => { m.scale.setScalar(Math.max(0.001, 1 + u * 0.5 - u * u * 1.5)); m.position.y += 0.002; }).then(() => X.world.remove(m));
  }
}
function moveGloom(g, dt) {
  if (g.dead) return;
  if (g.stun > 0) { g.stun -= dt; g.m.rotation.z = Math.sin(X.T() * 30) * 0.2; return; } g.m.rotation.z = 0;
  if (!g.step && g.plan.length) { g.step = g.plan.shift(); g.step.t = 0; g.step.from = g.p.clone(); }
  const st = g.step; if (!st) return;
  st.t += dt;
  if (st.k === 'walk') {
    const d = st.to.clone().sub(g.p), dist = Math.hypot(d.x, d.z), sp = (0.07 + F.wave * 0.012) * (g.big ? 0.75 : 1);
    if (dist > 0.005) { const k = Math.min(1, sp * dt / dist); g.p.x += d.x * k; g.p.z += d.z * k; g.p.y += (st.to.y - g.p.y) * Math.min(1, dt * 8); g.m.rotation.y = Math.atan2(d.x, d.z); }
    else { g.step = null; if (st.last) reachNest(g); }
  } else if (st.k === 'hop') {
    const dur = 0.5 + st.from.distanceTo(st.to) * 0.5, u = Math.min(1, st.t / dur);
    g.p.lerpVectors(st.from, st.to, u); g.p.y += Math.max(0.05, st.to.y - st.from.y + 0.08) * 4 * u * (1 - u);
    if (u >= 1) g.step = null;
  }
  g.m.position.copy(g.p); const s = g.m.userData.s; g.m.userData.body.scale.set(s * (1 + Math.sin(X.T() * 6 + g.wob) * 0.08), s * 1.15 * (1 - Math.sin(X.T() * 6 + g.wob) * 0.08), s);
}
function reachNest(g) {
  g.dead = true; F.light--; X.world.remove(g.m); X.sfx('miss'); X.setMood('sad', 1.5);
  X.burst(X.world.localToWorld(V(0, 0.05, 0)), 12, 'dot', { v: 0.08, up: 0.06, color: 0x6a2a8a });
  X.floatText(X.world.localToWorld(V(0, 0.12, 0)), 'A light goes out!', '#ff9ab8'); hud();
  if (F.light <= 0) lose();
}

/* ---------- littles out on a job ---------- */
function bestLittle(g) {
  const G = X.GLOOMS[g.gi], LC = X.LC().filter(f => !f.sortie && !(f.cool > X.T()));
  const kinds = f => [f.l.kind, f.l.kind2].filter(Boolean);
  if (F.pick) { const f = LC.find(z => z.l.id === F.pick); if (f) return f; }
  const brave = LC.filter(f => f.l.kind !== G.scares);
  return brave.find(f => kinds(f).includes(G.weak)) || brave[0] || null;
}
function send(f, g) {
  const G = X.GLOOMS[g.gi], kinds = [f.l.kind, f.l.kind2].filter(Boolean);
  if (f.l.kind === G.scares) { X.toast(f.l.name + ' is too scared of the ' + G.name + ' to go near it. Pick another little.', 2600); X.sfx('no'); f.mood = 'sad'; f.moodT = 1.2; return; }
  const strong = kinds.includes(G.weak), el = strong ? G.weak : f.l.kind, home = f.off.clone();
  F.used.add(f.l.id); X.sfx('skill'); let t = 0, hit = false, from = f.off.clone();
  f.sortie = (dt, o) => {
    t += dt; const target = hit ? home : g.p.clone().add(V(0, 0.03, 0)), d = from.distanceTo(target), dur = Math.max(0.35, d / 1.6), u = Math.min(1, t / dur);
    f.off.lerpVectors(from, target, u); f.off.y += Math.max(0.12, d * 0.35) * 4 * u * (1 - u);
    o.mood = 'happy'; o.spin = hit ? 0 : u * Math.PI * 4;
    if (Math.random() < dt * 40) X.burst(X.world.localToWorld(f.off.clone()).add(V(0, 0.02, 0)), 1, 'star', { v: 0.01, up: 0.0, g: 0, life: 0.4, size: 0.009, color: new THREE.Color().setHSL(X.EL_HUE[el] / 360, 0.9, 0.65).getHex() });
    if (u >= 1) {
      if (!hit) { hit = true; t = 0; from = f.off.clone(); if (!g.dead) hurt(g, strong ? 2 : 1, el); if (strong && !g.dead) X.floatText(X.world.localToWorld(g.p.clone()), 'Weak to ' + X.KINDS[el].label + '!'); }
      else { f.off.copy(home); f.sortie = null; f.cool = X.T() + 1.4; lits(); }
    }
  };
  lits();
}
/* The Glimmerkin itself: runs at the gloom closest to the nest and pounces on it now and then. */
function petTick(dt) {
  const A = X.A, live = F.glooms.filter(g => !g.dead); if (!live.length) return;
  live.sort((a, b) => Math.hypot(a.p.x, a.p.z) - Math.hypot(b.p.x, b.p.z)); const g = live[0];
  const d = A.off.distanceTo(g.p);
  if ((F.petT -= dt) <= 0) {
    F.petT = 1.2;
    if (d < 0.14) { hurt(g, 1, null); X.A.trick = { k: 'leap', t: 0, good: true, dur: 0.6 }; F.petT = 2.4; }
    else if (!roam.step) { const s = X.room.on(g.p) || nearest(g.p)?.s; if (s) goTo(s, g.p.clone(), { run: true }); }
  }
}
/* A shape drawn: a burst of light from the Glimmerkin. Known tricks make a bigger one. */
export function burst(k) {
  if (!F.on) return false;
  if (F.burstCD > 0) { X.toast('Still glowing from the last burst: ' + Math.ceil(F.burstCD) + ' s.', 1400); return true; }
  const known = (X.S().pet.tricks[k] || 0) >= 5, r = known ? 0.75 : 0.45, A = X.A;
  F.burstCD = known ? 7 : 9; X.A.trick = { k, t: 0, good: true, dur: 1 };
  X.burst(X.world.localToWorld(A.off.clone().add(V(0, 0.06, 0))), known ? 40 : 22, 'star', { v: known ? 0.35 : 0.22, up: 0.05, g: 0, life: 0.9 }); X.sfx('grow');
  let n = 0; for (const g of F.glooms) if (!g.dead && g.p.distanceTo(A.off) < r) { hurt(g, 1, null); g.stun = 3; n++; }
  X.floatText(X.head(), n ? 'Glimmer burst! ' + n + ' stunned' : 'Glimmer burst!');
  return true;
}

/* ---------- taps ---------- */
export function tap(x, y) {
  if (!F.on) return false;
  const live = F.glooms.filter(g => !g.dead), h = X.rayAt(x, y).intersectObjects(live.map(g => g.m), true);
  let g = h.length ? live.find(z => { let o = h[0].object; while (o) { if (o === z.m) return true; o = o.parent; } return false; }) : null;
  if (!g) { // a near miss on screen still counts, within 40 px
    let bd = 40; for (const z of live) { const s = X.toScreen(X.world.localToWorld(z.p.clone().add(V(0, z.m.userData.s, 0)))); const d = Math.hypot(s.x - x, s.y - y); if (s.front && d < bd) { bd = d; g = z; } }
  }
  if (!g) return false;
  const f = bestLittle(g);
  if (f) send(f, g);
  else if (!X.LC().length) { const s = X.room.on(g.p) || nearest(g.p)?.s; if (s) goTo(s, g.p.clone(), { run: true }); X.toast(X.S().pet.name + ' charges at it.', 1200); }
  else { X.toast('Every little is busy. A moment!', 1200); X.sfx('no'); }
  return true;
}

/* ---------- each frame ---------- */
export function tickGloomfall(dt) {
  if (!F.on) return;
  F.t += dt; F.burstCD = Math.max(0, F.burstCD - dt);
  for (const r of F.rifts) { r.open = Math.min(1, r.open + dt * 0.8); r.m.scale.setScalar(Math.max(0.001, r.open * (1 + Math.sin(X.T() * 3) * 0.04))); r.m.userData.s.material.opacity = 0.4 + Math.sin(X.T() * 5) * 0.15; }
  if (F.phase === 'rest' && F.t >= 0) F.phase = 'wave';
  if (F.phase === 'wave') {
    if (F.toSpawn > 0 && (F.spawnT -= dt) <= 0) { F.spawnT = Math.max(1.6, 3.6 - F.wave * 0.6) * rand(0.7, 1.3); F.toSpawn--; spawn(); }
    if (!F.on) return;
    for (const g of F.glooms) moveGloom(g, dt);
    if (!F.on) return;
    F.glooms = F.glooms.filter(g => !g.dead || g.m.parent);
    if (F.toSpawn === 0 && F.glooms.every(g => g.dead)) { F.glooms.forEach(g => X.world.remove(g.m)); F.glooms = []; if (F.wave >= F.waves) { win(); return; } nextWave(5); }
    petTick(dt);
    // the ones you can't see chitter, from where they are
    if (Math.random() < dt * 0.4) { const off = F.glooms.filter(g => !g.dead && !X.toScreen(X.world.localToWorld(g.p.clone())).front); if (off.length) X.growlAt(X.world.localToWorld(off[0].p.clone()), true); }
  }
  hud();
}
/* For the arrow at the screen's edge: the live gloom nearest the nest. */
export function threat() { const live = F.glooms.filter(g => !g.dead); if (!live.length) return null; live.sort((a, b) => Math.hypot(a.p.x, a.p.z) - Math.hypot(b.p.x, b.p.z)); return X.world.localToWorld(live[0].p.clone().add(V(0, 0.05, 0))); }

/* ---------- the HUD: wave, the nest's lights, and the littles ---------- */
let hudKey = '';
function hud() {
  const el = $('#gf'); el.classList.toggle('on', F.on); document.body.classList.toggle('fighting', F.on);
  if (!F.on) { hudKey = ''; return; }
  const live = F.glooms.filter(g => !g.dead).length + F.toSpawn;
  const key = F.wave + '|' + F.light + '|' + live + '|' + F.phase + '|' + Math.ceil(F.burstCD);
  if (key === hudKey) return; hudKey = key;
  $('#gf-top').innerHTML = '<b>Gloomfall · wave ' + F.wave + ' of ' + F.waves + '</b><span class="lights">' + '●'.repeat(F.light) + '<i>' + '●'.repeat(5 - F.light) + '</i></span><small>' + (F.phase === 'rest' ? 'Get ready…' : live + ' gloom' + (live === 1 ? '' : 's') + ' left') + (F.burstCD > 0 ? ' · burst in ' + Math.ceil(F.burstCD) + ' s' : ' · draw a shape to burst') + '</small>';
}
function lits() {
  const box = $('#gf-lits'), LC = X.LC();
  box.innerHTML = LC.length ? LC.map(f => '<button class="lit' + (F.pick === f.l.id ? ' held' : '') + (f.sortie ? ' out' : '') + '" data-id="' + f.l.id + '" style="--h:' + X.EL_HUE[f.l.kind] + '"><b>' + X.esc(f.l.name) + '</b><i>' + X.KINDS[f.l.kind].label + (f.l.kind2 ? ' + ' + X.KINDS[f.l.kind2].label : '') + '</i></button>').join('')
    : '<p>No littles yet: ' + X.esc(X.S().pet.name) + ' fights alone. Hatch an egg for help.</p>';
}
export function pickLittle(id) { F.pick = F.pick === id ? null : id; lits(); }
