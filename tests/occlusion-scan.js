// Usage: node tests/occlusion-scan.js [zoom] [step]
// Places car 0 at regular intervals round the lap (other cars parked on the grid) and measures what
// fraction of its own pixels survive in the final frame. Low fractions = occluded spots.
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const zoom = +(process.argv[2] || 4), step = +(process.argv[3] || 2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto('file://' + path.resolve('dist/elemental-grand-prix.html') + '?cam=free');
  await page.waitForFunction(() => window.EGP_APP && window.EGP_APP.renderer, null, { timeout: 60000 });
  const res = await page.evaluate(({ zoom, step }) => {
    const A = window.EGP_APP; A.playing = false; A.hud = false; const m = A.world.circ.main, out = [];
    for (let s = 0; s < m.L; s += step) {
      A.freezeCar(0, s, 0); const c = A.sim.cars[0]; A.lookAt(c.x, c.y, c.z, zoom);
      const r = A.measureVisible(0); out.push([+s.toFixed(1), +r.fraction.toFixed(3), r.total, A.world.circ.isBridge(s) ? 1 : 0]);
    }
    return out;
  }, { zoom, step });
  console.log(JSON.stringify(res));
  if (errors.length) console.log('ERRORS', errors);
  await browser.close();
})();
