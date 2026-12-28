'use strict';
/* Season 1 competitors — original fictional identities. Elements define look + driving personality only. */
(function (EGP) {
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  // attributes are 0..1, balanced so that totals are within a few percent; personality skews them.
  const T = [
    { id: 'fire', element: 'Fire', team: 'Pyra Motorsport', driver: 'Enzo Varga', short: 'VAR', num: 7, c1: '#c8102e', c2: '#ff7a1a', c3: '#1a1a1a', personality: 'Aggressive attacker',
      a: { pace: .86, quali: .88, corner: .84, brake: .88, overtake: .92, defend: .80, consistency: .76, aggression: .92, risk: .82, wet: .78, tyre: .74, focus: .80, adapt: .80 } },
    { id: 'water', element: 'Water', team: 'Tidewell Racing', driver: 'Maren Kai', short: 'KAI', num: 12, c1: '#0b3d91', c2: '#2ad4c8', c3: '#ffffff', personality: 'Adaptive and smooth',
      a: { pace: .85, quali: .83, corner: .88, brake: .84, overtake: .82, defend: .84, consistency: .86, aggression: .62, risk: .60, wet: .92, tyre: .86, focus: .84, adapt: .92 } },
    { id: 'earth', element: 'Earth', team: 'Terravolt GP', driver: 'Bram Okafor', short: 'OKA', num: 4, c1: '#6b4226', c2: '#c87533', c3: '#f2e3c6', personality: 'Stable and consistent',
      a: { pace: .84, quali: .82, corner: .84, brake: .86, overtake: .78, defend: .90, consistency: .94, aggression: .58, risk: .50, wet: .82, tyre: .90, focus: .90, adapt: .78 } },
    { id: 'wind', element: 'Wind', team: 'Zephyr Works', driver: 'Lio Aster', short: 'AST', num: 22, c1: '#7fe3c4', c2: '#f4f7f6', c3: '#16443a', personality: 'Agile and efficient',
      a: { pace: .87, quali: .86, corner: .92, brake: .82, overtake: .86, defend: .78, consistency: .82, aggression: .70, risk: .68, wet: .80, tyre: .84, focus: .82, adapt: .86 } },
    { id: 'lightning', element: 'Lightning', team: 'Voltar Racing', driver: 'Dax Rennard', short: 'REN', num: 9, c1: '#ffd400', c2: '#111111', c3: '#ffffff', personality: 'Explosive acceleration',
      a: { pace: .88, quali: .92, corner: .80, brake: .84, overtake: .88, defend: .76, consistency: .74, aggression: .86, risk: .84, wet: .74, tyre: .72, focus: .78, adapt: .76 } },
    { id: 'ice', element: 'Ice', team: 'Glacius F.E.', driver: 'Sanna Lind', short: 'LIN', num: 31, c1: '#35d0ff', c2: '#c9d3dc', c3: '#0d2436', personality: 'Precise and composed',
      a: { pace: .86, quali: .90, corner: .88, brake: .90, overtake: .76, defend: .82, consistency: .90, aggression: .54, risk: .52, wet: .80, tyre: .82, focus: .94, adapt: .80 } },
    { id: 'nature', element: 'Nature', team: 'Verdant Racing', driver: 'Iko Mendes', short: 'MEN', num: 16, c1: '#1f6b35', c2: '#a6e22e', c3: '#f7f3e0', personality: 'Patient strategist',
      a: { pace: .84, quali: .80, corner: .84, brake: .84, overtake: .80, defend: .84, consistency: .88, aggression: .52, risk: .54, wet: .86, tyre: .94, focus: .88, adapt: .88 } },
    { id: 'metal', element: 'Metal', team: 'Ferrox Engineering', driver: 'Viktor Hale', short: 'HAL', num: 5, c1: '#4a5058', c2: '#d0d4d8', c3: '#e2552b', personality: 'Disciplined and robust',
      a: { pace: .85, quali: .84, corner: .82, brake: .90, overtake: .80, defend: .92, consistency: .90, aggression: .64, risk: .56, wet: .80, tyre: .86, focus: .90, adapt: .76 } },
    { id: 'light', element: 'Light', team: 'Aurum Lumen', driver: 'Celeste Ward', short: 'WAR', num: 1, c1: '#f3ecd8', c2: '#d4a72c', c3: '#2b2b2b', personality: 'Balanced and confident',
      a: { pace: .87, quali: .86, corner: .86, brake: .86, overtake: .84, defend: .84, consistency: .86, aggression: .70, risk: .66, wet: .84, tyre: .84, focus: .86, adapt: .84 } },
    { id: 'shadow', element: 'Shadow', team: 'Umbra Racing', driver: 'Nyx Moreau', short: 'MOR', num: 66, c1: '#15131a', c2: '#7b3fe4', c3: '#d8d2ff', personality: 'Opportunistic and tactical',
      a: { pace: .86, quali: .84, corner: .84, brake: .86, overtake: .90, defend: .80, consistency: .82, aggression: .74, risk: .72, wet: .82, tyre: .82, focus: .84, adapt: .90 } },
  ];
  for (const t of T) { t.rgb1 = hex(t.c1); t.rgb2 = hex(t.c2); t.rgb3 = hex(t.c3); }
  EGP.teams = T;
  EGP.hex = hex;
})(globalThis.EGP);
