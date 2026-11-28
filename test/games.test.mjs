/* Browser test of the room games in the preview's pretend room: littles following the Glimmerkin, Gloomfall (rifts in
   the wall, glooms crawling to the nest, littles sent at them, the burst, winning), and Colour Feast (reading a colour,
   eating it, today's three colours). Prints ALL CHECKS PASSED or what failed.
   Run: python3 -m http.server 8765 (in the repo), then node test/games.test.mjs. BASE_URL, THREE_PATH and SHOTS_DIR as
   in test/preview.test.mjs. */
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const SHOTS = process.env.SHOTS_DIR || 'shots';
fs.mkdirSync(SHOTS, { recursive: true });
const fails = [], errors = [];
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) { fails.push(what); if (errors.length) console.log('     page errors so far: ' + errors.join(' | ')); } };

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 1 });
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
if (process.env.THREE_PATH) await page.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ path: process.env.THREE_PATH, contentType: 'application/javascript' }));
await page.route('https://fonts.**', r => r.abort());

await page.goto(BASE);
await page.waitForFunction(() => window.__glim, null, { timeout: 15000 });
await page.evaluate(() => { localStorage.clear(); });
await page.reload(); await page.waitForFunction(() => window.__glim, null, { timeout: 15000 });
await page.click('#start-preview'); await page.waitForTimeout(400);
const E = (f, a) => page.evaluate(f, a);
const pet = () => E(() => window.__glim.pet());
const idle = (ms) => page.waitForFunction(() => !window.__glim.pet().moving, null, { timeout: ms || 15000 });

// two more littles: a Tide and an Ember
await E(() => { window.__glim.addLittle('tide'); window.__glim.addLittle('ember'); window.__glim.setRoam(true); window.__glim.think(1e9); });
await page.waitForTimeout(500);

// the littles follow it down to the floor
const floor = (await E(() => window.__glim.room())).surfs.find(s => s.label === 'the floor');
await E(id => window.__glim.goSurf(id), floor.id); await idle(); await page.waitForTimeout(2500);
const lits = await E(() => window.__glim.littles());
check(lits.length >= 2 && lits.every(l => Math.abs(l.y - floor.y) < 0.05), 'the littles follow it down to the floor (' + lits.map(l => l.y.toFixed(2)).join(', ') + ')');
await page.screenshot({ path: SHOTS + '/games-1-follow.png' });
await E(() => window.__glim.goSurf(window.__glim.room().surfs.find(s => s.kind === 'nest').id)); await idle(); await page.waitForTimeout(1500);

// Gloomfall
await page.click('#play'); await page.waitForTimeout(400);
check(/Gloomfall/.test(await page.textContent('#sheet')) && /Colour Feast/.test(await page.textContent('#sheet')), 'the Play sheet offers Gloomfall and Colour Feast');
await page.click('#sheet.on button[data-do="gloom"]'); await page.waitForTimeout(600);
let g = await E(() => window.__glim.gf());
check(g.on && g.rifts.length >= 2 && g.rifts.every(r => r.wall), 'Gloomfall opens ' + g.rifts.length + ' rifts in the wall');
check(g.rifts.every(r => r.up[0] * r.n[0] + r.up[1] * r.n[1] + r.up[2] * r.n[2] > 0.99), 'each rift lies flat on the wall, facing out of it');
check(g.lives === 5 && /♥♥♥♥♥/.test(await page.textContent('#gf-top')), 'you have five lives');
check((await page.locator('#gf-lits .lit').count()) === (await E(() => window.__glim.S.littles.length)) + 1, 'the lights to fire: the Glimmerkin\'s and every little\'s');
check(await page.isHidden('#berry'), 'the berry button is out of the way');
check(Number(await page.$eval('#gf-dark', e => getComputedStyle(e).opacity)) > 0.2, 'the room goes dark at the edges');
const home0 = await pet();
await E(() => window.__glim.gfSkip(5)); await page.waitForTimeout(2500);
g = await E(() => window.__glim.gf());
check(g.phase === 'wave' && g.glooms.length >= 1, 'a gloom squeezes out of a rift (' + g.glooms.map(z => z.kind + ':' + z.step).join(', ') + ')');
await page.screenshot({ path: SHOTS + '/games-2-gloomfall.png' });
await page.waitForFunction(() => window.__glim.gf().glooms.some(z => z.py < -0.3), null, { timeout: 25000 }).catch(() => { });
g = await E(() => window.__glim.gf());
check(g.glooms.some(z => z.py < -0.3), 'it crawls down the wall to the floor (' + g.glooms.map(z => z.py.toFixed(2)).join(', ') + ')');
const home1 = await pet();
check(Math.hypot(home1.x, home1.z) < 0.35 && Math.abs(home1.y) < 0.03, 'the Glimmerkin stays home at the nest instead of running to the rifts');

// glooms fight back: a hunter leaps at you, and costs a life
await E(() => window.__glim.gfSpawnNow('hunter'));
let lost = false; const tl = Date.now();
while (Date.now() - tl < 120000 && !lost) { await page.waitForTimeout(500); g = await E(() => window.__glim.gf()); lost = g.lives < 5 || !g.on; }
check(lost && g.lives < 5, 'left alone, the glooms hurt you: ' + g.lives + ' lives left');
await E(() => window.__glim.gfGod(true));   // practice mode from here: the slow test browser keeps its lives
check((await E(() => window.__glim.gf())).on, 'the game goes on after a hit');

