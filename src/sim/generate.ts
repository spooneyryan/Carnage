// THE ARENA GENERATOR: an arena from a number.
//
// The same seed, size and mirror give the same arena, on any machine: the
// dice here are its own (no `Math.random`), and nothing asks for a sine. What
// comes out is an ordinary arena document, like the built-in ones and the
// ones the editor saves, so it opens in the editor, travels to the other
// player and builds the same way.
//
// Everything is painted through a mirror. Turned half round the middle (the
// default), the two cars have exactly the same arena: the same turns in the
// same order to the same things, at the same distances. Left to right or top
// to bottom they have each other's reflection. With no mirror the arena is
// free-form, and nobody is promised a fair side.
//
// What is painted, in order: fields of other ground, hazards (mud, oil,
// pits, perhaps an ice pond), boulders and walls, a road from each start to
// the middle, something in the middle with the shrine in it, a jump or two
// (a zipper, a ramp, and a pit or a wall to clear), and the rock round the
// edge. Then the arena is checked the way a car would find it: a car two
// tiles wide is swept from car 1's start, a way is cut to the middle if it
// cannot reach car 2, and whatever it still cannot reach is filled with
// rock. Only then are the spots laid, on ground that sweep reached.

import {
  GROUND,
  MAX_COLS,
  MAX_PATCHES,
  MAX_ROWS,
  MIN_COLS,
  MIN_ROWS,
  PIT,
  TILE,
  groundIndex,
  groundPatches,
  normalizeArena,
  type ArenaDoc,
  type Spawn,
  type Spot,
  type SpotKind,
} from './arena.js'
import { Painter, at } from './arenas.js'
import { mirrorStart, wrapDegrees, type Mirror } from './mirror.js'

/** The size a generated arena is unless told otherwise: smaller than the built-in ones, for a quick match. */
export const GENERATED_COLS = 128
export const GENERATED_ROWS = 88
/** Seeds the menu offers: layout 1 to this. Any whole number works. */
export const GENERATED_LAYOUTS = 999

export interface GenerateOptions {
  seed: number
  /** How the arena is twinned; `point` (turned half round) unless told otherwise. */
  mirror?: Mirror
  cols?: number
  rows?: number
  /** The ground it is made of. Left out, or something no car can drive on, and the seed chooses. */
  base?: string
  name?: string
}

/** A painter that paints every tile's twins under a mirror as well. */
class MirrorPainter extends Painter {
  constructor(cols: number, rows: number, base: string, readonly mirror: Mirror) {
    super(cols, rows, base)
  }
  override set(col: number, row: number, char: string): void {
    if (col < 0 || row < 0 || col >= this.cols || row >= this.rows) return
    const code = groundIndex(char)
    const fx = this.cols - 1 - col
    const fy = this.rows - 1 - row
    const m = this.mirror
    this.cells[row * this.cols + col] = code
    if (m === 'x' || m === 'both') this.cells[row * this.cols + fx] = code
    if (m === 'y' || m === 'both') this.cells[fy * this.cols + col] = code
    if (m === 'both' || m === 'point') this.cells[fy * this.cols + fx] = code
  }
}

/** A spot and its twins under the mirror, each aimed the mirrored way, without repeats. */
export function mirrorSpots(spot: Spot, width: number, height: number, mirror: Mirror): Spot[] {
  const out: Spot[] = [spot]
  const add = (x: number, y: number, angle: number | undefined) => {
    if (out.some((s) => s.x === x && s.y === y)) return
    out.push(angle === undefined ? { kind: spot.kind, x, y } : { kind: spot.kind, x, y, angle: wrapDegrees(angle) })
  }
  const a = spot.angle
  if (mirror === 'x' || mirror === 'both') add(width - spot.x, spot.y, a === undefined ? a : 180 - a)
  if (mirror === 'y' || mirror === 'both') add(spot.x, height - spot.y, a === undefined ? a : -a)
  if (mirror === 'both' || mirror === 'point') add(width - spot.x, height - spot.y, a === undefined ? a : a + 180)
  return out
}

/** The generator's own dice: the same numbers from the same seed, everywhere. */
function dice(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const passable = (code: number): boolean => code !== PIT && !GROUND[code]!.solid
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))
const whole = (value: unknown, low: number, high: number, fallback: number): number => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? clamp(n, low, high) : fallback
}

