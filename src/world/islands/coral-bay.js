'use strict';
/* Round 01 — Coral Bay Grand Prix (tropical; Bali/Lombok inspired).
 * Pure data. Coordinates are given in (u, v) "diagonal" space: u = x - y (screen right), v = x + y (screen down),
 * which makes it easy to compose the island for a 16:9 isometric frame. Grid is N x N world units (1 unit ≈ 8 m). */
(function (EGP) {
  EGP.islands['coral-bay'] = {
    id: 'coral-bay', round: 1, name: 'Coral Bay Grand Prix', short: 'Coral Bay', biome: 'tropical',
    N: 192, res: 2, sea: 0,
    terrain: {
      seaFloor: -3.4, warp: 13,
      blobs: [
        { u: 10, v: 182, ru: 142, rv: 74 },     // main island body
        { u: -78, v: 238, ru: 46, rv: 34 },     // front-left headland (marina / lighthouse)
        { u: 70, v: 150, ru: 60, rv: 40 },      // back-right shoulder
        { u: -62, v: 142, ru: 62, rv: 34 },     // back-left shoulder (hairpin plateau)
      ],
      hills: [
        { u: -34, v: 152, r: 30, h: 9.5 },      // main green hill (left-centre)
        { u: 16, v: 140, r: 15, h: 8.2, sharp: 1.6 },  // ridge directly in front of the back straight (terrain occlusion)
        { u: 40, v: 146, r: 13, h: 6.5, sharp: 1.4 },
        { u: -96, v: 178, r: 16, h: 3.2 },
        { u: 96, v: 160, r: 18, h: 3.5 },
        { u: -10, v: 196, r: 26, h: 1.6 },
      ],
      inlets: [ { u0: 94, v0: 262, u1: 92, v1: 188, w: 8.5, depth: -1.9 } ],   // tidal inlet crossed by the track bridge
      bays: [ { u: -46, v: 268, ru: 26, rv: 14, depth: -1.4 } ],                // sheltered marina bay
      noiseAmp: 1.1,
    },
    // Closed loop centre-line, travel order. Main straight runs toward screen-right along the front coast.
    track: {
      width: 2.0, laps: 15,
      points: [
        [-62, 238], [-20, 239.5], [30, 238.5], [52, 234], [63, 222], [72, 209],
        [86, 203.5], [104, 202.5], [118, 193], [124, 177], [122, 161], [112, 147],
        [92, 136], [68, 129], [44, 123], [18, 119], [-8, 121], [-32, 128],
        [-56, 127], [-80, 124], [-100, 130], [-106, 144], [-96, 154], [-78, 157],
        [-66, 167], [-74, 182], [-92, 192], [-100, 207], [-91, 222], [-80, 234],
      ],
      startFrac: 0.045,          // start/finish line as a fraction of lap distance from points[0]
      pit: { side: -1, offset: 3.6, entry: 0.955, exit: 0.105, width: 1.3 },  // pit lane on the far (inland) side; garages face the camera
      bridgeDeck: 1.35,          // deck elevation over water
    },
    climate: { airTemp: 30, trackTemp: 44, humidity: 0.78, rainChance: 0.35, windDir: 2.2, wind: 0.35 },
    palette: {
      sand: [226, 205, 158], wetSand: [190, 168, 126], grass: [104, 156, 72], lush: [70, 128, 56], forest: [52, 98, 46],
      dry: [150, 160, 88], rock: [118, 108, 96], soil: [132, 104, 76], seabed: [214, 196, 150],
      shallow: [72, 214, 206], mid: [28, 160, 186], deep: [20, 84, 138], foam: [244, 252, 250],
      asphalt: [74, 76, 82], pitAsphalt: [88, 90, 96], concrete: [178, 176, 168], gravel: [214, 196, 160],
      kerbA: [212, 44, 40], kerbB: [246, 246, 240], wallEarth: [112, 84, 60],
    },
    vegetation: { palms: 560, broadleaf: 700, bushes: 1100, rocks: 160 },
    // Infrastructure anchored to the track: s = lap fraction, side = +1 left of travel / -1 right, off = metres-from-centre in units.
    structures: [
      { type: 'pitBuilding', s: 0.028, len: 26 },
      { type: 'pitWall', s0: 0.975, s1: 0.085, off: 1.9 },
      { type: 'grandstand', s: 0.098, len: 16, side: 1, off: 3.2, rows: 7 },    // in front of the straight: cars pass behind it
      { type: 'startGantry', s: 'start' },
      { type: 'controlTower', s: 0.075, side: -1, off: 7.2 },
      { type: 'grandstand', s: 0.135, len: 12, side: -1, off: 3.4, rows: 6 },
      { type: 'grandstand', s: 0.59, len: 14, side: 1, off: 3.4, rows: 6 },
      { type: 'grandstand', s: 0.765, len: 10, side: -1, off: 3.4, rows: 5 },
      { type: 'footbridge', s: 0.07 },
      { type: 'trackBridge' },
      { type: 'hotel', u: 40, v: 250, rot: -0.785 },
      { type: 'hotel', u: 70, v: 246, rot: -0.785, floors: 3 },
      { type: 'village', u: -20, v: 206, n: 7 },
      { type: 'village', u: 60, v: 180, n: 6 },
      { type: 'marina', u: -46, v: 262 },
      { type: 'lighthouse', u: -112, v: 246 },
      { type: 'marshal', every: 0.083 },
      { type: 'boards', s0: 0.93, s1: 0.0, side: 1 },
      { type: 'boards', s0: 0.05, s1: 0.075, side: 1 },
    ],
  };
})(globalThis.EGP);
