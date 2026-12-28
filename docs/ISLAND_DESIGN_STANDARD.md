# Island Design Standard
An island is one data file in `src/world/islands/` (see `coral-bay.js`). Required fields: `id, round, name, N, res, terrain, track,
palette, vegetation, structures`. Coordinates are diagonal (u = x−y screen-right, v = x+y screen-down); 1 unit ≈ 8 m.

Automatic validation (`circuit.validation`) must report `ok`:
- closed loop; min radius ≥ 3 u; clearance between non-adjacent track parts ≥ 6 u
- 100% on land or bridged; max grade ≤ 9% (limiter enforced); bridges only where intended

Composition rules:
- The main straight runs along the front (viewer-facing) coast. Put the pits on the inland side (`pit.side`) so garages face the camera.
- Include at least one of each: a structure the cars pass behind, a bridge or crossing, a terrain ridge, and open sightlines on most of the lap.
- Target occlusion on the scan (`tests/occlusion-scan.js`): ≥ 70% of positions fully visible, ≤ 15% fully hidden.

| Island | Status |
|---|---|
| R01 Coral Bay (tropical) | implemented, tested |
| R02 Ember Reach (volcanic) | experimental: pipeline test only |