/**
 * Where a car can get to: a square two tiles on a side is slid from the
 * start, a tile at a time, over ground that is neither solid nor a pit.
 * A gap one tile wide is a gap a car scrapes through, so it does not count.
 */
function swept(cells: Uint8Array, cols: number, rows: number, startCol: number, startRow: number): Uint8Array {
  const fits = new Uint8Array(cols * rows)
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const i = r * cols + c
      if (passable(cells[i]!) && passable(cells[i + 1]!) && passable(cells[i + cols]!) && passable(cells[i + cols + 1]!)) fits[i] = 1
    }
  }
  const seen = new Uint8Array(cols * rows)
  const out = new Uint8Array(cols * rows)
  const stack: number[] = []
  const visit = (c: number, r: number) => {
    if (c < 0 || r < 0 || c >= cols - 1 || r >= rows - 1) return
    const i = r * cols + c
    if (!fits[i] || seen[i]) return
    seen[i] = 1
    stack.push(i)
  }
  visit(startCol, startRow)
  visit(startCol - 1, startRow)
  visit(startCol, startRow - 1)
  visit(startCol - 1, startRow - 1)
  while (stack.length > 0) {
    const i = stack.pop()!
    out[i] = out[i + 1] = out[i + cols] = out[i + cols + 1] = 1
    const c = i % cols
    const r = (i - c) / cols
    visit(c - 1, r)
    visit(c + 1, r)
    visit(c, r - 1)
    visit(c, r + 1)
  }
  return out
}

const ADJECTIVES = ['Rusty', 'Broken', 'Dusty', 'Burnt', 'Crooked', 'Bitter', 'Lonely', 'Scorched', 'Rattling', 'Sunken', 'Windy', 'Greasy', 'Hollow', 'Sorry', 'Twisted', 'Noisy']
const PLACES = ['Flats', 'Yard', 'Basin', 'Gulch', 'Fields', 'Junction', 'Ridge', 'Pan', 'Crossing', 'Reach', 'Works', 'Bottom', 'Corner', 'Acres', 'Lot', 'Wash']

interface Box {
  c0: number
  r0: number
  c1: number
  r1: number
}
const overlap = (a: Box, b: Box): boolean => a.c0 <= b.c1 && b.c0 <= a.c1 && a.r0 <= b.r1 && b.r0 <= a.r1

/** The name a seed's arena is given, without building it: the first two throws of its dice. */
export function generatedName(seed: number): string {
  const rand = dice(whole(seed, 0, 0xffffffff, 1))
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!
  return `${pick(ADJECTIVES)} ${pick(PLACES)}`
}

