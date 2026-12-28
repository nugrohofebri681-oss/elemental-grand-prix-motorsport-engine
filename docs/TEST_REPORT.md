# Test Report — Phase A checkpoint (2026-12-04)
Environment: cloud Linux container, Node 22, headless Chromium (no GPU). Numbers are from this machine, not a Celeron laptop.

## Headless engine tests — `node tests/run-tests.js`: 16/16 PASS
| Test | Result |
|---|---|
| T01 circuit validates | PASS. 3627 m, min radius 3.55 u, max grade 9.0%, 1 bridge, 0 issues |
| T02 world determinism | PASS. Same seed gives the same hash; a different seed gives a different hash |
| T03 race determinism | PASS. Hash 6da9321c twice; seed 8 differs |
| T04 render-rate independence | PASS. Identical hash at 24/60/144 fps frame loops |
| T05 no overlaps | PASS. 0 overlaps over 240 s (5 contacts resolved) |
| T06 heading = motion direction | PASS. Max error 0.000° |
| T07 no teleports | PASS. Max step 0.179 u per tick |
| T08 cars on surface | PASS. 0 off-surface samples |
| T09 cars follow road z (incl. bridge) | PASS. Max error 0.0006 u |
| T10 plausible pace | PASS. Best lap 53.3 s, top 308 km/h |
| T11 road follows terrain | PASS. Max deviation 0.046 u |
| T12 bridge clearance | PASS. Minimum 1.36 u over water |
| T13 nothing on track | PASS. 1701 plants checked |
| T14 render cannot change results | PASS |
| T15 second island builds | PASS. Ember Reach 2525 m |
| T16 fictional grid, no banned brands | PASS |

## Occlusion (browser) — `tests/occlusion-scan.js 4 2`, results in `tests/last-occlusion-scan.json`
Car 0 is placed every 2 u around the lap (227 positions). The visible fraction is measured by pixel-diffing the frame with and without the car.
- Fully visible (≥ 99%): 167 · partly occluded (< 90%): 39 · fully hidden (< 10%): 23
- The hidden spots are intended occluders: front grandstand (s ≈ 38–52), footbridge/gantry area, ridge in front of the back straight
  (s ≈ 270–292), and isolated trees. The x-ray contact sheets were inspected and showed no car drawn over an object in front of it.

Zoom stability (`screenshots/phaseA/m-*-z{2,4,8}.png`):
| Spot | z2 | z4 | z8 |
|---|---|---|---|
| behind tree (s=204) | 0 | 0 | 0 |
| behind grandstand (s=44) | 0 | 0 | 0 |
| on bridge deck (s=118) | 1.0 | 1.0 | 1.0 |
| behind ridge (s=280) | 0 | 0 | 0 |
| open (s=100) | 1.0 | 1.0 | 1.0 |

## Performance — `node tests/perf.js` (canvas flushed each frame, 1280×720, follow-cam)
| View | Median ms |
|---|---|
| overview (zoom 0.44) | ~44 |
| mid (1.5) | ~60 |
| close (4) | ~48 |
| macro (10) | ~56 |

Terrain tile cost was cut from 100–300 ms to ~40 ms (pruned spatial index, grid gate). Tiles now render incrementally within a 10 ms
per-frame budget. Remaining cost is canvas rasterisation (vegetation, cars, terrain blits). The default **Auto** quality governor
lowered this GPU-less container to 50% render scale, where it held ~54 fps in real time.
**Untested:** real Celeron hardware, GPU-accelerated browsers, mobile.

## Not covered by automated tests
Visual quality judgements; director shot choice; the tunnel (not built); audio (not built).