// a drawn shape: a burst of light from the Glimmerkin
const circle = Array.from({ length: 41 }, (_, i) => [200 + Math.cos(i / 40 * Math.PI * 2) * 50, 600 + Math.sin(i / 40 * Math.PI * 2) * 50]);   // over the empty front of the floor
await page.mouse.move(...circle[0]); await page.mouse.down(); for (const [x, y] of circle.slice(1)) await page.mouse.move(x, y, { steps: 2 }); await page.mouse.up();
await page.waitForTimeout(200);
check(/burst in/i.test(await page.textContent('#gf-top')), 'drawing a shape bursts, then waits to recharge');

// a spitter finds a spot and spits dark orbs at you
await E(() => window.__glim.gfSpawnNow('spitter'));
await page.waitForFunction(() => window.__glim.gf().orbs.length > 0 || !window.__glim.gf().on, null, { timeout: 90000 }).catch(() => { });
check((await E(() => window.__glim.gf())).orbs.length > 0, 'a spitter spits dark orbs at you');
await page.screenshot({ path: SHOTS + '/games-3a-orb.png' });

// pick a little's light, and fight it out: tap glooms and orbs as they come (practice mode keeps the lives, so the
// slow test browser can finish; the life lost above shows the danger is real)
await E(() => window.__glim.gfGod(true));
const lid = await E(() => window.__glim.S.littles[0].id);
await page.click('#gf-lits .lit[data-id="' + lid + '"]'); check((await E(() => window.__glim.gf())).sel === lid, 'tapping a little picks its light');
let shots = 0, waves = 0, sawBoss = false, sawOrb = false; const t0 = Date.now();
while (Date.now() - t0 < 240000) {
  g = await E(() => window.__glim.gf()); if (!g.on) break;
  waves = Math.max(waves, g.wave); sawBoss = sawBoss || g.boss; sawOrb = sawOrb || g.orbs.length > 0;
  if (g.phase === 'rest') { await E(() => window.__glim.gfSkip(7)); await page.waitForTimeout(200); continue; }
  const o = g.orbs.find(z => z.front && z.y > 190 && z.y < 700);
  const v = o || g.glooms.find(z => z.front && z.born > 0.7 && z.x > 10 && z.x < 390 && z.y > 190 && z.y < 700);
  if (v) { await page.mouse.click(v.x, v.y); shots++; if (shots % 4 === 0) { const ids = await E(() => ['glimmer'].concat(window.__glim.S.littles.map(l => l.id))); await page.click('#gf-lits .lit[data-id="' + ids[shots / 4 % ids.length] + '"]'); } }
  if (g.queue > 0) await E(() => window.__glim.gfSkip(0));
  if (shots === 6) await page.screenshot({ path: SHOTS + '/games-3-fight.png' });
  if (g.boss && !sawBoss) await page.screenshot({ path: SHOTS + '/games-3b-boss.png' });
  await page.waitForTimeout(250);
}
const st = await E(() => ({ s: window.__glim.gf(), dust: window.__glim.S.dust, wins: window.__glim.S.j.gloomfall, toast: document.querySelector('#toast').textContent }));
check(sawBoss, 'the last wave brings the Gloom Mother');
check(!st.s.on && waves === 3 && st.wins === 1, 'all three waves beaten: a win (' + st.toast + ')');
check(st.dust > 0, 'winning pays stardust (' + st.dust + ')');
check(await page.isVisible('#berry') && Number(await page.$eval('#gf-dark', e => getComputedStyle(e).opacity)) < 0.05, 'the lights come back and the nest HUD returns');

// Colour Feast
await page.waitForTimeout(2500);
await page.click('#play'); await page.waitForTimeout(400); await page.click('#sheet.on button[data-do="colour"]'); await page.waitForTimeout(800);
let c = await E(() => window.__glim.colour());
check(c.on && await page.isVisible('#cf-ring'), 'Colour Feast shows the ring');
check(!!c.label && c.label !== '…', 'it reads the colour under the ring from the screen (' + c.label + ')');
const want = c.day.want;
check(want.length === 3, 'it asks for three colours today (' + want.join(', ') + ')');
const RGB = { ember: [220, 40, 30], glow: [240, 200, 40], bloom: [60, 180, 70], tide: [40, 90, 220], gale: [240, 240, 245], stone: [120, 118, 122] };
const diet0 = await E(() => Object.assign({}, window.__glim.P.diet));
for (const el of want) {
  // a real camera would give these; the test holds the colour steady while the wisp flies
  await E(rgb => { window.__glim.colourHold(rgb); }, RGB[el]); await page.waitForTimeout(250);
  const cc = await E(() => window.__glim.colour()); check(cc.el === el, 'a ' + el + ' colour reads as ' + el + ' (' + cc.label + ')');
  await page.click('#cf-catch'); await page.waitForTimeout(150);
  check((await E(() => window.__glim.colour())).wisp, 'Eat it sends a wisp of ' + el + ' to it');
  if (el === want[0]) await page.screenshot({ path: SHOTS + '/games-4-colour.png' });
  await page.waitForFunction(() => !window.__glim.colour().wisp, null, { timeout: 8000 });
}
c = await E(() => ({ c: window.__glim.colour(), diet: window.__glim.P.diet, eggs: window.__glim.S.eggs.length, toast: document.querySelector('#toast').textContent }));
check(want.every(el => (c.diet[el] || 0) > (diet0[el] || 0)), 'each colour it eats counts towards its diet');
check(c.c.day.done && c.eggs >= 1, 'all three of today\'s colours: stardust and an egg (' + c.toast + ')');
await page.click('#cf-done'); await page.waitForTimeout(300);
check(await page.isHidden('#cf-ring') && await page.isVisible('#berry'), 'Done puts the nest HUD back');
check(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.join(' | ') : ''));

await browser.close();
console.log(fails.length ? '\n' + fails.length + ' CHECK(S) FAILED' : '\nALL CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
