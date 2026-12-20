// The arenas that come with the game, painted by code.
//
// Each one is an ordinary arena document, exactly what the editor saves, so
// it opens in the editor, travels to the other player and builds the same
// way as one somebody painted. Painting here is a few shapes on a grid and
// a fixed list of boulders: no randomness, so the same arena every time.

import { TILE, encodeGround, groundIndex, normalizeArena, type ArenaDoc, type Spot } from './arena.js'

export class Painter {
  readonly cells: Uint8Array
  /**
   * A twin painter paints every tile twice: where it is asked, and turned
   * half round the middle. Half an arena painted is the whole of it, and
   * neither car's side is the better one.
   */
  constructor(readonly cols: number, readonly rows: number, base: string, readonly twin = false) {
    this.cells = new Uint8Array(cols * rows).fill(groundIndex(base))
  }
  set(col: number, row: number, char: string): void {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return
    this.cells[row * this.cols + col] = groundIndex(char)
    if (this.twin) this.cells[(this.rows - 1 - row) * this.cols + (this.cols - 1 - col)] = groundIndex(char)
  }
  rect(c0: number, r0: number, c1: number, r1: number, char: string): void {
    for (let row = r0; row <= r1; row += 1) for (let col = c0; col <= c1; col += 1) this.set(col, row, char)
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, char: string): void {
    for (let row = Math.floor(cy - ry); row <= Math.ceil(cy + ry); row += 1) {
      for (let col = Math.floor(cx - rx); col <= Math.ceil(cx + rx); col += 1) {
        const dx = (col + 0.5 - cx) / rx
        const dy = (row + 0.5 - cy) / ry
        if (dx * dx + dy * dy <= 1) this.set(col, row, char)
      }
    }
  }
  /** A thick line from one tile to another, for paths and walls. */
  line(c0: number, r0: number, c1: number, r1: number, thick: number, char: string): void {
    const steps = Math.max(Math.abs(c1 - c0), Math.abs(r1 - r0), 1)
    const half = (thick - 1) / 2
    for (let i = 0; i <= steps; i += 1) {
      const c = c0 + ((c1 - c0) * i) / steps
      const r = r0 + ((r1 - r0) * i) / steps
      this.rect(Math.round(c - half), Math.round(r - half), Math.round(c + half), Math.round(r + half), char)
    }
  }
  /** A running-track shape: a rectangle `half` either side of the middle, with round ends of radius `r`. */
  stadium(cx: number, cy: number, half: number, r: number, char: string): void {
    for (let row = Math.floor(cy - r); row <= Math.ceil(cy + r); row += 1) {
      for (let col = Math.floor(cx - half - r); col <= Math.ceil(cx + half + r); col += 1) {
        const dx = Math.max(0, Math.abs(col + 0.5 - cx) - half)
        const dy = row + 0.5 - cy
        if (dx * dx + dy * dy <= r * r) this.set(col, row, char)
      }
    }
  }
  border(thick: number, char: string): void {
    this.rect(0, 0, this.cols - 1, thick - 1, char)
    this.rect(0, this.rows - thick, this.cols - 1, this.rows - 1, char)
    this.rect(0, 0, thick - 1, this.rows - 1, char)
    this.rect(this.cols - thick, 0, this.cols - 1, this.rows - 1, char)
  }
  ground(): string[] {
    return encodeGround(this.cells, this.cols, this.rows)
  }
}

export const at = (col: number, row: number) => ({ x: Math.round((col + 0.5) * TILE), y: Math.round((row + 0.5) * TILE) })
export const spot = (kind: Spot['kind'], col: number, row: number): Spot => ({ kind, ...at(col, row) })

/** A spot and its twin, turned half round the middle of an arena `cols` by `rows`. */
const twins = (cols: number, rows: number) => (kind: Spot['kind'], col: number, row: number): Spot[] => [
  spot(kind, col, row),
  spot(kind, cols - 1 - col, rows - 1 - row),
]

