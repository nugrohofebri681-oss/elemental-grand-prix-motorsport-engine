// Usage: node tests/perf.js — median frame cost (render only, canvas flushed each frame via a 1px readback so deferred rasterisation is counted) at overview / mid / close zoom, playing the race.
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch({ args: (process.env.EGP_ARGS || '').split(' ').filter(Boolean) }); const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
  await p.goto('file://' + path.resolve('dist/elemental-grand-prix.html') + '?cam=free');
  await p.waitForFunction(() => window.EGP_APP && window.EGP_APP.renderer, null, { timeout: 60000 });
  const r = await p.evaluate(() => {
    const A = window.EGP_APP; A.playing = false; const out = {}; for (let f = 0; f < 30; f++) { A.lookAt(A.sim.cars[0].x, A.sim.cars[0].y, 1, 4); A.renderer.render(A.cam, A.cars(1), {}); }
    for (const [name, zoom] of [['overview', 0.44], ['mid', 1.5], ['close', 4], ['macro', 10]]) {
      const ts = [];
      for (let f = 0; f < 90; f++) {
        for (let k = 0; k < 2; k++) A.sim.step();
        const c = A.sim.cars[0]; if (zoom < 0.5) A.cam.set(0, 760, zoom, true); else A.lookAt(c.x, c.y, c.z, zoom);
        const t0 = performance.now(); A.renderer.render(A.cam, A.cars(1), { time: f / 30 }); A.renderer.ctx.getImageData(0, 0, 1, 1); ts.push(performance.now() - t0);
      }
      ts.sort((a, b) => a - b); out[name] = { median: +ts[45].toFixed(1), p90: +ts[81].toFixed(1) };
    }
    return out;
  });
  console.log(JSON.stringify(r)); await b.close();
})();
