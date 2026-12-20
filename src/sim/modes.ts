// THE WAYS TO WIN. Every mode is the same match — the same cars, weapons,
// fuel and arena — with a different score. Kills still matter in all of
// them: a wrecked car drops what it carries and sits out the respawn wait.
//
// This file says what each mode is called and what its score counts; the
// simulation (`sim.ts`) runs it and `objectiveFor` says, for anyone who asks,
// where a car should be going.

import type { Rules } from './rules.js'

export type GameMode = 'deathmatch' | 'collect' | 'haul' | 'flag' | 'bases' | 'trial'

export interface ModeInfo {
  id: GameMode
  name: string
  /** One line for the menu and the help. */
  summary: string
  /** What the score counts, for the HUD's label: "Kills", "Tokens". */
  unit: string
  /** The score that wins. */
  target(rules: Rules): number
}

export const GAME_MODES: readonly ModeInfo[] = [
  {
    id: 'deathmatch',
    name: 'Deathmatch',
    summary: 'Wreck the other car. First to the kill count wins.',
    unit: 'Kills',
    target: (rules) => rules.killsToWin,
  },
  {
    id: 'collect',
    name: 'Collect',
    summary: 'Pick up tokens. Wreck the other car and it spills some of what it has.',
    unit: 'Tokens',
    target: (rules) => rules.collectToWin,
  },
  {
    id: 'haul',
    name: 'Haul it home',
    summary: 'Tow crates to your base. Shoot the other car’s tow line to cut its crates loose.',
    unit: 'Crates',
    target: (rules) => rules.haulToWin,
  },
  {
    id: 'flag',
    name: 'Capture the flag',
    summary: 'Take their flag to your base while yours is still at home.',
    unit: 'Flags',
    target: (rules) => rules.flagsToWin,
  },
  {
    id: 'bases',
    name: 'Control the bases',
    summary: 'Park on a pad to turn it your colour. Every pad you hold scores.',
    unit: 'Points',
    target: (rules) => rules.baseScore,
  },
  {
    // Not a fight at all: a short course against the clock. Every car has the
    // course to itself (its own crates and tokens, and the others to drive
    // through), there are no weapons, and the fastest time wins.
    id: 'trial',
    name: 'Time trial',
    summary: 'A short course against the clock: through the gates, home with the crates. Every car gets the same course to itself, and the best time wins.',
    unit: 'Time',
    target: () => 0,
  },
]

export const DEFAULT_MODE: GameMode = 'deathmatch'

export function modeInfo(mode: GameMode): ModeInfo {
  return GAME_MODES.find((info) => info.id === mode) ?? GAME_MODES[0]!
}

export function normalizeMode(input: unknown): GameMode {
  return GAME_MODES.some((info) => info.id === input) ? (input as GameMode) : DEFAULT_MODE
}