/**
 * The Quarry. Open dirt with meadows, a car park, dunes and an ice pond, and
 * in the middle a hill of rock with one narrow, crooked way in: at the end
 * of it, the shrine, and in a bases match the pad worth fighting over.
 */
export function quarryArena(): ArenaDoc {
  const cols = 160
  const rows = 110
  const p = new Painter(cols, rows, 'd')

  p.ellipse(30, 22, 20, 11, 'g')
  p.ellipse(132, 90, 22, 12, 'g')
  p.ellipse(22, 88, 14, 10, 'g')
  p.ellipse(138, 18, 12, 7, 'g')

  // The car park, with rows of concrete stops to weave through.
  p.rect(56, 6, 104, 22, 't')
  for (let col = 60; col <= 100; col += 8) p.rect(col, 11, col + 3, 11, 'c')
  for (let col = 64; col <= 96; col += 8) p.rect(col, 17, col + 3, 17, 'c')

  p.ellipse(122, 40, 15, 8, 's')
  p.ellipse(42, 58, 10, 6, 's')
  p.ellipse(80, 96, 16, 8, 'i')
  p.ellipse(108, 72, 4, 3, 'w')
  p.ellipse(28, 44, 5, 3, 'w')
  p.ellipse(60, 80, 3, 2, 'w')
  p.ellipse(140, 60, 4, 3, 'o')
  p.ellipse(14, 60, 3, 3, 'p')
  p.ellipse(150, 40, 3, 2, 'p')

  // A tarmac strip across the south-west, for anyone who wants to go fast.
  p.line(8, 104, 60, 74, 3, 't')

  // The hill and its crooked way in, from the west.
  p.ellipse(80, 55, 17, 13, '#')
  p.line(60, 55, 69, 55, 3, 'd')
  p.line(69, 55, 69, 48, 3, 'd')
  p.line(69, 48, 76, 48, 3, 'd')
  p.line(76, 48, 76, 55, 3, 'd')
  p.ellipse(81, 55, 5.5, 5, 'd')

  // Boulders, a fixed list, so the arena is the same every time.
  const boulders: Array<[number, number, number, number]> = [
    [18, 34, 2.5, 2], [40, 12, 3, 2], [48, 36, 2, 3], [24, 70, 3, 2.5], [44, 92, 2.5, 2],
    [108, 30, 3, 2], [116, 56, 2, 3.5], [126, 72, 3, 2], [146, 80, 2.5, 2.5], [102, 88, 3, 2],
    [62, 66, 2, 2], [98, 42, 2, 2.5], [134, 102, 3, 2], [8, 16, 2, 2], [150, 8, 3, 2],
    [36, 102, 2, 2], [112, 102, 2, 1.5], [70, 30, 2.5, 1.5], [92, 30, 2.5, 1.5], [156, 93, 2, 2],
  ]
  for (const [cx, cy, rx, ry] of boulders) p.ellipse(cx, cy, rx, ry, '#')
  // Two concrete walls to hide behind in the open.
  p.rect(34, 76, 35, 82, 'c')
  p.rect(124, 26, 130, 27, 'c')
  p.border(2, '#')

  return normalizeArena({
    name: 'The Quarry',
    cols,
    rows,
    base: 'd',
    ground: p.ground(),
    spawns: [
      { ...at(10, 10), angle: 30 },
      { ...at(149, 99), angle: 210 },
    ],
    spots: [
      spot('shrine', 81, 55),
      spot('power', 30, 22), spot('power', 80, 14), spot('power', 132, 90), spot('power', 122, 40),
      spot('power', 42, 58), spot('power', 80, 96), spot('power', 20, 96), spot('power', 140, 12),
      spot('power', 108, 60), spot('power', 54, 40), spot('power', 100, 104), spot('power', 145, 68),
      spot('gas', 14, 28), spot('gas', 50, 24), spot('gas', 110, 14), spot('gas', 146, 30),
      spot('gas', 128, 64), spot('gas', 96, 80), spot('gas', 60, 100), spot('gas', 30, 76),
      spot('gas', 12, 50), spot('gas', 150, 90), spot('gas', 80, 76), spot('gas', 80, 34),
      // The other ways to win, in pairs turned half round the middle, so
      // neither car's side of the quarry is the better one.
      spot('base1', 14, 14), spot('base2', 145, 95),
      spot('crate', 60, 30), spot('crate', 100, 80), spot('crate', 110, 42), spot('crate', 50, 68),
      spot('pad', 81, 55), spot('pad', 44, 30), spot('pad', 115, 79), spot('pad', 124, 22), spot('pad', 35, 87),
      // Barrels, in pairs turned half round the middle too: at the way into the hill, by the car park, in the meadow.
      ...twins(cols, rows)('barrel', 57, 51), ...twins(cols, rows)('barrel', 57, 59),
      ...twins(cols, rows)('barrel', 106, 13), ...twins(cols, rows)('barrel', 106, 16),
      ...twins(cols, rows)('barrel', 36, 31), ...twins(cols, rows)('barrel', 38, 30),
    ],
  })
}

