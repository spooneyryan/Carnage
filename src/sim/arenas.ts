// The arenas that come with the game, painted by code.
//
// Each one is an ordinary arena document, exactly what the editor saves, so
// it opens in the editor, travels to the other player and builds the same
// way as one somebody painted. Painting here is a few shapes on a grid and
// a fixed list of boulders: no randomness, so the same arena every time.

import { TILE, encodeGround, groundIndex, normalizeArena, type ArenaDoc, type Spot } from './arena.js'

class Painter {
  readonly cells: Uint8Array
  constructor(readonly cols: number, readonly rows: number, base: string) {
    this.cells = new Uint8Array(cols * rows).fill(groundIndex(base))
  }
  set(col: number, row: number, char: string): void {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return
    this.cells[row * this.cols + col] = groundIndex(char)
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

const at = (col: number, row: number) => ({ x: Math.round((col + 0.5) * TILE), y: Math.round((row + 0.5) * TILE) })
const spot = (kind: Spot['kind'], col: number, row: number): Spot => ({ kind, ...at(col, row) })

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
]
