// The time-trial courses that come with the game, painted by code like the
// arenas (`arenas.ts`). Each is an ordinary arena document: small, with one
// starting spot that matters, and whatever its trial asks for laid on it:
// gates to drive through in order, crates to tow to the red base, tokens to
// sweep up. The numbers behind the jumps are in sim.ts (`RAMP_LIFT`): a car
// clears a wall from about 580 px/s, and a five-tile pit from about 600.

import { normalizeArena, type ArenaDoc, type Spot } from './arena.js'
import { Painter, at, spot, type BuiltinArena } from './arenas.js'

const aimed = (kind: 'zipper' | 'ramp', col: number, row: number, angle: number): Spot => ({ kind, ...at(col, row), angle })
/** Both starting spots on the one place: a trial starts every car there. */
const start = (col: number, row: number, angle: number) => [{ ...at(col, row), angle }, { ...at(col, row), angle }]

/**
 * The Slalom. A strip of tarmac with six walls across it, each open at the
 * other end from the last, and a gate in every gap.
 */
export function slalomCourse(): ArenaDoc {
  const cols = 80
  const rows = 24
  const p = new Painter(cols, rows, 't')
  p.border(2, '#')
  const spots: Spot[] = [aimed('zipper', 9, 12, 0)]
  for (let i = 0; i < 6; i += 1) {
    const col = 16 + i * 10
    const low = i % 2 === 0
    // Open at the bottom, then at the top, and so on down the strip.
    if (low) p.rect(col, 2, col, 12, 'c')
    else p.rect(col, 11, col, 21, 'c')
    spots.push(spot('gate', col, low ? 17 : 6))
  }
  spots.push(aimed('zipper', 70, 9, 0), spot('gate', 75, 12))
  return normalizeArena({ name: 'The Slalom', cols, rows, base: 't', ground: p.ground(), spawns: start(5, 12, 0), spots })
}

/**
 * The Crate Run. Two crates at the far end, one up each side of a ridge,
 * and the base you start in to bring them back to. The zippers point away
 * from home: a help going out, and in the way coming back.
 */
export function crateCourse(): ArenaDoc {
  const cols = 58
  const rows = 36
  const p = new Painter(cols, rows, 'd')
  p.border(2, '#')
  p.rect(26, 10, 30, 25, '#')
  p.ellipse(42, 9, 5, 3, 'w')
  p.ellipse(42, 27, 5, 3, 's')
  p.rect(38, 17, 39, 18, 'c')
  p.rect(48, 14, 49, 21, '#')
  p.line(10, 15, 24, 7, 3, 't')
  p.line(10, 21, 24, 29, 3, 't')
  return normalizeArena({
    name: 'The Crate Run',
    cols,
    rows,
    base: 'd',
    ground: p.ground(),
    spawns: start(8, 18, 0),
    spots: [
      spot('base1', 8, 18),
      spot('crate', 47, 8),
      spot('crate', 47, 28),
      aimed('zipper', 17, 11, 330),
      aimed('zipper', 17, 25, 30),
    ],
  })
}

/**
 * The Leap. Out along the top road over a moat, round the far end, and back
 * along the bottom road over a wall. Grass everywhere else, to hold back
 * anyone who leaves the road, and a zipper before each ramp.
 */
export function leapCourse(): ArenaDoc {
  const cols = 84
  const rows = 32
  const p = new Painter(cols, rows, 'g')
  p.border(2, '#')
  p.rect(2, 5, 81, 11, 't')
  p.rect(2, 20, 81, 26, 't')
  p.rect(67, 5, 81, 26, 't')
  // The ridge between the two roads, open at the far end.
  p.rect(2, 14, 66, 17, '#')
  // The moat across the top road, and the wall across the bottom one.
  p.rect(24, 2, 28, 13, 'p')
  p.rect(44, 18, 44, 29, 'c')
  return normalizeArena({
    name: 'The Leap',
    cols,
    rows,
    base: 'g',
    ground: p.ground(),
    spawns: start(5, 8, 0),
    spots: [
      aimed('zipper', 11, 8, 0),
      aimed('ramp', 21, 8, 0),
      spot('gate', 40, 8),
      spot('gate', 74, 16),
      aimed('zipper', 62, 23, 180),
      aimed('ramp', 48, 23, 180),
      spot('gate', 34, 23),
      spot('gate', 8, 23),
    ],
  })
}

/** The Ice Sweep. Eight tokens on a frozen pond, with boulders to slide into. */
export function iceCourse(): ArenaDoc {
  const cols = 46
  const rows = 32
  const p = new Painter(cols, rows, 'd')
  p.border(2, '#')
  p.ellipse(24, 16, 16, 11, 'i')
  p.rect(19, 12, 20, 13, '#')
  p.rect(28, 19, 29, 20, '#')
  p.rect(27, 11, 27, 11, '#')
  return normalizeArena({
    name: 'The Ice Sweep',
    cols,
    rows,
    base: 'd',
    ground: p.ground(),
    spawns: start(5, 16, 0),
    spots: [
      spot('token', 14, 11), spot('token', 24, 8), spot('token', 33, 11), spot('token', 36, 16),
      spot('token', 33, 21), spot('token', 24, 24), spot('token', 14, 21), spot('token', 24, 16),
    ],
  })
}

export const TRIAL_COURSES: readonly BuiltinArena[] = [
  { id: 'slalom', name: 'The Slalom', summary: 'Six walls across a strip of tarmac, and a gate in every gap', make: slalomCourse },
  { id: 'leap', name: 'The Leap', summary: 'Out over a moat and back over a wall: two ramps, two zippers, four gates', make: leapCourse },
  { id: 'crate-run', name: 'The Crate Run', summary: 'Two crates at the far end of a ridge, and home to bring them to', make: crateCourse },
  { id: 'ice-sweep', name: 'The Ice Sweep', summary: 'Eight tokens on a frozen pond', make: iceCourse },
]