/**
 * Frozen Lake. A great sheet of ice ringed by a tarmac road, pine-dark
 * grass and rocks; on an island of rock in the middle of the ice, reached
 * by one concrete causeway, the shrine.
 */
export function frozenLakeArena(): ArenaDoc {
  const cols = 150
  const rows = 104
  const p = new Painter(cols, rows, 'd')
  p.ellipse(75, 52, 52, 34, 't')
  p.ellipse(75, 52, 47, 29, 'd')
  p.ellipse(75, 52, 44, 26, 'i')
  p.ellipse(75, 52, 11, 9, '#')
  p.ellipse(75, 52, 4.5, 4, 'd')
  // The causeway: a narrow strip of dirt out across the ice, then through the rock.
  p.line(75, 26, 75, 49, 3, 'd')

  p.ellipse(14, 14, 10, 8, 'g')
  p.ellipse(136, 90, 10, 8, 'g')
  p.ellipse(136, 14, 9, 7, 's')
  p.ellipse(14, 90, 9, 7, 's')
  p.ellipse(46, 40, 3, 2, 'w')
  p.ellipse(104, 64, 3, 2, 'w')
  const rocks: Array<[number, number, number, number]> = [
    [30, 8, 3, 2], [120, 8, 3, 2], [30, 96, 3, 2], [120, 96, 3, 2], [8, 52, 2, 4], [142, 52, 2, 4],
    [52, 60, 2, 2], [98, 44, 2, 2], [60, 38, 1.5, 1.5], [90, 66, 1.5, 1.5],
  ]
  for (const [cx, cy, rx, ry] of rocks) p.ellipse(cx, cy, rx, ry, '#')
  p.border(2, '#')

  return normalizeArena({
    name: 'Frozen Lake',
    cols,
    rows,
    base: 'd',
    ground: p.ground(),
    spawns: [
      { ...at(10, 52), angle: -90 },
      { ...at(139, 52), angle: 90 },
    ],
    spots: [
      spot('shrine', 75, 52),
      spot('power', 75, 20), spot('power', 75, 86), spot('power', 24, 52), spot('power', 126, 52),
      spot('power', 40, 30), spot('power', 110, 74), spot('power', 40, 74), spot('power', 110, 30),
      spot('gas', 14, 30), spot('gas', 136, 30), spot('gas', 14, 74), spot('gas', 136, 74),
      spot('gas', 50, 8), spot('gas', 100, 8), spot('gas', 50, 96), spot('gas', 100, 96),
      spot('gas', 60, 52), spot('gas', 90, 52),
      spot('base1', 18, 52), spot('base2', 131, 52),
      spot('crate', 60, 30), spot('crate', 89, 73), spot('crate', 89, 30), spot('crate', 60, 73),
      spot('pad', 75, 52), spot('pad', 40, 52), spot('pad', 109, 52), spot('pad', 55, 16), spot('pad', 94, 87),
      // Barrels either side of the causeway's end, on the road, and out on the grass.
      ...twins(cols, rows)('barrel', 72, 23), ...twins(cols, rows)('barrel', 78, 23),
      ...twins(cols, rows)('barrel', 30, 40), ...twins(cols, rows)('barrel', 31, 42),
      ...twins(cols, rows)('barrel', 20, 20),
    ],
  })
}

