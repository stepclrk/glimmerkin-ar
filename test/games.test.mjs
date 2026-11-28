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
await page.click('#sheet.on button[data-do="gloom"]'); await page.waitForTimeout(500);
let g = await E(() => window.__glim.gf());
check(g.on && g.rifts >= 1, 'Gloomfall opens ' + g.rifts + ' rift(s) in the wall');
check(await page.isVisible('#gf-top') && (await page.locator('#gf-lits .lit').count()) === (await E(() => window.__glim.S.littles.length)), 'the HUD shows the wave, the nest\'s lights and every little');
check(await page.isHidden('#berry'), 'the berry button is out of the way');
await E(() => window.__glim.gfSkip(3)); await page.waitForTimeout(1500);
g = await E(() => window.__glim.gf());
check(g.phase === 'wave' && g.glooms.length >= 1, 'a gloom crawls out (' + g.glooms.length + ')');
await page.screenshot({ path: SHOTS + '/games-2-gloomfall.png' });

// a drawn shape: a burst of light from the Glimmerkin
const circle = Array.from({ length: 41 }, (_, i) => [200 + Math.cos(i / 40 * Math.PI * 2) * 60, 330 + Math.sin(i / 40 * Math.PI * 2) * 60]);
await page.mouse.move(...circle[0]); await page.mouse.down(); for (const [x, y] of circle.slice(1)) await page.mouse.move(x, y, { steps: 2 }); await page.mouse.up();
await page.waitForTimeout(200);
check(/burst/i.test(await page.textContent('#gf-top')), 'drawing a shape bursts, then waits to recharge (' + (await page.textContent('#gf-top')) + ')');

// play it out: tap each gloom as it comes; littles fly at them
let sent = 0, beatenWave = 0, t0 = Date.now();
while (Date.now() - t0 < 150000) {
  g = await E(() => window.__glim.gf()); if (!g.on) break;
  if (g.phase === 'rest') { await E(() => window.__glim.gfSkip(6)); await page.waitForTimeout(200); continue; }
  const v = g.glooms.find(z => z.front && z.x > 10 && z.x < 390 && z.y > 190 && z.y < 700);
  if (v) { await page.mouse.click(v.x, v.y); sent++; }
  if (g.toSpawn > 0) await E(() => window.__glim.gfSkip(0));
  await page.waitForTimeout(350);
  if (g.wave > beatenWave) beatenWave = g.wave;
  if (sent === 3) await page.screenshot({ path: SHOTS + '/games-3-sortie.png' });
}
const st = await E(() => ({ s: window.__glim.gf(), dust: window.__glim.S.dust, wins: window.__glim.S.j.gloomfall, toast: document.querySelector('#toast').textContent }));
check(!st.s.on, 'Gloomfall ends (' + st.toast + ')');
check(beatenWave === 3 && st.wins === 1, 'all three waves are beaten and it counts as a win (' + beatenWave + ' waves, wins ' + st.wins + ')');
check(st.dust > 0, 'winning pays stardust (' + st.dust + ')');
check(await page.isVisible('#berry'), 'the nest HUD comes back');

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
