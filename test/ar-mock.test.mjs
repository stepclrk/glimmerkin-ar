/* Browser test of the AR code paths, with a pretend WebXR phone: navigator.xr gives a session like Chrome on Android
   (no WebXR layers, depth-sensing and camera-access granted), hit tests against a pretend room (a floor, a table, a
   wall), depth images, anchors and a camera image. It starts AR, checks frames keep coming (no freeze), places the
   nest, looks around the room, and plays a little: roaming, Gloomfall and Colour Feast, in "AR".
   Run: python3 -m http.server 8765 (in the repo), then node test/ar-mock.test.mjs. BASE_URL, THREE_PATH and SHOTS_DIR
   as in test/preview.test.mjs. NO_SHIM=1 turns off the depth-sensing fix, to show the freeze it prevents. */
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8765/';
const SHOTS = process.env.SHOTS_DIR || 'shots';
fs.mkdirSync(SHOTS, { recursive: true });
const fails = [], errors = [];
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) { fails.push(what); if (errors.length) console.log('     page errors so far: ' + errors.slice(0, 3).join(' | ')); } };

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 1 });
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error' && !/fonts\.g/.test(m.text())) errors.push(m.text()); });
if (process.env.THREE_PATH) await page.route('https://cdn.jsdelivr.net/**', r => r.fulfill({ path: process.env.THREE_PATH, contentType: 'application/javascript' }));
await page.route('https://fonts.**', r => r.abort());