/**
 * The Docks. A tarmac quay with dock basins cut into it (drive off the edge
 * and you are in the harbour), a yard of stacked containers to weave
 * between, cranes on the quay and oil on the ground. In the middle a
 * warehouse with a door at each end and a wall inside each door: the
 * shrine is round the back of it.
 */
export function docksArena(): ArenaDoc {
  const cols = 160
  const rows = 110
  const p = new Painter(cols, rows, 't', true)
  const pair = twins(cols, rows)

  // The far quay is the other half of everything here: the painter twins it.
  p.rect(2, 40, 22, 50, 'g')
  p.line(2, 44, 58, 44, 2, 'd')
  p.ellipse(60, 12, 6, 4, 's')
  p.ellipse(132, 10, 5, 3, 's')
  p.ellipse(56, 30, 3, 2, 'o')
  p.ellipse(122, 52, 2.5, 2, 'o')
  p.ellipse(30, 62, 2, 1.5, 'o')

  // Two dock basins in the north quay, with cranes along their edges.
  p.rect(18, 2, 44, 13, 'p')
  p.rect(92, 2, 108, 9, 'p')
  for (const col of [18, 28, 38]) p.rect(col, 16, col + 1, 17, 'c')
  for (const col of [94, 104]) p.rect(col, 12, col + 1, 13, 'c')

  // The container yard: stacks two tiles deep with lanes between, a few gone.
  const gone = new Set(['110,20', '130,32', '120,38', '140,26'])
  for (let col = 104; col <= 144; col += 10) {
    for (let row = 20; row <= 38; row += 6) {
      if (!gone.has(`${col},${row}`)) p.rect(col, row, col + 5, row + 1, 'c')
    }
  }

  // The warehouse: a dirt floor, concrete walls, a door near the top of the
  // west wall and an inner wall that makes you go round the bottom of it.
  p.rect(66, 46, 93, 63, 'd')
  p.rect(66, 46, 93, 46, 'c')
  p.rect(66, 46, 67, 63, 'c')
  p.rect(66, 48, 67, 51, 'd')
  p.rect(72, 46, 73, 58, 'c')
  p.ellipse(80, 50, 2, 1.5, 'o')
  // Barriers out on the open quay, to break up a straight run at someone.
  p.rect(36, 22, 37, 30, 'c')
  p.rect(84, 30, 91, 31, 'c')
  p.rect(128, 62, 129, 68, 'c')
  p.border(2, '#')

  return normalizeArena({
    name: 'The Docks',
    cols,
    rows,
    base: 't',
    ground: p.ground(),
    spawns: [
      { ...at(8, 28), angle: 0 },
      { ...at(cols - 9, rows - 29), angle: 180 },
    ],
    spots: [
      spot('shrine', 80, 55),
      ...pair('power', 50, 22), ...pair('power', 84, 14), ...pair('power', 124, 44), ...pair('power', 30, 56),
      ...pair('power', 150, 14), ...pair('power', 100, 30),
      ...pair('gas', 12, 16), ...pair('gas', 66, 24), ...pair('gas', 116, 10), ...pair('gas', 152, 44),
      ...pair('gas', 46, 36), ...pair('gas', 108, 42),
      spot('base1', 14, 30), spot('base2', cols - 15, rows - 31),
      ...pair('crate', 40, 50), ...pair('crate', 128, 14),
      spot('pad', 80, 55), ...pair('pad', 56, 18), ...pair('pad', 138, 44),
      // Fuel drums in the container yard, outside the warehouse door and out on the quay.
      ...pair('barrel', 111, 21), ...pair('barrel', 111, 24),
      ...pair('barrel', 63, 49), ...pair('barrel', 63, 52),
      ...pair('barrel', 40, 40), ...pair('barrel', 42, 41),
    ],
  })
}

