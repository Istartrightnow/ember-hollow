// World shape, block palette and every number the hollow is tuned by.
// Tweak values here first; nothing else hard-codes a world dimension.
// Everything here is data: the other modules read it, nothing here imports them.

export const WORLD = {
  x: 96,
  y: 48,
  z: 96,
  chunk: 16,
  seaLevel: 21,
  surface: 24,
};

// The voxel kinds. Ids are what the Uint8Array world stores and what meshing switches on,
// so they never change order once a world exists.
export const B = {
  air: 0,
  stone: 1,
  dirt: 2,
  wood: 3,
  glow: 4,
  ember: 5,
  ash: 6,
  veil: 7,
  moss: 8,
  crystal: 9,
  hearth: 10,
  hearthLit: 11,
};

// Per kind: the atlas tile its six faces use, how hard it is to break, and what it costs
// and pays. `lights` marks the kinds that pour light into the hollow.
export const BLOCKS = {
  [B.stone]: { name: 'Stone', tile: 0, mineable: true, drop: B.stone, score: 4 },
  [B.dirt]: { name: 'Dirt', tile: 1, mineable: true, drop: B.dirt, score: 3 },
  [B.wood]: { name: 'Deadwood', tile: 2, mineable: true, drop: B.wood, score: 5 },
  [B.glow]: { name: 'Glowbloom', tile: 3, mineable: true, drop: B.glow, score: 10, lights: { range: 9.5, strength: 1 } },
  [B.ember]: { name: 'Ember seam', tile: 4, mineable: true, drop: B.ember, score: 150, lights: { range: 5, strength: 0.55 } },
  [B.ash]: { name: 'Ash', tile: 5, mineable: true, drop: B.dirt, score: 3 },
  [B.veil]: { name: 'Veilstone', tile: 6, mineable: false, drop: 0, score: 0 },
  [B.moss]: { name: 'Mossstone', tile: 7, mineable: true, drop: B.dirt, score: 4 },
  [B.crystal]: { name: 'Cold crystal', tile: 8, mineable: true, drop: B.stone, score: 14 },
  // Hearthstones are the win condition: cold, unbreakable standing stones until kindled.
  [B.hearth]: { name: 'Hearthstone', tile: 9, mineable: false, drop: 0, score: 0 },
  [B.hearthLit]: { name: 'Hearthstone', tile: 10, mineable: false, drop: 0, score: 0, lights: { range: 13, strength: 1.35 } },
};

// The hotbar, in slot order: what you can carry and put back down.
export const HOTBAR = [B.stone, B.dirt, B.wood, B.glow, B.ember];

export const START_STOCK = { [B.stone]: 48, [B.dirt]: 40, [B.wood]: 16, [B.glow]: 6, [B.ember]: 0 };

export const PLAYER = {
  eye: 1.64,
  height: 1.8,
  radius: 0.32,
  walk: 4.7,
  sprint: 7.52, // 1.6x the walk speed
  jump: 8.4,
  gravity: 26,
  reach: 6,
  mineInterval: 0.16,
  placeInterval: 0.18,
};

export const LIGHT = {
  start: 72,
  drainPerSecond: 1.5,
  drainNearMite: 5.5,
  emberGain: 18,
  glowRestGain: 3.4,
  glowRestRadius: 4.5,
  biteLoss: 11,
  miteBurnScore: 75,
  sprintDrain: 1.3, // a run costs a little more fuel than a walk
  warnBelow: 25,
};

// The win condition. A hearthstone needs a healthy lantern to kindle, and pays for it.
export const HEARTH = {
  count: 3,
  min: 10,
  cost: 8,
  score: 250,
};

export const MITE = {
  max: 16,
  spawnEvery: 1.4,
  speed: 1.35,
  biteRange: 1.15,
  burnAbove: 0.52,
  spawnBelow: 0.24,
  spawnMin: 9,
  spawnMax: 19,
};

// The whole palette is a warm fire against a cold, blue-black hollow.
export const COLORS = {
  fog: 0x090c18,
  ambient: 0x1d2842,
  ambientIntensity: 0.34,
  lantern: 0xff9a3c,
  glow: 0x86e0e6,
  ember: 0xff7a2e,
  mite: 0x9a4bd8,
  crystal: 0x8fd4ff,
};
