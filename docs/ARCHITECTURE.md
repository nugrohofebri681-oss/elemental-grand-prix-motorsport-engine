# Architecture  (status: implemented unless marked)
Plain-JS modules share a global `EGP` namespace. `tools/modules.json` sets the load order and `tools/build.js` inlines everything
into `dist/elemental-grand-prix.html`. The core modules are DOM-free and load into Node via `tests/load.js`.

| Layer | Module | Role |
|---|---|---|
| core | `core/egp.js` | RNG (mulberry32), noise, hashing, iso projection `X=(x−y)·8, Y=(x+y)·4−z·9.8`, depth key |
| world | `world/islands/*.js` | Pure-data island configs (terrain blobs/hills/inlets, track points, pit, palette, vegetation, structures) |
| world | `world/terrain.js` | Heightfield, track carving, pads, materials, baked lighting (sun, soft self-shadow, AO) |
| world | `world/circuit.js` | Catmull-Rom centre-line, arc-length sampling, elevation smoothing and 9% gradient limiter, bridges, racing line, runoff/kerbs, pit lane, pruned spatial index `nearest()`, validation |
| world | `world/structures.js` | Procedural pit building, pit wall, grandstands, gantry, tower, footbridge, bridge, hotels, villages, marina, lighthouse, marshals, boards, barriers |
| world | `world/world.js` | Pipeline: terrain → circuit → carve → exclusion → structures → materials → vegetation (track-screening thinned) → lighting → terrain occluder cells → static depth order |
| sim | `sim/race-sim.js` | Fixed 1/60 s step, power/drag/downforce speed profiles, following, slipstream, passing, hard non-overlap constraint, state hash |
| render | `render/terrain-raster.js` | Per-pixel front-to-back heightfield raster into 256 px LOD tiles (levels 0.25–32), resumable within a per-frame budget, coarse-tile fallback, LRU |
| render | `render/depth.js` | Topological depth sort (box comparator); static edges precomputed, car edges per frame |
| render | `render/vegetation.js`, `car.js`, `mesh.js`, `renderer.js` | Sprite-cached 3D-generated plants, polygon cars (LOD), mesh structures, water, atmosphere, debug views |
| app | `app/camera.js`, `app/main.js`, `app/shell.html` | Damped camera, autonomous director, studio UI, auto quality governor |

Occlusion model: each drawable has a world AABB. A pair is ordered by z-separation, then footprint separation, then a centre key.
Terrain that hides track (ridges) becomes "occluder cells", which are re-drawn after cars as clipped terrain only where they overlap a car.
