// THE CARS: seven models, each a body, a gun and five ratings.
//
// Every model rates 1 to 5 on speed, gun, armour, tank and handling, and the
// five always add up to the same STAT_BUDGET: a car strong in one place has
// given it up somewhere else. Size goes with the ratings rather than on top
// of them, and it cuts both ways: a big car is easy to hit and heavy in a
// ram, a small one hard to hit and easy to shove.
//
// A rating is turned into numbers here and nowhere else, so the Garage's
// bars and the simulation cannot disagree. These are rules: changing a
// number here changes how a match plays, so it moves RULES_VERSION.

export type GunStyle = 'rapid' | 'standard' | 'cannon'

export interface CarStats {
  /** Top speed and acceleration. */
  speed: number
  /** How fast its gun deals damage. */
  gun: number
  /** How much punishment it takes. */
  armour: number
  /** How far a full tank goes. */
  tank: number
  /** Grip, and how sharply it turns. */
  handling: number
}

export const STAT_KEYS: readonly (keyof CarStats)[] = ['speed', 'gun', 'armour', 'tank', 'handling']
export const STAT_LABELS: Record<keyof CarStats, string> = { speed: 'Speed', gun: 'Gun', armour: 'Armour', tank: 'Tank', handling: 'Handling' }
/** What every model's five ratings add up to. */
export const STAT_BUDGET = 15

export interface CarModel {
  id: string
  name: string
  /** One line for the Garage. */
  blurb: string
  stats: CarStats
  gun: GunStyle
  /** The body, in pixels: the hit box and the art both follow it. */
  length: number
  width: number
  /** How heavy, against the Buggy's 1: it decides who shoves whom in a crash. */
  mass: number
}

export const CAR_MODELS: readonly CarModel[] = [
  {
    id: 'buggy', name: 'Buggy', blurb: 'The all-rounder: nothing to fear, nothing to boast of.',
    stats: { speed: 3, gun: 3, armour: 3, tank: 3, handling: 3 }, gun: 'standard', length: 68, width: 36, mass: 1,
  },
  {
    id: 'hornet', name: 'Hornet', blurb: 'Small, quick and nimble, and hard to hit. A pea-shooter and paper armour.',
    stats: { speed: 5, gun: 2, armour: 1, tank: 2, handling: 5 }, gun: 'standard', length: 54, width: 30, mass: 0.7,
  },
  {
    id: 'brute', name: 'Brute', blurb: 'An armoured truck with a cannon. Slow to get going, slower to turn, hard to stop.',
    stats: { speed: 1, gun: 4, armour: 5, tank: 4, handling: 1 }, gun: 'cannon', length: 82, width: 44, mass: 1.7,
  },
  {
    id: 'interceptor', name: 'Interceptor', blurb: 'Long, low and the fastest thing on wheels, on a tank the size of a lunchbox: it lives from can to can.',
    stats: { speed: 5, gun: 3, armour: 3, tank: 1, handling: 3 }, gun: 'standard', length: 74, width: 34, mass: 1,
  },
  {
    id: 'rally', name: 'Rally', blurb: 'Sticks to any ground and goes where it is pointed. Light, with a light gun.',
    stats: { speed: 4, gun: 2, armour: 2, tank: 3, handling: 4 }, gun: 'standard', length: 62, width: 34, mass: 0.9,
  },
  {
    id: 'tanker', name: 'Tanker', blurb: 'A fuel truck: gas to spare, thick plating and a rapid-fire gun. Slow, and a big target.',
    stats: { speed: 2, gun: 3, armour: 4, tank: 4, handling: 2 }, gun: 'rapid', length: 78, width: 38, mass: 1.4,
  },
  {
    id: 'striker', name: 'Striker', blurb: 'A gun with a car under it: a minigun that shreds what is in front. Thin plating, and a thirst.',
    stats: { speed: 3, gun: 5, armour: 2, tank: 2, handling: 3 }, gun: 'rapid', length: 64, width: 36, mass: 0.95,
  },
]

export const DEFAULT_MODEL = 0

/** Clamp anything to a model's index. */
export function normalizeModel(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : DEFAULT_MODEL
  return n >= 0 && n < CAR_MODELS.length ? n : DEFAULT_MODEL
}

export const modelOf = (index: number): CarModel => CAR_MODELS[normalizeModel(index)]!

/**
 * How many paint jobs a car can wear: 0 is its side's own colour, then the
 * eight schemes the renderer names and mixes (render/art.ts, PAINTS). Paint
 * changes nothing about how a car plays; the match carries it only so that
 * both machines draw each car the same.
 */
export const PAINT_COUNT = 9

/** Clamp anything to a paint job's index: its side's colour for anything else. */
export function normalizePaint(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0
  return n >= 0 && n < PAINT_COUNT ? n : 0
}

// -- ratings into numbers ----------------------------------------------------------
//
// Each is a factor on the Buggy's (and the Rules page's) number, 1 at a
// rating of 3.

const step = (rating: number, each: number): number => 1 + (rating - 3) * each

/** Top speed and engine power. */
export const speedFactor = (model: CarModel): number => step(model.stats.speed, 0.12)
/** Armour: the most it holds. */
export const armourFactor = (model: CarModel): number => step(model.stats.armour, 0.15)
/** The tank's size: a bigger one burns less of its share a second, and a can fills less of it. */
export const tankFactor = (model: CarModel): number => step(model.stats.tank, 0.25)
/** Grip and steering. */
export const handlingFactor = (model: CarModel): number => step(model.stats.handling, 0.15)
/** Damage a second from the gun, before its style. */
export const gunFactor = (model: CarModel): number => step(model.stats.gun, 0.18)

export interface GunSpec {
  /** Ticks between shots, against the Rules page's. */
  cooldown: number
  /** Damage a hit, against the Rules page's. */
  damage: number
  /** How fast the bullet goes, against the Rules page's. */
  speed: number
  /** How hard a hit shoves. */
  shove: number
  /** Drawn size of the bullet. */
  size: number
}

/**
 * The three guns. Rapid fire spreads the same damage over more, lighter
 * rounds; a cannon puts it in one heavy, slower shell that shoves what it
 * hits. A cannon's shell is a little better per second, as it misses more.
 */
export const GUN_STYLES: Record<GunStyle, GunSpec & { name: string }> = {
  rapid: { name: 'Rapid fire', cooldown: 0.5, damage: 0.52, speed: 1.08, shove: 0.6, size: 0.8 },
  standard: { name: 'Machine gun', cooldown: 1, damage: 1, speed: 1, shove: 1, size: 1 },
  cannon: { name: 'Cannon', cooldown: 2.6, damage: 2.5, speed: 0.8, shove: 5, size: 2.2 },
}
