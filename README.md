# Elemental Grand Prix

An autonomous 2.5D miniature-island motorsport engine: original fictional teams, a seeded race simulation, and a
Tiny-World-inspired isometric renderer with proper depth occlusion. **Phase A (visual foundation) — playable.**

## Run
Build once (Node.js, no dependencies):
```bash
node tools/build.js
```
This writes `dist/elemental-grand-prix.html`, a single self-contained file you can open in any modern browser with no server
or network. It also writes `index.html`, which loads the same app straight from `src/` for development. Both are build output
and are not committed.

URL options: `?island=coral-bay|ember-reach&seed=1&race=7&cam=director|follow|free`

Controls: drag = pan, wheel = zoom, `Space` pause, `1`–`0` follow a car, `F` follow, `D` director, `C` free camera,
`H` toggle broadcast overlay. Studio panel: island/seed, restart, speed, camera, resolution, quality, debug views
(occlusion inspector, x-ray cars, track geometry, terrain tiles) and "Measure car visibility".

## Build and test
```bash
node tools/build.js
```
```bash
node tests/run-tests.js
```
```bash
node tests/occlusion-scan.js 4 2
```
```bash
node tests/perf.js
```
`tests/shoot.js <outdir> <shots.json>` captures framed screenshots. The browser tests need Playwright and Chromium.

## Layout
`src/core` math and projection · `src/world` islands, terrain, circuit, structures, world assembly · `src/sim` teams and race
simulation · `src/render` terrain rasteriser, meshes, vegetation, cars, depth sort, renderer · `src/app` camera, director, studio
shell · `tools` build · `tests` · `docs` design docs and reports.

All teams, drivers, sponsors and circuits are fictional. There is no official F1 branding and no audio yet.
