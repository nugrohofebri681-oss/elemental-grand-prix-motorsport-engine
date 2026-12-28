// Usage: node tests/shoot.js <outdir> [shotsJSON]
// Opens the self-contained build in Chromium and captures framed views of the running app.
const { chromium } = require('playwright'), path = require('path'), fs = require('fs');
(async () => {
  const out = process.argv[2] || 'screenshots'; fs.mkdirSync(out, { recursive: true });
  const shots = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : [
    { name: 'overview', cam: 'island' },
  ];
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const errors = []; page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + path.resolve('dist/elemental-grand-prix.html') + '?cam=free' + (process.env.EGP_QUERY || ''));
  await page.waitForFunction(() => window.EGP_APP && window.EGP_APP.renderer, null, { timeout: 60000 });
  const info = await page.evaluate(() => { const A = window.EGP_APP; return { build: A.buildMs, init: A.renderer.initTime, timings: A.world.timings, valid: A.world.circ.validation }; });
  console.log(JSON.stringify(info));
  for (const s of shots) {
    const r = await page.evaluate(async (s) => {
      const A = window.EGP_APP; A.playing = false;
      if (s.simTime) { while (A.sim.t < s.simTime) A.sim.step(); }
      if (s.debug) Object.assign(A.renderer.debug, s.debug); else A.renderer.debug = { boxes: false, xray: false, track: false, tiles: false };
      A.hud = s.hud !== false;
      if (s.freeze) for (const f of s.freeze) A.freezeCar(f[0], f[1], f[2]);
      if (s.cam === 'island') A.cam.set(0, 760, s.zoom || 0.44, true);
      else if (s.cam === 'car') { const c = A.sim.cars[s.car || 0]; A.lookAt(c.x, c.y, c.z, s.zoom || 6); }
      else if (s.cam === 'xy') A.lookAt(s.x, s.y, s.z || 1, s.zoom);
      else if (s.cam === 'uv') A.lookAt((s.u + s.v) / 2, (s.v - s.u) / 2, s.z || 1, s.zoom);
      else if (s.cam === 's') { const f = A.world.circ.main.frame(s.s, s.d || 0); A.lookAt(f.x, f.y, f.z, s.zoom); }
      A.renderNow();
      let vis = null; if (s.measure !== undefined) vis = A.measureVisible(s.measure);
      return { stats: A.renderer.stats, vis };
    }, s);
    await page.locator('#cv').screenshot({ path: path.join(out, s.name + '.png') });
    console.log(s.name, JSON.stringify(r));
  }
  if (errors.length) console.log('ERRORS:\n' + errors.slice(0, 10).join('\n'));
  await browser.close();
})();