/**
 * Red Canyon. Rock mesas with dry washes winding between them, sand in the
 * bottoms and mud where the water stood, a crack or two to keep clear of,
 * and open plains at either end. The shrine sits in a hollow in the middle
 * mesa, down a slot that doubles back on itself.
 */
export function redCanyonArena(): ArenaDoc {
  const cols = 170
  const rows = 110
  const p = new Painter(cols, rows, 'd', true)
  const pair = twins(cols, rows)

  // The dry lakes at either end, where the cars start.
  p.ellipse(16, 55, 9, 22, 's')

  // The mesas. Each one is twinned across the middle.
  const mesas: Array<[number, number, number, number]> = [
    [44, 20, 15, 11], [90, 16, 17, 8], [138, 26, 13, 12], [62, 46, 6, 8], [116, 48, 7, 5],
    [26, 92, 5, 4], [70, 30, 3, 3], [106, 32, 3, 4], [150, 50, 3, 5],
  ]
  for (const [cx, cy, rx, ry] of mesas) p.ellipse(cx, cy, rx, ry, '#')

  // Washes down the canyon floors, and mud where the water lay last.
  p.line(26, 38, 54, 36, 4, 's')
  p.line(60, 6, 120, 5, 3, 's')
  p.line(124, 40, 150, 36, 3, 's')
  p.ellipse(90, 30, 5, 2.5, 'w')
  p.ellipse(52, 34, 3, 2, 'w')
  p.ellipse(158, 22, 3, 3, 'w')

  // Cracks in the ground: fall in and that car is done.
  p.line(76, 38, 80, 34, 2, 'p')
  p.line(126, 62, 130, 66, 2, 'p')
  p.rect(30, 4, 31, 6, 'p')

  // The middle mesa and its slot: in from the west, a dog-leg, and the hollow.
  p.ellipse(85, 55, 17, 12, '#')
  p.line(66, 51, 76, 51, 3, 'd')
  p.line(76, 51, 76, 57, 3, 'd')
  p.line(76, 57, 82, 57, 3, 'd')
  p.ellipse(85, 55, 5.5, 4.5, 'd')
  p.border(2, '#')

  return normalizeArena({
    name: 'Red Canyon',
    cols,
    rows,
    base: 'd',
    ground: p.ground(),
    spawns: [
      { ...at(8, 54), angle: -90 },
      { ...at(cols - 9, rows - 55), angle: 90 },
    ],
    spots: [
      spot('shrine', 84, 54),
      ...pair('power', 16, 40), ...pair('power', 44, 36), ...pair('power', 90, 26), ...pair('power', 120, 8),
      ...pair('power', 150, 34), ...pair('power', 66, 62),
      ...pair('gas', 10, 20), ...pair('gas', 30, 64), ...pair('gas', 70, 8), ...pair('gas', 114, 38),
      ...pair('gas', 160, 10), ...pair('gas', 100, 46),
      spot('base1', 14, 56), spot('base2', cols - 15, rows - 57),
      ...pair('crate', 44, 50), ...pair('crate', 124, 20),
      spot('pad', 84, 54), ...pair('pad', 40, 66), ...pair('pad', 140, 42),
      // Barrels in the wash, at the mouth of the slot, and on the dry lake.
      ...pair('barrel', 54, 39), ...pair('barrel', 55, 37),
      ...pair('barrel', 62, 58), ...pair('barrel', 64, 59),
      ...pair('barrel', 24, 30),
    ],
  })
}

/**
 * The Speedway. A tarmac oval inside a concrete wall, with gravel at the
 * ends for anyone who brakes late, a pit lane and car parks outside, and
 * four gaps through the inner wall to the infield. In the middle of the
 * infield the race control tower, and in it the shrine.
 */
