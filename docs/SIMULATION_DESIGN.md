# Simulation Design
| Item | Status |
|---|---|
| Fixed 1/60 s step, independent of render rate (accumulator) | implemented, tested (T04) |
| Seeded determinism, FNV state hash | implemented, tested (T03) |
| Per-car vehicle from team attributes; speed profile from racing-line curvature with braking/traction passes | implemented, tested (T10: 53 s laps, ~308 km/h top) |
| Following, slipstream, passing attempts, hard non-overlap constraint | implemented, tested (T05: 0 overlaps) |
| Heading from displacement; render interpolation via `pose()` | implemented, tested (T06, T14) |
| Grid order | placeholder: seeded shuffle weighted by qualifying attribute (real qualifying is Phase B) |
| Overtake counter | experimental: counts attempts, not completed passes |
| Tyres, fuel, pit stops, weather, incidents, safety car | planned (Phase B+) |

The camera and renderer only read sim state. Nothing pre-selects a winner.
