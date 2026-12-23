// THE RULES: every number a match is played by, with its range and default.
//
// One table, read three ways: the simulation reads the values, the Settings
// page builds its Rules panel from the ranges, and `normalizeRules` clamps
// whatever arrives — a saved setting, an old browser's choice, the host's
// payload — so both machines play by the same numbers.
//
// Anything that changes how a match plays moves RULES_VERSION, which is in
// the pairing token: two builds that disagree about the rules refuse to pair
// rather than desync.
//
// One group is not played by at all: where the fixed camera stands (the
// `cam` rules, CAMERA_GROUP). The simulation never reads it. It is here
// because a camera is placed for a set of rules: saved with them under a
// ruleset's name, and the host's goes to both machines. Adding it changed
// what the table holds, so it moved RULES_VERSION too.

export const RULES_VERSION = 14

/** The group of rules that says where the fixed camera stands (render/camera.ts reads them). */
export const CAMERA_GROUP = 'Fixed camera'

export interface RuleSpec {
  key: keyof Rules
  label: string
  group: string
  min: number
  max: number
  step: number
  default: number
  unit?: string
  help?: string
  /** A rule with a few values, each a word rather than a number: the name of each, from `min` up. */
  names?: readonly string[]
}

export interface Rules {
  killsToWin: number
  timeLimit: number
  maxHealth: number
  startFuel: number
  idleBurn: number
  throttleBurn: number
  canFuel: number
  gasEvery: number
  maxGas: number
  repairAmount: number
  powerupEvery: number
  maxPowerups: number
  shrineEvery: number
  respawnSeconds: number
  respawnFuel: number
  fumesSeconds: number
  gunDamage: number
  gunCooldown: number
  gunSpeed: number
  modSeconds: number
  oilCharges: number
  oilSeconds: number
  bombCharges: number
  bombDamage: number
  bombRadius: number
  missileCharges: number
  missileDamage: number
  nitroCharges: number
  nitroSeconds: number
  nitroBoost: number
  ramDamage: number
  driftDamage: number
  flameDamage: number
  flameRange: number
  burnSeconds: number
  mineCharges: number
  mineDamage: number
  shieldSeconds: number
  empCharges: number
  empSeconds: number
  empRadius: number
  barrelHp: number
  barrelDamage: number
  barrelRadius: number
  barrelReturn: number
  carSpeed: number
  carGrip: number
  collectToWin: number
  collectDrop: number
  tokenEvery: number
  maxTokens: number
  haulToWin: number
  crateEvery: number
  maxCrates: number
  maxTow: number
  towSlow: number
  crateHold: number
  flagsToWin: number
  flagReturn: number
  flagDrop: number
  flagSlow: number
  baseScore: number
  captureSeconds: number
  zipperKick: number
  trialLimit: number
  /** A wraparound arena, off one edge and on at the other: 0 no, 1 both ways, 2 side to side, 3 top to bottom. */
  wrap: number
  /** The fixed camera: where it stands, across and down from the middle of the arena, as a percentage of the arena's longer side. */
  camX: number
  camY: number
  /** How high it stands, as a percentage of the arena's longer side. */
  camHeight: number
  /** Which way it looks, in degrees clockwise from up the arena, and how far below level. */
  camTurn: number
  camTilt: number
  /** How wide its lens is: the angle it sees from top to bottom, in degrees. */
  camLens: number
}