export function speedwayArena(): ArenaDoc {
  const cols = 170
  const rows = 104
  const p = new Painter(cols, rows, 'g', true)
  const pair = twins(cols, rows)
  const cx = cols / 2
  const cy = rows / 2

  // Gravel traps beyond the ends, then the track over them.
  p.ellipse(14, cy, 11, 30, 's')
  p.stadium(cx, cy, 38, 38, 't')
  // The outer wall, with a gap at each end of the pit lane.
  p.stadium(cx, cy, 38, 39, 'c')
  p.stadium(cx, cy, 38, 38, 't')
  // The pit lane above the top straight, and its garages.
  p.rect(50, 7, 120, 11, 't')
  for (let col = 54; col <= 114; col += 8) p.rect(col, 4, col + 5, 5, 'c')
  p.rect(48, 7, 52, 14, 't')
  p.rect(118, 7, 122, 14, 't')
  // The infield and the inner wall, with two gaps on this side.
  p.stadium(cx, cy, 38, 29, 'c')
  p.stadium(cx, cy, 38, 28, 'g')
  p.rect(60, 21, 63, 25, 't')
  p.rect(16, 50, 20, 53, 't')

  // Car parks in the corners, with concrete stops.
  p.rect(3, 3, 36, 12, 't')
  for (let col = 6; col <= 30; col += 6) p.rect(col, 7, col + 2, 7, 'c')

  // The infield: a service road, mud, and the tower.
  p.line(62, 26, 74, 40, 3, 'd')
  p.line(22, 52, 46, 52, 3, 'd')
  p.ellipse(54, 40, 7, 4, 'w')
  // The tower: a concrete box, a door on the north side near the west end,
  // and a wall inside it that sends you round.
  p.rect(74, 43, 95, 60, 'd')
  p.rect(74, 43, 95, 44, 'c')
  p.rect(74, 43, 75, 60, 'c')
  p.rect(77, 43, 80, 44, 'd')
  p.rect(74, 48, 83, 49, 'c')
  p.border(2, '#')

  return normalizeArena({
    name: 'The Speedway',
    cols,
    rows,
    base: 'g',
    ground: p.ground(),
    spawns: [
      { ...at(76, 18), angle: 0 },
      { ...at(cols - 77, rows - 19), angle: 180 },
    ],
    spots: [
      spot('shrine', 84, 54),
      ...pair('power', 40, 18), ...pair('power', 100, 18), ...pair('power', 14, 52), ...pair('power', 60, 32),
      ...pair('power', 110, 44), ...pair('power', 20, 8),
      ...pair('gas', 70, 9), ...pair('gas', 130, 22), ...pair('gas', 22, 34), ...pair('gas', 100, 9),
      ...pair('gas', 40, 46), ...pair('gas', 150, 40),
      spot('base1', 66, 9), spot('base2', cols - 67, rows - 10),
      ...pair('crate', 34, 30), ...pair('crate', 120, 30),
      spot('pad', 84, 54), ...pair('pad', 50, 52), ...pair('pad', 140, 18),
      // Barrels in the pit lane, by the tower, and on the grass outside the turn.
      ...pair('barrel', 84, 9), ...pair('barrel', 86, 9),
      ...pair('barrel', 68, 45), ...pair('barrel', 69, 47),
      ...pair('barrel', 30, 34), ...pair('barrel', 32, 34),
    ],
  })
}

export interface BuiltinArena {
  id: string
  name: string
  summary: string
  make: () => ArenaDoc
}

export const BUILTIN_ARENAS: readonly BuiltinArena[] = [
  { id: 'quarry', name: 'The Quarry', summary: 'Open dirt, a car park, dunes, and a crooked way into the hill', make: quarryArena },
  { id: 'frozen-lake', name: 'Frozen Lake', summary: 'A sheet of ice, a ring road, and one causeway to the island', make: frozenLakeArena },
  { id: 'docks', name: 'The Docks', summary: 'A container yard, dock basins to fall into, and a warehouse with the shrine round the back', make: docksArena },
  { id: 'red-canyon', name: 'Red Canyon', summary: 'Mesas, dry washes and cracks in the ground, and a slot into the middle mesa', make: redCanyonArena },
  { id: 'speedway', name: 'The Speedway', summary: 'A walled oval, gravel at the ends, a pit lane, and the shrine in race control', make: speedwayArena },
]