await page.addInitScript((noShim) => {
  // ---------- a pretend room, in metres: floor y=0, a round table (r 0.4, top y 0.75) at z -0.9, a wall at z -2.2 ----------
  const TABLE = { x: 0, z: -0.9, r: 0.4, y: 0.75 }, WALL_Z = -2.2;
  const cam = window.__mockCam = { x: 0, y: 1.35, z: 0.3, yaw: 0, pitch: -0.46, frames: 0 };   // looking at the table's middle
  const M = {
    mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; } return o; },
    rotY(t) { const c = Math.cos(t), s = Math.sin(t); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); },
    rotX(t) { const c = Math.cos(t), s = Math.sin(t); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); },
    trans(x, y, z) { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]); },
    inv(m) { // rigid inverse
      const r = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]], t = [m[12], m[13], m[14]];
      const o = new Float32Array(16); o[0] = r[0]; o[1] = r[1]; o[2] = r[2]; o[4] = r[3]; o[5] = r[4]; o[6] = r[5]; o[8] = r[6]; o[9] = r[7]; o[10] = r[8]; o[15] = 1;
      o[12] = -(o[0] * t[0] + o[4] * t[1] + o[8] * t[2]); o[13] = -(o[1] * t[0] + o[5] * t[1] + o[9] * t[2]); o[14] = -(o[2] * t[0] + o[6] * t[1] + o[10] * t[2]); return o;
    }
  };
  const camMatrix = () => M.mul(M.mul(M.trans(cam.x, cam.y, cam.z), M.rotY(cam.yaw)), M.rotX(cam.pitch));
  const persp = (fov, asp, n, f) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); };
  const rigid = (m) => ({ matrix: m, position: { x: m[12], y: m[13], z: m[14], w: 1 }, orientation: { x: 0, y: 0, z: 0, w: 1 }, get inverse() { return rigid(M.inv(m)); } });
  function cast(o, d) { // nearest hit of a ray with the room: { p, n }
    let best = null; const take = (t, n) => { if (t > 0.05 && (!best || t < best.t)) best = { t, n }; };
    if (d[1] < -1e-4) { const t = -o[1] / d[1]; take(t, [0, 1, 0]); const tt = (TABLE.y - o[1]) / d[1], x = o[0] + d[0] * tt, z = o[2] + d[2] * tt; if (Math.hypot(x - TABLE.x, z - TABLE.z) < TABLE.r) take(tt, [0, 1, 0]); }
    if (d[2] < -1e-4) { const t = (WALL_Z - o[2]) / d[2]; if (o[1] + d[1] * t < 2.4 && o[1] + d[1] * t > 0) take(t, [0, 0, 1]); }
    if (!best) return null; return { p: [o[0] + d[0] * best.t, o[1] + d[1] * best.t, o[2] + d[2] * best.t], n: best.n, t: best.t };
  }
  const poseAt = (p, n) => { // y axis along the normal
    const m = n[1] > 0.5 ? new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1]) : new Float32Array([1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, p[0], p[1], p[2], 1]);
    return { transform: rigid(m) };
  };
  const anchors = new Set();
  class XRRay { constructor(o, d) { this.origin = o || { x: 0, y: 0, z: 0, w: 1 }; const l = Math.hypot(d.x, d.y, d.z); this.direction = { x: d.x / l, y: d.y / l, z: d.z / l, w: 0 }; } }
  window.XRRay = XRRay;
  class XRWebGLLayer { constructor(session, gl) { this.gl = gl; this.framebuffer = null; this.framebufferWidth = gl.drawingBufferWidth; this.framebufferHeight = gl.drawingBufferHeight; this.antialias = true; this.ignoreDepthValues = false; } getViewport() { return { x: 0, y: 0, width: this.framebufferWidth, height: this.framebufferHeight }; } }
  window.XRWebGLLayer = XRWebGLLayer;
  class XRWebGLBinding {
    constructor(session, gl) { this.gl = gl; }
    getCameraImage() { // a 64x64 texture of one colour, window.__camColour
      const gl = this.gl, t = this.tex || (this.tex = gl.createTexture()), c = window.__camColour || [40, 90, 220], px = new Uint8Array(64 * 64 * 4);
      for (let i = 0; i < 64 * 64; i++) { px[i * 4] = c[0]; px[i * 4 + 1] = c[1]; px[i * 4 + 2] = c[2]; px[i * 4 + 3] = 255; }
      const prev = gl.getParameter(gl.TEXTURE_BINDING_2D); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 64, 64, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindTexture(gl.TEXTURE_2D, prev); return t;
    }
    getDepthInformation() { throw new Error('getDepthInformation on a binding: gpu-optimized depth is not available'); }
  }
  window.XRWebGLBinding = XRWebGLBinding;
  WebGL2RenderingContext.prototype.makeXRCompatible = function () { return Promise.resolve(); };
  const listeners = {};
  const session = {
    enabledFeatures: ['hit-test', 'dom-overlay', 'anchors', 'depth-sensing', 'camera-access'], depthUsage: 'cpu-optimized', depthDataFormat: 'luminance-alpha',
    domOverlayState: { type: 'screen' }, inputSources: [], environmentBlendMode: 'alpha-blend', renderState: { baseLayer: null, depthNear: 0.1, depthFar: 1000 },
    updateRenderState(o) { Object.assign(this.renderState, o); },
    async requestReferenceSpace(t) { return { type: t, getOffsetReferenceSpace() { return this; } }; },
    async requestHitTestSource(o) { return { ray: o.offsetRay || new XRRay({ x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: 0, z: -1 }), cancel() { } }; },
    requestAnimationFrame(cb) { return setTimeout(() => { if (!session.ended) cb(performance.now(), frame()); }, 16); },
    cancelAnimationFrame(id) { clearTimeout(id); },
    addEventListener(k, f) { (listeners[k] = listeners[k] || []).push(f); }, removeEventListener(k, f) { listeners[k] = (listeners[k] || []).filter(g => g !== f); },
    async end() { session.ended = true; (listeners.end || []).forEach(f => f({ session })); },
    async updateTargetFrameRate() { }
  };
  function frame() {
    cam.frames++;
    const m = camMatrix(), gl = document.querySelector('canvas').getContext('webgl2'), asp = gl.drawingBufferWidth / gl.drawingBufferHeight;
    const view = { eye: 'none', projectionMatrix: persp(1.0, asp, 0.1, 1000), transform: rigid(m), camera: { width: 64, height: 64 }, recommendedViewportScale: null, requestViewportScale() { } };
    return {
      session, trackedAnchors: anchors,
      getViewerPose() { return { transform: rigid(m), views: [view], emulatedPosition: false }; },
      getPose(space) { return space && space.__anchorMatrix ? { transform: rigid(space.__anchorMatrix) } : { transform: rigid(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])) }; },
      getHitTestResults(src) {
        const d0 = src.ray.direction, dl = [d0.x, d0.y, d0.z, 0], d = [0, 0, 0];
        for (let r = 0; r < 3; r++) d[r] = m[r] * dl[0] + m[4 + r] * dl[1] + m[8 + r] * dl[2];
        const h = cast([m[12], m[13], m[14]], d); if (!h) return [];
        const pose = poseAt(h.p, h.n);
        return [{ getPose: () => pose, createAnchor: async () => { const a = { anchorSpace: { __anchorMatrix: pose.transform.matrix }, delete() { anchors.delete(a); } }; anchors.add(a); return a; } }];
      },
      getDepthInformation() { const w = 16, h = 16, buf = new Uint16Array(w * h).fill(1800); return { width: w, height: h, data: buf.buffer, rawValueToMeters: 0.001, normDepthBufferFromNormView: { matrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) } }; }
    };
  }
  Object.defineProperty(navigator, 'xr', { value: { isSessionSupported: async () => true, requestSession: async (mode, init) => { window.__xrInit = init; session.ended = false; return session; }, addEventListener() { } } });
  Object.defineProperty(window, 'isSecureContext', { value: true });
}, !!process.env.NO_SHIM);

await page.goto(BASE);
await page.waitForFunction(() => window.__glim, null, { timeout: 15000 });
await page.waitForTimeout(600);
if (process.env.NO_SHIM) await page.evaluate(() => { const d = Object.defineProperty; Object.defineProperty = function (o, k, v) { if (k === 'enabledFeatures') return o; return d.call(Object, o, k, v); }; });
check(!(await page.isDisabled('#start-ar')), 'Start AR is offered on the pretend phone');
await page.click('#start-ar'); await page.waitForTimeout(400);
const init = await page.evaluate(() => window.__xrInit);
check(init && init.optionalFeatures.includes('depth-sensing') && init.optionalFeatures.includes('camera-access'), 'the session asks for depth sensing and camera access');
const f0 = await page.evaluate(() => window.__mockCam.frames); await page.waitForTimeout(1500);
const f1 = await page.evaluate(() => window.__mockCam.frames);
check(f1 - f0 > 20, 'frames keep coming after AR starts: no freeze (' + (f1 - f0) + ' frames in 1.5 s)');
check(await page.evaluate(() => window.__glim.mode) === 'ar', 'the game is in AR mode');