export const RULE_SPECS: readonly RuleSpec[] = [
  { key: 'killsToWin', label: 'Kills to win', group: 'Match', min: 1, max: 30, step: 1, default: 5, help: 'Deathmatch. The other modes have their own target below.' },
  { key: 'timeLimit', label: 'Time limit', group: 'Match', min: 0, max: 30, step: 1, default: 6, unit: 'min', help: '0 for none. At the whistle the higher score wins; a tie plays on to the next point.' },
  { key: 'maxHealth', label: 'Armour', group: 'Match', min: 20, max: 400, step: 10, default: 100 },
  { key: 'respawnSeconds', label: 'Respawn wait', group: 'Match', min: 1, max: 10, step: 0.5, default: 3, unit: 's' },
  { key: 'wrap', label: 'Wraparound', group: 'Match', min: 0, max: 3, step: 1, default: 0, names: ['Off', 'Both ways', 'Side to side', 'Top to bottom'], help: 'The wall round the arena comes down: drive, shoot or tow off one edge and you come on at the opposite one. Side to side, only the left and right walls come down; top to bottom, only the top and bottom. Rock that is not part of that wall stays.' },

  { key: 'startFuel', label: 'Starting fuel', group: 'Fuel', min: 10, max: 100, step: 5, default: 100, unit: '%' },
  { key: 'throttleBurn', label: 'Burn on the gas', group: 'Fuel', min: 0, max: 10, step: 0.1, default: 2.4, unit: '%/s', help: 'A full tank on the floor lasts 100 ÷ (this + idle) seconds.' },
  { key: 'idleBurn', label: 'Burn idling', group: 'Fuel', min: 0, max: 5, step: 0.1, default: 0.3, unit: '%/s' },
  { key: 'canFuel', label: 'Gas can fills', group: 'Fuel', min: 5, max: 100, step: 5, default: 45, unit: '%' },
  { key: 'gasEvery', label: 'A gas can every', group: 'Fuel', min: 1, max: 30, step: 0.5, default: 4, unit: 's' },
  { key: 'maxGas', label: 'Most gas cans out', group: 'Fuel', min: 1, max: 30, step: 1, default: 7 },
  { key: 'fumesSeconds', label: 'On fumes', group: 'Fuel', min: 0, max: 15, step: 1, default: 8, unit: 's', help: 'How long a car with an empty tank keeps going, coughing and weaker as it goes, before the engine dies. Idling burns them at a quarter of the rate.' },
  { key: 'respawnFuel', label: 'Fuel after a respawn', group: 'Fuel', min: 10, max: 100, step: 5, default: 70, unit: '%' },

  { key: 'powerupEvery', label: 'A weapon every', group: 'Pickups', min: 1, max: 30, step: 0.5, default: 3.5, unit: 's' },
  { key: 'maxPowerups', label: 'Most weapons out', group: 'Pickups', min: 1, max: 30, step: 1, default: 8 },
  { key: 'shrineEvery', label: 'The shrine refills every', group: 'Pickups', min: 2, max: 60, step: 1, default: 10, unit: 's', help: 'The power-up spot at the end of the narrow way: always the good stuff.' },
  { key: 'repairAmount', label: 'Wrench repairs', group: 'Pickups', min: 5, max: 100, step: 5, default: 40 },

  { key: 'gunDamage', label: 'Gun damage', group: 'Weapons', min: 1, max: 50, step: 1, default: 5 },
  { key: 'gunCooldown', label: 'Gun reload', group: 'Weapons', min: 2, max: 60, step: 1, default: 9, unit: 'ticks' },
  { key: 'gunSpeed', label: 'Bullet speed', group: 'Weapons', min: 400, max: 3000, step: 50, default: 1500, unit: 'px/s' },
  { key: 'modSeconds', label: 'Spread and reverse last', group: 'Weapons', min: 3, max: 60, step: 1, default: 12, unit: 's' },
  { key: 'oilCharges', label: 'Oil slicks', group: 'Weapons', min: 1, max: 10, step: 1, default: 3 },
  { key: 'oilSeconds', label: 'A slick lasts', group: 'Weapons', min: 2, max: 60, step: 1, default: 20, unit: 's' },
  { key: 'bombCharges', label: 'Bombs', group: 'Weapons', min: 1, max: 10, step: 1, default: 2 },
  { key: 'bombDamage', label: 'Bomb damage', group: 'Weapons', min: 5, max: 200, step: 5, default: 55 },
  { key: 'bombRadius', label: 'Bomb blast', group: 'Weapons', min: 40, max: 400, step: 10, default: 170, unit: 'px' },
  { key: 'missileCharges', label: 'Missiles', group: 'Weapons', min: 1, max: 10, step: 1, default: 2 },
  { key: 'missileDamage', label: 'Missile damage', group: 'Weapons', min: 5, max: 200, step: 5, default: 35 },
  { key: 'nitroCharges', label: 'Nitro bursts', group: 'Weapons', min: 1, max: 10, step: 1, default: 3 },
  { key: 'nitroSeconds', label: 'A burst lasts', group: 'Weapons', min: 0.5, max: 5, step: 0.1, default: 1.6, unit: 's' },
  { key: 'nitroBoost', label: 'Nitro power', group: 'Weapons', min: 1.1, max: 3, step: 0.05, default: 1.7, unit: '×' },
  { key: 'ramDamage', label: 'Ramming damage', group: 'Weapons', min: 0, max: 3, step: 0.1, default: 1, unit: '×' },
  { key: 'driftDamage', label: 'Drift hit', group: 'Weapons', min: 0, max: 150, step: 5, default: 50, help: 'What sliding sideways into a car takes off, at the best moment of the drift and flat out. Too early in the slide or too late, or too slow, takes less. 0 for none: a drift hits as a ram does.' },
  { key: 'flameDamage', label: 'Burning hurts', group: 'Weapons', min: 1, max: 60, step: 1, default: 16, unit: '/s', help: 'A car the flamethrower catches burns for a while, losing this much armour a second.' },
  { key: 'flameRange', label: 'Flamethrower reach', group: 'Weapons', min: 100, max: 500, step: 10, default: 270, unit: 'px' },
  { key: 'burnSeconds', label: 'A fire burns', group: 'Weapons', min: 0.5, max: 6, step: 0.5, default: 1.5, unit: 's' },
  { key: 'mineCharges', label: 'Mines', group: 'Weapons', min: 1, max: 10, step: 1, default: 3 },
  { key: 'mineDamage', label: 'Mine damage', group: 'Weapons', min: 5, max: 200, step: 5, default: 45, help: 'A mine waits where it was dropped until the other car drives over it.' },
  { key: 'shieldSeconds', label: 'A shield lasts', group: 'Weapons', min: 1, max: 15, step: 0.5, default: 5, unit: 's' },
  { key: 'empCharges', label: 'EMP pulses', group: 'Weapons', min: 1, max: 5, step: 1, default: 1 },
  { key: 'empSeconds', label: 'An EMP stalls for', group: 'Weapons', min: 0.5, max: 5, step: 0.5, default: 1.5, unit: 's' },
  { key: 'empRadius', label: 'EMP reach', group: 'Weapons', min: 150, max: 1000, step: 25, default: 450, unit: 'px' },

  { key: 'barrelHp', label: 'A barrel takes', group: 'Barrels', min: 1, max: 100, step: 1, default: 12, unit: 'damage', help: 'Before it goes up. A ram at speed, the flamethrower or another blast sets one off whatever this is.' },
  { key: 'barrelDamage', label: 'Barrel damage', group: 'Barrels', min: 5, max: 200, step: 5, default: 50, help: 'At the middle of the blast, falling to nothing at its edge. Whoever set it off takes half, and gets the kill.' },
  { key: 'barrelRadius', label: 'Barrel blast', group: 'Barrels', min: 40, max: 400, step: 10, default: 170, unit: 'px' },
  { key: 'barrelReturn', label: 'A barrel comes back after', group: 'Barrels', min: 5, max: 120, step: 5, default: 25, unit: 's' },

  { key: 'carSpeed', label: 'Car top speed', group: 'Cars', min: 0.5, max: 3, step: 0.05, default: 1, unit: '×' },
  { key: 'carGrip', label: 'Car grip', group: 'Cars', min: 0.4, max: 2, step: 0.05, default: 1, unit: '×' },
  { key: 'zipperKick', label: 'A zipper adds', group: 'Cars', min: 0, max: 900, step: 20, default: 340, unit: 'px/s', help: 'Along its chevrons, and more than half as much again to a car that meets it off the gas.' },

  { key: 'collectToWin', label: 'Tokens to win', group: 'Collect', min: 3, max: 50, step: 1, default: 10 },
  { key: 'collectDrop', label: 'A wreck spills', group: 'Collect', min: 0, max: 100, step: 10, default: 50, unit: '%', help: 'Of the tokens it was carrying, scattered where it died for anyone to take.' },
  { key: 'tokenEvery', label: 'A token every', group: 'Collect', min: 0.5, max: 20, step: 0.5, default: 2.5, unit: 's' },
  { key: 'maxTokens', label: 'Most tokens out', group: 'Collect', min: 1, max: 40, step: 1, default: 8 },

  { key: 'haulToWin', label: 'Crates to win', group: 'Haul', min: 1, max: 30, step: 1, default: 6 },
  { key: 'crateEvery', label: 'A crate every', group: 'Haul', min: 1, max: 30, step: 0.5, default: 5, unit: 's' },
  { key: 'maxCrates', label: 'Most crates out', group: 'Haul', min: 1, max: 12, step: 1, default: 4 },
  { key: 'maxTow', label: 'Crates a car can tow', group: 'Haul', min: 1, max: 5, step: 1, default: 3 },
  { key: 'towSlow', label: 'Each crate leaves', group: 'Haul', min: 0.5, max: 1, step: 0.05, default: 0.9, unit: '× speed' },
  { key: 'crateHold', label: 'A tow line takes', group: 'Haul', min: 1, max: 100, step: 1, default: 15, unit: 'damage', help: 'Before shooting it cuts the crate, and everything behind it, loose.' },

  { key: 'flagsToWin', label: 'Captures to win', group: 'Capture the flag', min: 1, max: 10, step: 1, default: 3 },
  { key: 'flagReturn', label: 'A dropped flag goes home after', group: 'Capture the flag', min: 3, max: 60, step: 1, default: 15, unit: 's' },
  { key: 'flagDrop', label: 'A carrier drops the flag after', group: 'Capture the flag', min: 5, max: 200, step: 5, default: 40, unit: 'damage' },
  { key: 'flagSlow', label: 'Carrying the flag leaves', group: 'Capture the flag', min: 0.5, max: 1, step: 0.05, default: 0.9, unit: '× speed' },

  { key: 'baseScore', label: 'Points to win', group: 'Bases', min: 20, max: 1000, step: 10, default: 150, help: 'Each pad you hold earns a point a second.' },
  { key: 'trialLimit', label: 'A time trial is over after', group: 'Time trial', min: 20, max: 600, step: 10, default: 120, unit: 's', help: 'And fifteen seconds after the first car home, if that is sooner.' },

  { key: 'captureSeconds', label: 'Parked to take a pad', group: 'Bases', min: 0.5, max: 10, step: 0.5, default: 3, unit: 's', help: "From grey. One of the other car's takes twice as long: it goes grey on the way." },

  // Where the fixed camera stands. Measured from the middle of the arena in shares of its longer side, so it is the
  // same place, looking at the same thing, on an arena of any size or shape.
  { key: 'camX', label: 'Across from the middle', group: CAMERA_GROUP, min: -150, max: 150, step: 0.5, default: 0, unit: '%', help: "Of the arena's longer side: 0 is the middle, under 0 to the left of it, over 0 to the right." },
  { key: 'camY', label: 'Down from the middle', group: CAMERA_GROUP, min: -150, max: 150, step: 0.5, default: 76.5, unit: '%', help: "Of the arena's longer side: 0 is the middle, under 0 toward the top, over 0 toward the bottom." },
  { key: 'camHeight', label: 'Height', group: CAMERA_GROUP, min: 0.5, max: 250, step: 0.5, default: 75, unit: '%', help: "Of the arena's longer side." },
  { key: 'camTurn', label: 'Looking', group: CAMERA_GROUP, min: 0, max: 359, step: 1, default: 0, unit: '°', help: 'Clockwise from up the arena: 0 looks up it, 90 to the right, 180 down it.' },
  { key: 'camTilt', label: 'Tilted down', group: CAMERA_GROUP, min: -30, max: 89, step: 1, default: 47, unit: '°', help: 'Below level: 0 looks at the horizon, 89 straight down.' },
  { key: 'camLens', label: 'Lens', group: CAMERA_GROUP, min: 20, max: 110, step: 1, default: 42, unit: '°', help: 'How much it sees, top to bottom. A small number is a long lens, from far off.' },
]

/** The rules that place the fixed camera, which no match is played by. */
export const CAMERA_KEYS: ReadonlyArray<keyof Rules> = RULE_SPECS.filter((spec) => spec.group === CAMERA_GROUP).map((spec) => spec.key)

export function defaultRules(): Rules {
  const rules = {} as Record<string, number>
  for (const spec of RULE_SPECS) rules[spec.key] = spec.default
  return rules as unknown as Rules
}

/** Clamp anything into rules: unknown keys go, missing ones take the default. */
export function normalizeRules(input: unknown): Rules {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const rules = defaultRules() as unknown as Record<string, number>
  for (const spec of RULE_SPECS) {
    const value = Number(raw[spec.key])
    if (!Number.isFinite(value)) continue
    // Snapped to the step, so a value that arrived as 2.4000000001 is the
    // same number on both machines as the one the slider showed.
    const snapped = Math.round((value - spec.min) / spec.step) * spec.step + spec.min
    rules[spec.key] = Math.min(spec.max, Math.max(spec.min, Number(snapped.toFixed(4))))
  }
  return rules as unknown as Rules
}
