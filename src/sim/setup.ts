// WHAT ONE MATCH IS BUILT FROM: an arena and the rules. Online, the host's
// choice travels to the joiner as the session's payload, and both machines
// normalize it here, the same way, before building the same match from it.

import { normalizeArena, type ArenaDoc } from './arena.js'
import { quarryArena } from './arenas.js'
import { normalizeRules, type Rules } from './rules.js'
import { createMatch, type State } from './sim.js'

export interface MatchSetup {
  arena: ArenaDoc
  rules: Rules
}

export function normalizeSetup(input: unknown): MatchSetup {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  return {
    arena: raw.arena ? normalizeArena(raw.arena) : quarryArena(),
    rules: normalizeRules(raw.rules),
  }
}

export function buildMatch(seed: number, setup: MatchSetup): State {
  return createMatch(seed, setup)
}

/** One line for a lobby list: where, and to how many. */
export function describeSetup(setup: MatchSetup): string {
  const limit = setup.rules.timeLimit > 0 ? `, ${setup.rules.timeLimit} min` : ''
  return `${setup.arena.name} · first to ${setup.rules.killsToWin}${limit}`
}
