// WHAT ONE MATCH IS BUILT FROM: an arena, a way to win, and the rules. Online, the host's
// choice travels to the joiner as the session's payload, and both machines
// normalize it here, the same way, before building the same match from it.

import { normalizeArena, type ArenaDoc } from './arena.js'
import { quarryArena } from './arenas.js'
import { modeInfo, normalizeMode, type GameMode } from './modes.js'
import { normalizeRules, type Rules } from './rules.js'
import { createMatch, normalizeCars, type State } from './sim.js'
import { normalizeModel, normalizePaint } from './cars.js'

export interface MatchSetup {
  arena: ArenaDoc
  mode: GameMode
  rules: Rules
  /** How many cars: two players, and the computer drives the rest. Online it is always two. */
  cars: number
  /** Each seat's car model. Online each machine sends its own in the countdown, over these. */
  models: number[]
  /** Each seat's paint job, the same way: 0, its side's colour, for any left out. */
  paints: number[]
}

export function normalizeSetup(input: unknown): MatchSetup {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const mode = normalizeMode(raw.mode)
  return {
    arena: raw.arena ? normalizeArena(raw.arena) : quarryArena(),
    mode,
    rules: normalizeRules(raw.rules),
    cars: normalizeCars(raw.cars, mode),
    models: Array.isArray(raw.models) ? raw.models.slice(0, 6).map(normalizeModel) : [],
    paints: Array.isArray(raw.paints) ? raw.paints.slice(0, 6).map(normalizePaint) : [],
  }
}

export function buildMatch(seed: number, setup: MatchSetup): State {
  return createMatch(seed, setup)
}

/** One line for a lobby list: what, where, and to how many. */
export function describeSetup(setup: MatchSetup): string {
  const info = modeInfo(setup.mode)
  if (setup.mode === 'trial') return `${info.name} · ${setup.arena.name}`
  const limit = setup.rules.timeLimit > 0 ? `, ${setup.rules.timeLimit} min` : ''
  return `${info.name} · ${setup.arena.name} · first to ${info.target(setup.rules)} ${info.unit.toLowerCase()}${limit}`
}