function build(options: GenerateOptions, detail: number): { doc: ArenaDoc; patches: number } {
  const cols = whole(options.cols, MIN_COLS, MAX_COLS, GENERATED_COLS)
  const rows = whole(options.rows, MIN_ROWS, MAX_ROWS, GENERATED_ROWS)
  const mirror: Mirror = options.mirror ?? 'point'
  const seed = whole(options.seed, 0, 0xffffffff, 1)
  const rand = dice(seed)
  const range = (low: number, high: number): number => low + rand() * (high - low)
  const int = (low: number, high: number): number => (high <= low ? low : low + Math.floor(rand() * (high - low + 1)))
  const chance = (p: number): boolean => rand() < p
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!

  // The name first, so the dice it takes are the same however the rest goes.
  const name = options.name ?? `${pick(ADJECTIVES)} ${pick(PLACES)}`

  const asked = GROUND[groundIndex(options.base ?? '')]
  const usable = options.base !== undefined && asked?.char === options.base && !asked.solid && asked.char !== 'p' && asked.char !== 'o'
  const chosen = pick(['d', 'd', 'd', 'g', 'g', 's'])
  const base = usable ? options.base! : chosen

  const width = cols * TILE
  const height = rows * TILE
  const copies = mirror === 'none' ? 1 : mirror === 'both' ? 4 : 2
  const scale = clamp((cols * rows) / (GENERATED_COLS * GENERATED_ROWS), 0.2, 5)
  /** How many to paint so that, with their twins, about `total` stand in an arena this size. */
  const share = (total: number, by = scale): number => Math.max(1, Math.round((total * by) / copies))
  const small = Math.min(cols, rows)
  /** How big one thing is: a little smaller in a small arena, a little bigger in a big one. */
  const k = clamp(small / GENERATED_ROWS, 0.5, 1.5)
  /** How far apart spots keep: closer in an arena with little room. */
  const near = clamp(small / 60, 0.35, 1)
  const cx = cols / 2
  const cy = rows / 2
  const midCol = Math.floor(cx)
  const midRow = Math.floor(cy)
  const p = new MirrorPainter(cols, rows, base, mirror)

  // -- where the cars start -------------------------------------------------------
  const edge = (span: number): number => Math.max(4, Math.round(span * range(0.07, 0.12)))
  const along = (span: number): number => int(Math.round(span * 0.2), Math.round(span * 0.8))
  const startTile = mirror === 'y' ? { col: along(cols), row: edge(rows), angle: 90 } : { col: edge(cols), row: along(rows), angle: 0 }
  const farTile = { col: cols - 1 - edge(cols), row: along(rows), angle: 180 }
  const first: Spawn = { ...at(startTile.col, startTile.row), angle: startTile.angle }
  const second: Spawn = mirrorStart(first.x, first.y, first.angle, width, height, mirror) ?? { ...at(farTile.col, farTile.row), angle: farTile.angle }
  const starts = [first, second].map((spawn) => ({ col: Math.floor(spawn.x / TILE), row: Math.floor(spawn.y / TILE) }))
  const pad = clamp(small * 0.06, 2.5, 5)
  const fromStarts = (col: number, row: number): number => {
    let least = Infinity
    for (const s of starts) least = Math.min(least, Math.sqrt((col - s.col) * (col - s.col) + (row - s.row) * (row - s.row)))
    return least
  }

  // -- the ground -------------------------------------------------------------------
  // Fields and hazards cost patches of track (the cars feel 1000 at most), so a
  // rebuild that came out too busy paints fewer of them; rock costs none.
  const soft = scale * detail
  const fields = ['g', 'g', 's', 't', 'd', 'd'].filter((char) => char !== base)
  const fieldCount = Math.min(Math.ceil(24 / copies), share(int(7, 10), soft))
  for (let i = 0; i < fieldCount; i += 1) {
    p.ellipse(range(0, cols), range(0, rows), clamp(cols * range(0.06, 0.15), 3, 24), clamp(rows * range(0.07, 0.16), 3, 16), pick(fields))
  }
  if (chance(0.5)) p.ellipse(range(6, cols - 6), range(6, rows - 6), range(5, 8) * k, range(4, 7) * k, 'i')
  for (let i = share(int(3, 5), soft); i > 0; i -= 1) p.ellipse(range(4, cols - 4), range(4, rows - 4), range(2, 4) * k, range(2, 3.5) * k, 'w')
  for (let i = share(int(2, 3), soft); i > 0; i -= 1) p.ellipse(range(4, cols - 4), range(4, rows - 4), range(1.5, 2.5), range(1.5, 2.5), 'o')
  for (let i = share(int(2, 4), soft); i > 0; i -= 1) p.ellipse(range(4, cols - 4), range(4, rows - 4), range(1.5, 3) * k, range(1.5, 3) * k, 'p')

  for (let i = share(int(16, 24)); i > 0; i -= 1) p.ellipse(range(3, cols - 3), range(3, rows - 3), range(1.2, 3) * k, range(1.2, 3) * k, '#')
  for (let i = share(int(4, 8)); i > 0; i -= 1) {
    const col = int(4, cols - 5)
    const row = int(4, rows - 5)
    const long = int(5, 10)
    const thick = int(1, 2)
    if (chance(0.5)) p.rect(col, row, col + long - 1, row + thick - 1, 'c')
    else p.rect(col, row, col + thick - 1, row + long - 1, 'c')
  }

  // -- a road from each start to the middle, by one stop on the way --------------------
  // Square to the grid: a road on the slant would be a patch of track for every tile of it.
  const aimed: Spot[] = []
  const roadFrom = mirror === 'none' ? starts : starts.slice(0, 1)
  if (small >= 30 && chance(0.85)) {
    for (const from of roadFrom) {
      let { col, row } = from
      let zipped = false
      const stops = [
        { col: int(Math.round(cols * 0.25), Math.round(cols * 0.75)), row: int(Math.round(rows * 0.15), Math.round(rows * 0.85)) },
        { col: midCol, row: midRow },
      ]
      for (const stop of stops) {
        p.line(col, row, stop.col, row, 3, 't')
        p.line(stop.col, row, stop.col, stop.row, 3, 't')
        // A zipper on the road's first long straight, pointing the way the road goes.
        if (!zipped && Math.abs(stop.col - col) >= 16) {
          aimed.push({ kind: 'zipper', ...at(col + Math.sign(stop.col - col) * 7, row), angle: stop.col > col ? 0 : 180 })
          zipped = true
        } else if (!zipped && Math.abs(stop.row - row) >= 16) {
          aimed.push({ kind: 'zipper', ...at(stop.col, row + Math.sign(stop.row - row) * 7), angle: stop.row > row ? 90 : 270 })
          zipped = true
        }
        col = stop.col
        row = stop.row
      }
    }
  }

  // -- the middle ---------------------------------------------------------------------
  // Each of these is the same from all four sides, so it suits any mirror.
  const rx = clamp(cols * 0.1, 7, 18)
  const ry = clamp(rows * 0.12, 6, 14)
  /** A rectangle given by how far from the middle it lies, and its three reflections. */
  const quad = (dc0: number, dr0: number, dc1: number, dr1: number, char: string) => {
    for (const [c0, c1] of [[midCol + dc0, midCol + dc1], [cols - 1 - midCol - dc1, cols - 1 - midCol - dc0]] as const) {
      for (const [r0, r1] of [[midRow + dr0, midRow + dr1], [rows - 1 - midRow - dr1, rows - 1 - midRow - dr0]] as const) p.rect(c0, r0, c1, r1, char)
    }
  }
  let middle: Box
  if (small < 44) {
    // Too small for anything grand: a clearing.
    p.ellipse(cx, cy, 3, 3, base)
    middle = { c0: midCol - 4, r0: midRow - 4, c1: midCol + 4, r1: midRow + 4 }
  } else {
    const kind = pick(['hill', 'hill', 'plaza', 'lake'])
    let reach = 1
    if (kind === 'hill') {
      // A hill of rock, hollow, with a way in from the side car 1 starts on; the mirror cuts car 2's.
      p.ellipse(cx, cy, rx, ry, '#')
      p.ellipse(cx, cy, Math.max(3.5, rx * 0.42), Math.max(3.5, ry * 0.42), base)
      if (mirror === 'y') p.line(midCol, midRow, midCol, Math.floor(cy - ry - 3), 3, base)
      else p.line(midCol, midRow, Math.floor(cx - rx - 3), midRow, 3, base)
    } else if (kind === 'plaza') {
      reach = 1.25
      p.ellipse(cx, cy, rx * reach, ry * reach, 't')
      const inner = Math.round(rx * 0.35)
      quad(inner, Math.round(ry * 0.55), inner + 4, Math.round(ry * 0.55), 'c')
      quad(Math.round(rx * 0.8), 1, Math.round(rx * 0.8), 4, 'c')
    } else {
      reach = 1.4
      p.ellipse(cx, cy, rx * reach, ry * reach, 'i')
      quad(Math.round(rx * 0.8), Math.round(ry * 0.6), Math.round(rx * 0.8) + 1, Math.round(ry * 0.6) + 1, '#')
    }
    middle = { c0: Math.floor(cx - rx * reach - 3), r0: Math.floor(cy - ry * reach - 3), c1: Math.ceil(cx + rx * reach + 3), r1: Math.ceil(cy + ry * reach + 3) }
  }

  // -- jumps ----------------------------------------------------------------------------
  // A strip of tarmac with a zipper, a ramp, and a pit or a wall to clear:
  // the distances are The Leap's, which the tests drive.
  const STRIP = 28
  const flip = (box: Box): Box[] => {
    const x: Box = { c0: cols - 1 - box.c1, r0: box.r0, c1: cols - 1 - box.c0, r1: box.r1 }
    const y: Box = { c0: box.c0, r0: rows - 1 - box.r1, c1: box.c1, r1: rows - 1 - box.r0 }
    const both: Box = { c0: x.c0, r0: y.r0, c1: x.c1, r1: y.r1 }
    return mirror === 'x' ? [x] : mirror === 'y' ? [y] : mirror === 'point' ? [both] : mirror === 'both' ? [x, y, both] : []
  }
  const taken: Box[] = [middle]
  const jumps = cols >= STRIP + 12 && rows >= 26 ? (mirror === 'none' ? int(1, 2) : 1) * (scale > 2.5 ? 2 : 1) : 0
  for (let n = 0; n < jumps; n += 1) {
    for (let tries = 0; tries < 60; tries += 1) {
      const c0 = int(4, cols - 4 - STRIP)
      const row = int(7, rows - 8)
      const box: Box = { c0: c0 - 1, r0: row - 4, c1: c0 + STRIP, r1: row + 4 }
      const twins = flip(box)
      if (twins.some((twin) => overlap(box, twin)) || taken.some((other) => overlap(box, other))) continue
      if (starts.some((s) => s.col >= box.c0 - 6 && s.col <= box.c1 + 6 && s.row >= box.r0 - 6 && s.row <= box.r1 + 6)) continue
      taken.push(box, ...twins)
      const east = chance(0.5)
      /** A column counted along the strip the way it is driven. */
      const colAt = (step: number): number => (east ? c0 + step : c0 + STRIP - 1 - step)
      p.rect(c0, row - 2, c0 + STRIP - 1, row + 2, 't')
      if (chance(0.6)) p.rect(Math.min(colAt(15), colAt(19)), row - 3, Math.max(colAt(15), colAt(19)), row + 3, 'p')
      else p.rect(colAt(16), row - 3, colAt(16), row + 3, 'c')
      const angle = east ? 0 : 180
      aimed.push({ kind: 'zipper', ...at(colAt(2), row), angle }, { kind: 'ramp', ...at(colAt(12), row), angle })
      break
    }
  }

  // -- the starts, and the edge -----------------------------------------------------------
  // Room to start in: whatever is in the way goes, the ground stays as it was.
  const oil = groundIndex('o')
  for (const s of mirror === 'none' ? starts : starts.slice(0, 1)) {
    for (let row = Math.floor(s.row - pad); row <= Math.ceil(s.row + pad); row += 1) {
      for (let col = Math.floor(s.col - pad); col <= Math.ceil(s.col + pad); col += 1) {
        if (col < 0 || row < 0 || col >= cols || row >= rows) continue
        if ((col - s.col) * (col - s.col) + (row - s.row) * (row - s.row) > pad * pad) continue
        const code = p.cells[row * cols + col]!
        if (!passable(code) || code === oil) p.set(col, row, base)
      }
    }
  }
  p.border(2, '#')

  // -- what a car can reach ----------------------------------------------------------------
  let reach = swept(p.cells, cols, rows, starts[0]!.col, starts[0]!.row)
  // Car 1 must be able to drive to car 2, and to the middle, where the shrine is.
  const meets = (): boolean => reach[starts[1]!.row * cols + starts[1]!.col] === 1 && reach[midRow * cols + midCol] === 1
  if (!meets()) {
    // Cut a way from each start to the middle; under a mirror one cut is both.
    for (const s of mirror === 'none' ? starts : starts.slice(0, 1)) {
      p.line(s.col, s.row, midCol, s.row, 3, base)
      p.line(midCol, s.row, midCol, midRow, 3, base)
    }
    p.border(2, '#')
    reach = swept(p.cells, cols, rows, starts[0]!.col, starts[0]!.row)
  }
  // Nobody can get there, so it is rock: no pocket that looks like somewhere to go.
  const rock = groundIndex('#')
  for (let i = 0; i < p.cells.length; i += 1) if (!reach[i] && passable(p.cells[i]!)) p.cells[i] = rock

  // -- the spots ------------------------------------------------------------------------------
  // On ground the sweep reached, with nothing solid, no pit and no oil beside it.
  const clear = (col: number, row: number): boolean => {
    if (col < 1 || row < 1 || col >= cols - 1 || row >= rows - 1) return false
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        const i = (row + dr) * cols + col + dc
        if (!reach[i] || !passable(p.cells[i]!) || p.cells[i] === oil) return false
      }
    }
    return true
  }
  const open: number[] = []
  for (let row = 1; row < rows - 1; row += 1) for (let col = 1; col < cols - 1; col += 1) if (clear(col, row)) open.push(row * cols + col)

  const spots: Spot[] = []
  const apart = (a: { x: number; y: number }, b: { x: number; y: number }, tiles: number): boolean => {
    const dx = a.x - b.x
    const dy = a.y - b.y
    return dx * dx + dy * dy >= tiles * TILE * tiles * TILE
  }
  /** Lay a spot and its twins, if every one of them is `gap` tiles from every other spot. */
  const lay = (spot: Spot, gap: number): number => {
    const group = mirrorSpots(spot, width, height, mirror)
    for (let i = 0; i < group.length; i += 1) {
      if (spots.some((other) => !apart(group[i]!, other, gap))) return 0
      for (let j = i + 1; j < group.length; j += 1) if (!apart(group[i]!, group[j]!, gap)) return 0
    }
    spots.push(...group)
    return group.length
  }
  const scatter = (kind: SpotKind, count: number, gap: number, fromStart: number): void => {
    let laid = 0
    for (let tries = count * 80; tries > 0 && laid < count && open.length > 0; tries -= 1) {
      const tile = open[Math.floor(rand() * open.length)]!
      const col = tile % cols
      const row = (tile - col) / cols
      if (fromStarts(col, row) < fromStart) continue
      laid += lay({ kind, ...at(col, row) }, gap)
    }
  }

  // The middle: the shrine, and the control pad worth fighting over.
  const heart = { x: width / 2, y: height / 2 }
  const heartOpen = reach[midRow * cols + midCol] === 1 && passable(p.cells[midRow * cols + midCol]!)
  if (heartOpen) spots.push({ kind: 'shrine', ...heart }, { kind: 'pad', ...heart })
  // Zippers and ramps, where the roads and the jumps wanted them, if they came out on open ground.
  for (const spot of aimed) {
    const col = Math.floor(spot.x / TILE)
    const row = Math.floor(spot.y / TILE)
    if (!clear(col, row) || fromStarts(col, row) < 4) continue
    lay(spot, 3)
  }
  if (heartOpen) {
    scatter('pad', copies === 4 ? 4 : 2, 12 * k * near, 8 * near)
    // An odd number of pads, so somebody is always ahead: the one in the middle alone, if it came out even.
    if (spots.filter((s) => s.kind === 'pad').length % 2 === 0) {
      for (let i = spots.length - 1; i >= 0; i -= 1) if (spots[i]!.kind === 'pad' && spots[i]!.x !== heart.x) spots.splice(i, 1)
    }
  }
  scatter('crate', 4, 10 * k * near, 8 * near)
  scatter('power', clamp(Math.round(12 * scale), 4, 30), 6 * near, 4 * near)
  scatter('gas', clamp(Math.round(10 * scale), 4, 26), 6 * near, 4 * near)
  // Barrels, in twos.
  for (let n = share(int(3, 5)), tries = 200; n > 0 && tries > 0 && open.length > 0; tries -= 1) {
    const tile = open[Math.floor(rand() * open.length)]!
    const col = tile % cols
    const row = (tile - col) / cols
    const [dc, dr] = pick([[2, 0], [0, 2], [2, 1], [1, 2]] as const)
    if (fromStarts(col, row) < 10 * near || !clear(col + dc, row + dr)) continue
    if (lay({ kind: 'barrel', ...at(col, row) }, 3) === 0) continue
    lay({ kind: 'barrel', ...at(col + dc, row + dr) }, 1.5)
    n -= 1
  }

  const doc = normalizeArena({ name, cols, rows, base, ground: p.ground(), spawns: [first, second], spots })
  return { doc, patches: groundPatches(p.cells, cols, rows, groundIndex(base)).length + spots.filter((s) => s.kind === 'ramp').length }
}

/**
 * An arena from a seed. The same options give the same arena every time.
 * If it comes out with more ground than the cars can feel, it is built
 * again with fewer fields, so nothing of it drives like something else.
 */
export function generateArena(options: GenerateOptions): ArenaDoc {
  let detail = 1
  for (;;) {
    const { doc, patches } = build(options, detail)
    if (patches <= MAX_PATCHES - 40 || detail < 0.05) return doc
    detail *= 0.7
  }
}