// place the nest on the table: the camera looks down at it
await page.waitForFunction(() => /Tap to put/.test(document.querySelector('#place-hint').textContent), null, { timeout: 5000 }).catch(() => { });
check(/Tap to put/.test(await page.textContent('#place-hint')), 'the gold ring finds the table');
await page.mouse.click(200, 400); await page.waitForTimeout(500);
check(await page.evaluate(() => window.__glim.pet().surf) !== null, 'tapping puts the nest down');

// look around the room: down at the floor, then up at the wall, turning a little
for (const [yaw, pitch] of [[0, -0.9], [0.5, -1.0], [-0.5, -1.0], [0.3, -0.5], [-0.3, -0.4], [0, -0.2], [0.4, -0.1], [-0.4, -0.1], [0, -1.2]]) {
  await page.evaluate(([y, p]) => { window.__mockCam.yaw = y; window.__mockCam.pitch = p; }, [yaw, pitch]); await page.waitForTimeout(400);
}
const room = await page.evaluate(() => window.__glim.room());
const floor = room.surfs.filter(s => s.label === 'the floor').sort((a, b) => b.n - a.n)[0];
check(!!floor && floor.n >= 8, 'looking around finds the floor (' + JSON.stringify(room.surfs.map(s => [s.label, s.n, s.y])) + ')');
check(room.walls >= 3, 'and the wall (' + room.walls + ' points)');
check(Math.abs(floor.y - -0.75) < 0.05, 'the floor is 75 cm below the nest (' + floor.y + ')');
check(await page.isVisible('#room-hint'), 'a hint says what it has found');
await page.screenshot({ path: SHOTS + '/ar-1-scanned.png' });

// it roams down to the floor by itself, and the littles follow
await page.evaluate(() => { window.__glim.think(0); });
let down = false; for (let i = 0; i < 30 && !down; i++) { await page.evaluate(() => window.__glim.pet().moving || window.__glim.think(0)); await page.waitForTimeout(500); const p = await page.evaluate(() => window.__glim.pet()); down = p.y < -0.5; }
check(down, 'left alone, it hops down from the table to the floor');

// Gloomfall in AR: rifts in the real wall
await page.evaluate(() => window.__glim.think(1e9));
await page.evaluate(() => { window.__glim.addLittle('tide'); }); await page.waitForTimeout(300);
await page.click('#play'); await page.waitForTimeout(400); await page.click('#sheet.on button[data-do="gloom"]'); await page.waitForTimeout(400);
let g = await page.evaluate(() => window.__glim.gf());
check(g.on && g.rifts.length >= 1 && g.rifts.every(r => r.wall), 'Gloomfall opens rifts in the wall (' + g.rifts.length + ')');
await page.evaluate(() => window.__glim.gfSkip(3)); await page.waitForTimeout(1500);
g = await page.evaluate(() => window.__glim.gf()); check(g.glooms.length >= 1, 'a gloom comes out');
await page.click('#play'); await page.waitForTimeout(300); await page.click('#sheet.on button[data-do="gfstop"]'); await page.waitForTimeout(300);
check(!(await page.evaluate(() => window.__glim.gf().on)), 'and Gloomfall can be stopped');

// Colour Feast reads the camera image
await page.evaluate(() => { window.__camColour = [60, 180, 70]; });
await page.click('#play'); await page.waitForTimeout(400); await page.click('#sheet.on button[data-do="colour"]'); await page.waitForTimeout(800);
let c = await page.evaluate(() => window.__glim.colour());
check(c.on && c.el === 'bloom', 'Colour Feast reads green from the camera as Bloom (' + c.label + ')');
await page.click('#cf-catch'); await page.waitForTimeout(200);
check((await page.evaluate(() => window.__glim.colour())).wisp, 'and Eat it sends the wisp');
await page.screenshot({ path: SHOTS + '/ar-2-colour.png' });
await page.waitForFunction(() => !window.__glim.colour().wisp, null, { timeout: 8000 }).catch(() => { });
await page.click('#cf-done');

const f2 = await page.evaluate(() => window.__mockCam.frames); await page.waitForTimeout(1000);
check((await page.evaluate(() => window.__mockCam.frames)) - f2 > 15, 'still running smoothly at the end');
const toastErr = await page.textContent('#toast');
check(!/Something went wrong/.test(toastErr), 'no error toast (' + toastErr + ')');
check(!errors.length, 'no errors on the page' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));

await browser.close();
console.log(fails.length ? '\n' + fails.length + ' CHECK(S) FAILED' : '\nALL CHECKS PASSED');
process.exit(fails.length ? 1 : 0);
