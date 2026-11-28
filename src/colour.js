/* Colour Feast: the Glimmerkin eats the colours of real things. Point the phone at something (a green plant, a blue
   mug, a red jumper) and the ring in the middle reads its colour from the camera; tap Eat it and a wisp of that colour
   lifts off the thing and floats to the Glimmerkin, who gobbles it. Each colour is an element, and what it eats
   shapes how it looks, as berries do in the game. Every day asks for three colours, for stardust and an egg.
   In AR the colour comes from the camera (WebXR raw camera access); in the preview, from the pretend room on screen. */
import * as THREE from 'three';

let X = null;
const K = { on: false, rgb: [128, 128, 128], el: null, label: '', wisp: null, cool: 0 };
export const feast = K;
export const colouring = () => K.on;
export function initColour(ctx) { X = ctx; }
const $ = s => document.querySelector(s);

/* A colour to an element, by its hue, or grey and white for Stone and Gale. */
export function colourOf(r, g, b) {
  const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), v = mx, s = mx ? (mx - mn) / mx : 0;
  let h = 0; if (mx !== mn) { const d = mx - mn; h = mx === R ? ((G - B) / d + (G < B ? 6 : 0)) : mx === G ? (B - R) / d + 2 : (R - G) / d + 4; h *= 60; }
  if (v < 0.16) return { el: null, label: 'Too dark' };
  if (s < 0.2) return v > 0.62 ? { el: 'gale', label: 'Cloud white' } : { el: 'stone', label: 'Pebble grey' };
  if (h < 18 || h >= 345) return { el: 'ember', label: 'Ember red' };
  if (h < 42) return { el: 'ember', label: v < 0.5 ? 'Ember brown' : 'Ember orange' };
  if (h < 70) return { el: 'glow', label: 'Glow gold' };
  if (h < 152) return { el: 'bloom', label: 'Bloom green' };
  if (h < 186) return { el: 'gale', label: 'Gale teal' };
  if (h < 248) return { el: 'tide', label: 'Tide blue' };
  if (h < 300) return { el: 'stone', label: 'Stone violet' };
  return { el: 'bloom', label: 'Bloom pink' };
}

/* Today's three colours, the same all day. */
function today() {
  const S = X.S(), day = X.localDay();
  if (!S.colour || S.colour.day !== day) { const r = X.RNG((day * 2654435761) >>> 0 || 1), els = r.shuffle(X.ELS.slice()).slice(0, 3); S.colour = { day, want: els, got: [], done: false }; }
  return S.colour;
}
const NAME = { ember: 'Ember red', glow: 'Glow gold', bloom: 'Bloom green', gale: 'Gale white or teal', tide: 'Tide blue', stone: 'Stone grey or violet' };

export function startColour() {
  if (K.on) return true; const p = X.S().pet;
  if (p.asleep) { X.toast(p.name + ' is asleep. Wake it first.'); return false; }
  if (X.mode() === 'ar' && !X.camOK()) { X.toast('This phone won\'t share the camera\'s colours with the page, so Colour Feast can\'t see. It needs Chrome 107 or newer on an ARCore phone.', 5000); return false; }
  K.on = true; K.cool = 0; document.body.classList.add('colouring'); $('#cf').classList.add('on'); card();
  X.toast('Point the ring at something colourful, then tap Eat it. ' + p.name + ' tastes the colour, and what it eats changes how it looks.', 4400);
  return true;
}
export function stopColour() { if (!K.on) return; K.on = false; document.body.classList.remove('colouring'); $('#cf').classList.remove('on'); if (K.wisp) { X.scene.remove(K.wisp.g); K.wisp = null; } }

function card() {
  const c = today();
  $('#cf-card').innerHTML = '<b>Colour Feast</b><small>' + (c.done ? 'Today\'s colours all found. Eat any colour you like.' : 'Today, find something of each:') + '</small><div class="want">' + c.want.map(e => '<span class="' + (c.got.includes(e) ? 'got' : '') + '" style="--h:' + X.EL_HUE[e] + '">' + NAME[e] + '</span>').join('') + '</div>';
}
/* The colour under the ring, from the camera or the screen. */
export function sample(r, g, b) {
  if (!K.on) return; K.rgb = [r, g, b]; const c = colourOf(r, g, b); K.el = c.el; K.label = c.label;
  $('#cf-swatch').style.background = 'rgb(' + r + ',' + g + ',' + b + ')'; $('#cf-name').textContent = c.label;
  $('#cf-catch').disabled = !c.el || !!K.wisp;
}

/* Eat it: a wisp of the colour lifts off the thing under the ring and floats to the Glimmerkin. */
export function eatIt() {
  if (!K.on || K.wisp || !K.el) return false;
  const start = X.ringPoint(), el = K.el, rgb = K.rgb.slice(), col = new THREE.Color(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
  const g = new THREE.Group(), core = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 10), new THREE.MeshBasicMaterial({ color: col }));
  const halo = X.glowSprite(col, 0.09, 0.9); g.add(core, halo); g.position.copy(start); X.scene.add(g);
  K.wisp = { g, t: 0, from: start.clone(), el, label: K.label, col }; $('#cf-catch').disabled = true; X.sfx('toss');
  X.burst(start, 10, 'dot', { v: 0.04, up: 0.03, g: 0, life: 0.7, size: 0.01, color: col.getHex() });
  return true;
}
export function tickColour(dt) {
  if (!K.on) return;
  const w = K.wisp; if (!w) return;
  w.t += dt; const mouth = X.head(), dur = Math.max(0.9, w.from.distanceTo(mouth) * 0.9), u = Math.min(1, w.t / dur), e = u * u * (3 - 2 * u);
  const mid = w.from.clone().lerp(mouth, 0.5).add(new THREE.Vector3(0, 0.25, 0));
  w.g.position.copy(w.from).multiplyScalar((1 - e) * (1 - e)).addScaledVector(mid, 2 * (1 - e) * e).addScaledVector(mouth, e * e);
  w.g.scale.setScalar(1 + Math.sin(w.t * 12) * 0.12);
  if (Math.random() < dt * 30) X.burst(w.g.position, 1, 'dot', { v: 0.01, up: 0, g: 0, life: 0.5, size: 0.007, color: w.col.getHex() });
  if (u > 0.75 && !w.open) { w.open = true; X.A.trick = { k: 'leap', t: 0, good: true, dur: 0.5 }; }
  if (u >= 1) { X.scene.remove(w.g); K.wisp = null; ate(w); }
}
function ate(w) {
  X.taste(w.el); X.setMood('eat', 1.2); X.sfx('munch'); X.floatText(X.head(), w.label + '!');
  const c = today(), S = X.S();
  if (!c.done && c.want.includes(w.el) && !c.got.includes(w.el)) {
    c.got.push(w.el); X.sfx('shard');
    if (c.got.length >= c.want.length) {
      c.done = true; S.dust += 20; let egg = '';
      if (S.littles.length + S.eggs.length < X.NEST_ROOM) { S.eggs.push({ hue: X.EL_HUE[w.el], seed: (Math.random() * 2147483646) | 0, warm: 0, twin: Math.random() < 0.15 }); X.rebuild(); egg = ' A new egg appears in the nest.'; }
      X.toast('All three of today\'s colours! +20 stardust.' + egg, 4200); X.sfx('win');
    } else X.toast(NAME[w.el].split(' ')[0] + ' found: ' + c.got.length + ' of 3 of today\'s colours.', 2400);
  }
  X.save(); X.hud(); card(); sample(...K.rgb);
}
