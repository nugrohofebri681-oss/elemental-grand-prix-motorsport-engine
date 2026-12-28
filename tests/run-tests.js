// Usage: node tests/run-tests.js   — headless acceptance checks for the DOM-free engine (world, circuit, simulation).
// Rendering/occlusion checks need a browser: see tests/shoot.js and tests/occlusion-scan.js.
const EGP = require('./load.js')();
const results = []; let failed = 0;
function test(name, fn) {
  const t0 = Date.now(); let ok = false, info = '';
  try { const r = fn(); ok = r.ok; info = r.info || ''; } catch (e) { info = 'EXCEPTION ' + (e.stack || e); }
  if (!ok) failed++; results.push({ name, ok, info, ms: Date.now() - t0 });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${Date.now() - t0} ms)  ${info}`);
}
const cfg = EGP.islands['coral-bay'];
const world = new EGP.World(cfg, 1, { skipLighting: true });
const wrap = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

test('T01 world builds and circuit validates', () => {
  const v = world.circ.validation; return { ok: v.ok, info: `length ${v.lengthMetres} m, minRadius ${v.minRadius.toFixed(2)}, maxGrade ${(v.maxGrade * 100).toFixed(1)}%, bridges ${v.bridges}, issues ${v.issues.length}` };
});
test('T02 same seed => identical world (terrain + vegetation)', () => {
  const w2 = new EGP.World(cfg, 1, { skipLighting: true });
  const h = (w) => EGP.math.hashNumbers([...w.terrain.h.filter((_, i) => i % 97 === 0), ...w.vegetation.map(v => v.x + v.y * 3)]);
  const w3 = new EGP.World(cfg, 2, { skipLighting: true });
  return { ok: h(world) === h(w2) && h(world) !== h(w3), info: `seed1 ${h(world)} / seed1' ${h(w2)} / seed2 ${h(w3)}` };
});
test('T03 same seed => identical race (determinism)', () => {
  const a = new EGP.RaceSim(world, { seed: 7 }), b = new EGP.RaceSim(world, { seed: 7 }), c = new EGP.RaceSim(world, { seed: 8 });
  a.run(120); b.run(120); c.run(120);
  return { ok: a.hash() === b.hash() && a.hash() !== c.hash(), info: `hash ${a.hash()} == ${b.hash()}, seed8 ${c.hash()}` };
});
test('T04 render-rate independence (sim stepped under 24/60/144 fps frame loops)', () => {
  const hs = [24, 60, 144].map(fps => {
    const s = new EGP.RaceSim(world, { seed: 3 }); let acc = 0;
    for (let f = 0; f < fps * 60; f++) { acc += 1 / fps; while (acc >= s.dt - 1e-12) { s.step(); acc -= s.dt; } }
    while (s.stepN < 3600) s.step(); while (s.stepN > 3600) throw new Error('overshoot');
    return s.hash();
  });
  return { ok: hs[0] === hs[1] && hs[1] === hs[2], info: hs.join(' / ') };
});
const sim = new EGP.RaceSim(world, { seed: 11 });
let maxHeadErr = 0, maxDz = 0, teleports = 0, offTrack = 0, minV = 1e9, maxV = 0; const q = {};
for (let i = 0; i < 60 * 240; i++) {
  sim.step(); if (sim.t < sim.startAt + 3) continue;
  for (const c of sim.cars) {
    const mx = c.x - c.px, my = c.y - c.py, d = Math.hypot(mx, my);
    if (d > 0.02) maxHeadErr = Math.max(maxHeadErr, Math.abs(wrap(c.heading - Math.atan2(my, mx))));
    if (d > 0.4) teleports++;
    const r = world.circ.nearest(c.x, c.y, 6, 0, q);
    if (!r || Math.abs(r.d) > world.circ.main.halfW(r.s) + 0.05) offTrack++;
    else maxDz = Math.max(maxDz, Math.abs(c.z - world.circ.main.zAt(r.s)));
    minV = Math.min(minV, c.v); maxV = Math.max(maxV, c.v);
  }
}
test('T05 no car overlaps (hard constraint)', () => ({ ok: sim.stats.overlaps === 0, info: `overlaps ${sim.stats.overlaps}, contacts resolved ${sim.stats.contacts}` }));
test('T06 heading matches direction of motion', () => ({ ok: maxHeadErr < 0.02, info: `max error ${(maxHeadErr * 180 / Math.PI).toFixed(3)} deg` }));
test('T07 no teleports (max per-step displacement)', () => ({ ok: teleports === 0 && sim.stats.maxStep < 0.4, info: `max step ${sim.stats.maxStep.toFixed(3)} u (${(sim.stats.maxStep * 8 * 60 * 3.6).toFixed(0)} km/h equiv)` }));
test('T08 cars stay on the racing surface', () => ({ ok: offTrack === 0, info: `off-surface samples ${offTrack}` }));
test('T09 cars follow road elevation (incl. bridge)', () => ({ ok: maxDz < 0.05, info: `max |z - road z| ${maxDz.toFixed(4)}` }));
test('T10 plausible speeds and lap times', () => {
  const best = Math.min(...sim.cars.filter(c => c.bestLap).map(c => c.bestLap));
  const kmh = (v) => v * 8 * 3.6;
  return { ok: best > 40 && best < 90 && kmh(maxV) > 250 && kmh(maxV) < 360, info: `best lap ${best.toFixed(2)} s, top ${kmh(maxV).toFixed(0)} km/h, laps done ${Math.max(...sim.cars.map(c => c.laps))}` };
});
test('T11 road surface follows terrain (carve): terrain height under track centre ~ road z (off bridge)', () => {
  const m = world.circ.main; let worst = 0;
  for (let s = 0; s < m.L; s += 0.5) { if (world.circ.isBridge(s)) continue; const f = m.frame(s, 0); worst = Math.max(worst, Math.abs(world.terrain.heightAt(f.x, f.y) - f.z)); }
  return { ok: worst < 0.12, info: `max deviation ${worst.toFixed(3)} u` };
});
test('T12 bridge deck clears water below', () => {
  const m = world.circ.main; let minGap = 1e9, n = 0;
  for (let s = 0; s < m.L; s += 0.5) { if (!world.circ.isBridge(s)) continue; const f = m.frame(s, 0); const g = f.z - world.terrain.baseHeightAt(f.x, f.y); if (world.terrain.baseHeightAt(f.x, f.y) < 0) { minGap = Math.min(minGap, g); n++; } }
  return { ok: n > 0 && minGap > 1.0, info: `${n} samples over water, min clearance ${minGap.toFixed(2)} u` };
});
test('T13 no vegetation or structure on the racing surface', () => {
  let bad = 0; const m = world.circ.main;
  for (const v of world.vegetation) { const r = world.circ.nearest(v.x, v.y, 4, undefined, q); if (r && Math.abs(r.d) < world.circ.paths[r.path].halfW(r.s) + 0.2) bad++; }
  return { ok: bad === 0, info: `${world.vegetation.length} plants checked, ${bad} on track` };
});
test('T14 camera/render cannot change results (sim has no render inputs)', () => {
  const a = new EGP.RaceSim(world, { seed: 5 }); const b = new EGP.RaceSim(world, { seed: 5 });
  for (let i = 0; i < 3600; i++) { a.step(); b.step(); if (i % 7 === 0) for (const c of b.cars) b.pose(c, Math.random()); }
  return { ok: a.hash() === b.hash(), info: 'pose() sampling at random alphas leaves state hash unchanged' };
});
test('T15 second island config loads and builds a valid circuit', () => {
  const w = new EGP.World(EGP.islands['ember-reach'], 1, { skipLighting: true }); const s = new EGP.RaceSim(w, { seed: 1 }); s.run(60);
  return { ok: w.circ.validation.ok && s.stats.overlaps === 0, info: `Ember Reach ${w.circ.validation.lengthMetres} m, 60 s sim, overlaps ${s.stats.overlaps}` };
});
test('T16 grid: 10 fictional teams, unique numbers, no banned branding', () => {
  const nums = new Set(EGP.teams.map(t => t.num)); const txt = JSON.stringify(EGP.teams).toLowerCase();
  const banned = ['ferrari', 'mercedes', 'red bull', 'mclaren', 'formula 1', 'f1 ', 'fia', 'pirelli'];
  return { ok: EGP.teams.length === 10 && nums.size === 10 && !banned.some(b => txt.includes(b)), info: EGP.teams.map(t => t.short + '#' + t.num).join(' ') };
});
console.log(`\n${results.length - failed}/${results.length} passed`);
require('fs').writeFileSync(require('path').join(__dirname, 'last-results.json'), JSON.stringify(results, null, 1));
process.exit(failed ? 1 : 0);
