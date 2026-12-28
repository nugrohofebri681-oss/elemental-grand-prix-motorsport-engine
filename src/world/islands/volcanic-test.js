'use strict';
/* Round 02 — Ember Reach (volcanic test island). EXPERIMENTAL: exists to prove the island pipeline is data-driven
 * (spec acceptance test 20). Same engine, different terrain, circuit, palette and vegetation mix; no bridge. */
(function (EGP) {
  EGP.islands['ember-reach'] = {
    id: 'ember-reach', round: 2, name: 'Ember Reach Grand Prix (test)', short: 'Ember Reach', biome: 'volcanic', experimental: true,
    N: 176, res: 2, sea: 0,
    terrain: {
      seaFloor: -3.6, warp: 10,
      blobs: [ { u: 0, v: 170, ru: 128, rv: 70 }, { u: -70, v: 214, ru: 40, rv: 30 } ],
      hills: [
        { u: 10, v: 132, r: 30, h: 13, sharp: 1.8 },   // central cone, behind the circuit
        { u: -60, v: 160, r: 14, h: 4.2 },
        { u: 70, v: 186, r: 12, h: 3.0 },
      ],
      inlets: [], bays: [ { u: 40, v: 236, ru: 20, rv: 10, depth: -1.2 } ],
      noiseAmp: 1.3,
    },
    track: {
      width: 2.0, laps: 12,
      points: [
        [-60, 222], [-10, 224], [40, 220], [74, 210], [92, 192], [94, 170], [80, 156], [60, 160],
        [44, 172], [24, 176], [4, 168], [-18, 172], [-40, 178], [-62, 172], [-84, 182], [-94, 200], [-84, 216],
      ],
      startFrac: 0.05,
      pit: { side: -1, offset: 3.6, entry: 0.95, exit: 0.1, width: 1.3 },
      bridgeDeck: 1.35,
    },
    climate: { airTemp: 26, trackTemp: 39, humidity: 0.5, rainChance: 0.15, windDir: 0.8, wind: 0.5 },
    palette: {
      sand: [96, 90, 88], wetSand: [70, 66, 64], grass: [112, 140, 70], lush: [84, 118, 58], forest: [60, 92, 50],
      dry: [140, 128, 92], rock: [70, 62, 60], soil: [92, 70, 58], seabed: [90, 86, 84],
      shallow: [60, 170, 176], mid: [26, 120, 156], deep: [16, 64, 112], foam: [236, 244, 244],
      asphalt: [66, 66, 70], pitAsphalt: [84, 84, 90], concrete: [170, 166, 160], gravel: [120, 110, 104],
      kerbA: [230, 120, 30], kerbB: [246, 246, 240], wallEarth: [72, 56, 48],
    },
    vegetation: { palms: 220, broadleaf: 420, bushes: 700, rocks: 320 },
    structures: [
      { type: 'pitBuilding', s: 0.03, len: 26 },
      { type: 'pitWall', s0: 0.97, s1: 0.09, off: 1.9 },
      { type: 'startGantry', s: 'start' },
      { type: 'grandstand', s: 0.14, len: 12, side: -1, off: 3.4, rows: 6 },
      { type: 'controlTower', s: 0.08, side: -1, off: 7.2 },
      { type: 'marshal', every: 0.1 },
      { type: 'boards', s0: 0.92, s1: 0.0, side: 1 },
    ],
  };
})(globalThis.EGP);
