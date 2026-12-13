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

export const RULES_VERSION = 1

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
  carSpeed: number
  carGrip: number
}

export const RULE_SPECS: readonly RuleSpec[] = [
  { key: 'killsToWin', label: 'Kills to win', group: 'Match', min: 1, max: 30, step: 1, default: 5 },
  { key: 'timeLimit', label: 'Time limit', group: 'Match', min: 0, max: 30, step: 1, default: 6, unit: 'min', help: '0 for none. At the whistle the most kills wins; a tie plays on to the next kill.' },
  { key: 'maxHealth', label: 'Armour', group: 'Match', min: 20, max: 400, step: 10, default: 100 },
  { key: 'respawnSeconds', label: 'Respawn wait', group: 'Match', min: 1, max: 10, step: 0.5, default: 3, unit: 's' },

  { key: 'startFuel', label: 'Starting fuel', group: 'Fuel', min: 10, max: 100, step: 5, default: 100, unit: '%' },
  { key: 'throttleBurn', label: 'Burn on the gas', group: 'Fuel', min: 0, max: 10, step: 0.1, default: 2.4, unit: '%/s', help: 'A full tank on the floor lasts 100 ÷ (this + idle) seconds.' },
  { key: 'idleBurn', label: 'Burn idling', group: 'Fuel', min: 0, max: 5, step: 0.1, default: 0.3, unit: '%/s' },
  { key: 'canFuel', label: 'Gas can fills', group: 'Fuel', min: 5, max: 100, step: 5, default: 45, unit: '%' },
  { key: 'gasEvery', label: 'A gas can every', group: 'Fuel', min: 1, max: 30, step: 0.5, default: 4, unit: 's' },
  { key: 'maxGas', label: 'Most gas cans out', group: 'Fuel', min: 1, max: 30, step: 1, default: 7 },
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

  { key: 'carSpeed', label: 'Car top speed', group: 'Cars', min: 0.5, max: 2, step: 0.05, default: 1, unit: '×' },
  { key: 'carGrip', label: 'Car grip', group: 'Cars', min: 0.4, max: 2, step: 0.05, default: 1, unit: '×' },
]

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
