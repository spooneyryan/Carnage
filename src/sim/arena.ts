// THE ARENA: the ground a match is played on, as a document and as a world.
//
// There are no roads. An arena is a big grid of tiles, each one a kind of
// ground (dirt, grass, tarmac, sand, ice, mud, oil, a pit) or something solid
// (rock, concrete), plus the places things appear: two starting spots, the
// spots weapons and gas cans spawn on, and shrines — the rich spots worth
// fighting your way down a narrow path for. The other ways to win have spots
// of their own: tokens, crates, each side's base, and control pads. An arena
// without them still plays every mode (`buildArena` finds stand-ins).
//
// Three more things lie on the ground and point somewhere: a zipper, which
// throws a car along its chevrons; a ramp, which throws one into the air;
// and a gate, one of the numbered rings a time trial is driven through.
//
// The ground is read by GameBase's racing rig, not by anything of ours: the
// grid becomes a racing track whose surface patches are runs of tiles, so
// every wheel of every car feels the same grip and drag the racing pack's
// own tracks give. The route a racing track insists on is a speck in the
// middle with the arena's own ground under it; nothing here laps.

import {
  RACING_DIRT,
  RACING_GRASS,
  RACING_HOLE,
  RACING_ICE,
  RACING_OIL,
  RACING_RAMP,
  RACING_SAND,
  RACING_TARMAC,
  RACING_WATER,
  buildRacingTrack,
  type RacingBuiltRoute,
  normalizeRacingTrack,
} from '@ccllc/arcade/racing'

/** Pixels on a side of one tile. Fixed: an arena saved today opens the same tomorrow. */
export const TILE = 40

export const MIN_COLS = 24
export const MAX_COLS = 300
export const MIN_ROWS = 16
export const MAX_ROWS = 300

export interface GroundKind {
  char: string
  name: string
  /** The racing surface code the wheels read; -1 for a solid. */
  surface: number
  solid: boolean
  /** Shown in the editor's palette. */
  colour: string
}

/**
 * Every tile there is, keyed by the one character an arena stores it as.
 * Digits are never tile characters: the row encoding uses them for counts.
 */
export const GROUND: readonly GroundKind[] = [
  { char: 'd', name: 'Dirt', surface: RACING_DIRT, solid: false, colour: '#8a6a44' },
  { char: 'g', name: 'Grass', surface: RACING_GRASS, solid: false, colour: '#4c7a37' },
  { char: 't', name: 'Tarmac', surface: RACING_TARMAC, solid: false, colour: '#4a4d55' },
  { char: 's', name: 'Sand', surface: RACING_SAND, solid: false, colour: '#c9a96a' },
  { char: 'i', name: 'Ice', surface: RACING_ICE, solid: false, colour: '#bfe6f5' },
  { char: 'w', name: 'Mud', surface: RACING_WATER, solid: false, colour: '#5a4a35' },
  { char: 'o', name: 'Oil spill', surface: RACING_OIL, solid: false, colour: '#17161b' },
  { char: 'p', name: 'Pit', surface: RACING_HOLE, solid: false, colour: '#050506' },
  { char: '#', name: 'Rock', surface: -1, solid: true, colour: '#6d6761' },
  { char: 'c', name: 'Concrete', surface: -1, solid: true, colour: '#a9a59c' },
]

const BY_CHAR = new Map(GROUND.map((kind, index) => [kind.char, index]))
export const PIT = BY_CHAR.get('p')!
export const groundIndex = (char: string): number => BY_CHAR.get(char) ?? 0

export type SpotKind = 'power' | 'gas' | 'shrine' | 'token' | 'crate' | 'base1' | 'base2' | 'pad' | 'barrel' | 'zipper' | 'ramp' | 'gate'
export const SPOT_KINDS: readonly SpotKind[] = ['power', 'gas', 'shrine', 'token', 'crate', 'base1', 'base2', 'pad', 'barrel', 'zipper', 'ramp', 'gate']
/** Kinds an arena has at most one of: placing another moves it. */
export const SINGLE_SPOTS: readonly SpotKind[] = ['base1', 'base2']
/** Kinds that point somewhere: these, and only these, keep an `angle`. */
export const AIMED_SPOTS: readonly SpotKind[] = ['zipper', 'ramp']

export interface Spot {
  kind: SpotKind
  x: number
  y: number
  /** Degrees, clockwise from east: the way a zipper throws a car, or a ramp launches it. Only on AIMED_SPOTS. */
  angle?: number
}

/** A car's middle this near a zipper's is on it. */
export const ZIPPER_RADIUS = 38
/** A ramp, along the way it points and across: the patch of ground that launches a car. */
export const RAMP_LENGTH = 64
export const RAMP_WIDTH = 84
/** A car's middle this near a gate's has gone through it. */
export const GATE_RADIUS = 78
/**
 * How high a wall stands to a car in the air, in the same pixels as
 * everything else: one lower than WALL_CLEAR flies into it, and one that
 * comes down on it skids across the top at WALL_TOP until it runs off.
 */
export const WALL_TOP = 46
export const WALL_CLEAR = 38

/** A spot's angle as a unit vector; east when it has none. */
export function spotAim(spot: Spot): { x: number; y: number } {
  // Quarter turns exactly, so a ramp painted square to the grid throws square to it.
  const angle = (((spot.angle ?? 0) % 360) + 360) % 360
  if (angle === 0) return { x: 1, y: 0 }
  if (angle === 90) return { x: 0, y: 1 }
  if (angle === 180) return { x: -1, y: 0 }
  if (angle === 270) return { x: 0, y: -1 }
  return AIMS[Math.round(angle / 15) % 24]!
}

/**
 * Every other way a spot can point: fifteen degrees apart, as constants, so
 * no machine's sine is asked (the simulation's rule) and none can disagree.
 */
const AIMS: ReadonlyArray<{ x: number; y: number }> = [
  [1, 0], [0.9659258263, 0.2588190451], [0.8660254038, 0.5], [0.7071067812, 0.7071067812], [0.5, 0.8660254038], [0.2588190451, 0.9659258263],
  [0, 1], [-0.2588190451, 0.9659258263], [-0.5, 0.8660254038], [-0.7071067812, 0.7071067812], [-0.8660254038, 0.5], [-0.9659258263, 0.2588190451],
  [-1, 0], [-0.9659258263, -0.2588190451], [-0.8660254038, -0.5], [-0.7071067812, -0.7071067812], [-0.5, -0.8660254038], [-0.2588190451, -0.9659258263],
  [0, -1], [0.2588190451, -0.9659258263], [0.5, -0.8660254038], [0.7071067812, -0.7071067812], [0.8660254038, -0.5], [0.9659258263, -0.2588190451],
].map(([x, y]) => ({ x: x!, y: y! }))

/** An angle snapped to the fifteen degrees a spot can point by, 0 to 345. */
export function snapAim(angle: number): number {
  const turns = Math.round((Number.isFinite(angle) ? angle : 0) / 15)
  return (((turns % 24) + 24) % 24) * 15
}

export interface Spawn {
  x: number
  y: number
  /** Degrees, clockwise from east. */
  angle: number
}

/** An arena as it is saved, shared and sent to the other player. */
export interface ArenaDoc {
  name: string
  cols: number
  rows: number
  /** The ground a blank arena is made of, and what a pit-free edit falls back to. */
  base: string
  /** One run-length encoded string per row: `40d3#` is forty dirt, three rock. */
  ground: string[]
  spawns: Spawn[]
  spots: Spot[]
}

// -- the row encoding ---------------------------------------------------------

export function encodeRow(cells: ArrayLike<number>, from: number, length: number): string {
  let out = ''
  let i = 0
  while (i < length) {
    const code = cells[from + i]!
    let run = 1
    while (i + run < length && cells[from + i + run] === code) run += 1
    out += (run > 1 ? String(run) : '') + (GROUND[code]?.char ?? 'd')
    i += run
  }
  return out
}

/** Decode one row into `out`, padding or cutting it to `length` with `fill`. */
export function decodeRow(text: string, out: Uint8Array, from: number, length: number, fill: number): void {
  let i = 0
  let count = ''
  for (const char of text) {
    if (char >= '0' && char <= '9') {
      count += char
      continue
    }
    const code = BY_CHAR.has(char) ? BY_CHAR.get(char)! : fill
    const run = Math.min(count ? Number(count) : 1, length - i)
    for (let k = 0; k < run; k += 1) out[from + i + k] = code
    i += run
    count = ''
    if (i >= length) return
  }
  for (; i < length; i += 1) out[from + i] = fill
}

export function decodeGround(doc: ArenaDoc): Uint8Array {
  const cells = new Uint8Array(doc.cols * doc.rows)
  const fill = groundIndex(doc.base)
  for (let row = 0; row < doc.rows; row += 1) decodeRow(doc.ground[row] ?? '', cells, row * doc.cols, doc.cols, fill)
  return cells
}

export function encodeGround(cells: ArrayLike<number>, cols: number, rows: number): string[] {
  const out: string[] = []
  for (let row = 0; row < rows; row += 1) out.push(encodeRow(cells, row * cols, cols))
  return out
}

// -- normalizing --------------------------------------------------------------

const clamp = (value: unknown, low: number, high: number, fallback: number): number => {
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback
}

/**
 * Repair anything into an arena. Like every format in GameBase, it repairs
 * rather than refuses: an editor saves half-finished things, and a file with
 * one bad spot should lose the spot, not the arena. Both machines run this
 * on the host's payload, so it must give the same answer everywhere — no
 * clock, no randomness, nothing but the input.
 */
export function normalizeArena(input: unknown): ArenaDoc {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const cols = Math.round(clamp(raw.cols, MIN_COLS, MAX_COLS, 150))
  const rows = Math.round(clamp(raw.rows, MIN_ROWS, MAX_ROWS, 100))
  const baseChar = typeof raw.base === 'string' && BY_CHAR.has(raw.base) && !GROUND[BY_CHAR.get(raw.base)!]!.solid && raw.base !== 'p' ? raw.base : 'd'
  const width = cols * TILE
  const height = rows * TILE
  const ground = (Array.isArray(raw.ground) ? raw.ground : []).slice(0, rows).map((row) => (typeof row === 'string' ? row.slice(0, cols * 4) : ''))
  // Re-encoded, so a row too long, too short or with strange characters in
  // it comes out exactly as long as the arena is wide.
  const draft: ArenaDoc = { name: '', cols, rows, base: baseChar, ground, spawns: [], spots: [] }
  const cells = decodeGround(draft)

  const spawns = (Array.isArray(raw.spawns) ? raw.spawns : []).slice(0, 8).map((value, index): Spawn => {
    const spawn = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    return {
      x: Math.round(clamp(spawn.x, TILE, width - TILE, index === 0 ? width * 0.15 : width * 0.85)),
      y: Math.round(clamp(spawn.y, TILE, height - TILE, height / 2)),
      angle: Math.round(clamp(spawn.angle, -360, 360, index === 0 ? 0 : 180)),
    }
  })
  while (spawns.length < 2) {
    const first = spawns.length === 0
    spawns.push({ x: Math.round(first ? width * 0.15 : width * 0.85), y: Math.round(height / 2), angle: first ? 0 : 180 })
  }

  const seen = new Set<SpotKind>()
  const spots = (Array.isArray(raw.spots) ? raw.spots : []).slice(0, 200).flatMap((value): Spot[] => {
    const spot = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
    const kind = SPOT_KINDS.includes(spot.kind as SpotKind) ? (spot.kind as SpotKind) : null
    if (!kind) return []
    if (SINGLE_SPOTS.includes(kind)) {
      if (seen.has(kind)) return []
      seen.add(kind)
    }
    const placed: Spot = { kind, x: Math.round(clamp(spot.x, TILE / 2, width - TILE / 2, width / 2)), y: Math.round(clamp(spot.y, TILE / 2, height - TILE / 2, height / 2)) }
    if (AIMED_SPOTS.includes(kind)) placed.angle = snapAim(Number(spot.angle))
    return [placed]
  })

  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 60) : 'Untitled arena',
    cols,
    rows,
    base: baseChar,
    ground: encodeGround(cells, cols, rows),
    spawns,
    spots,
  }
}

export function blankArena(name = 'Untitled arena', cols = 150, rows = 100, base = 'd'): ArenaDoc {
  const cells = new Uint8Array(cols * rows).fill(groundIndex(base))
  return normalizeArena({
    name,
    cols,
    rows,
    base,
    ground: encodeGround(cells, cols, rows),
    spawns: [
      { x: cols * TILE * 0.12, y: rows * TILE * 0.5, angle: 0 },
      { x: cols * TILE * 0.88, y: rows * TILE * 0.5, angle: 180 },
    ],
    spots: [
      { kind: 'power', x: cols * TILE * 0.5, y: rows * TILE * 0.3 },
      { kind: 'power', x: cols * TILE * 0.5, y: rows * TILE * 0.7 },
      { kind: 'gas', x: cols * TILE * 0.3, y: rows * TILE * 0.5 },
      { kind: 'gas', x: cols * TILE * 0.7, y: rows * TILE * 0.5 },
    ],
  })
}

// -- the world: an arena built for the simulation ------------------------------

export interface ArenaWorld {
  doc: ArenaDoc
  cols: number
  rows: number
  width: number
  height: number
  /**
   * A wraparound arena: its left edge is its right edge and its top its
   * bottom. `cells` is then the document's ground with the wall round the
   * edge taken down, so it is what to draw and to drive on, not `doc.ground`.
   */
  wrap: boolean
  /** Which way it wraps: side to side (x), top to bottom (y), or both. Neither when `wrap` is false. */
  wrapsX: boolean
  wrapsY: boolean
  /** Index into GROUND, one per tile. */
  cells: Uint8Array
  /** 1 where a tile is solid. */
  solid: Uint8Array
  /** The racing track the wheels read. */
  track: RacingBuiltRoute
  spawns: Spawn[]
  power: Spot[]
  gas: Spot[]
  shrines: Spot[]
  /** Where tokens appear in a collecting match. */
  tokens: Spot[]
  /** Where crates appear in a hauling match. */
  crates: Spot[]
  /** Each side's base: where crates are hauled to, and where a flag stands. */
  bases: [Spot, Spot]
  /** The control pads of a bases match. */
  pads: Spot[]
  /** Where an explosive barrel stands, in every mode. */
  barrels: Spot[]
  /** Zippers and ramps, in every mode, and the gates of a time trial, in the order they are driven. */
  zippers: Spot[]
  ramps: Spot[]
  gates: Spot[]
  /** How many rectangles the ground came to, and how many the track could keep. */
  patches: number
  dropped: number
}

/** The racing pack keeps at most this many surface patches on a track. */
export const MAX_PATCHES = 1000

/**
 * Turn the grid into rectangles of one surface each, greedily: run right,
 * then grow down while the whole run below matches. The base ground needs
 * none — it is the track's offroad — and a solid needs none, since nothing
 * drives on it.
 */
export function groundPatches(cells: Uint8Array, cols: number, rows: number, base: number): Array<{ code: number; col: number; row: number; w: number; h: number }> {
  const done = new Uint8Array(cols * rows)
  const out: Array<{ code: number; col: number; row: number; w: number; h: number }> = []
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const at = row * cols + col
      const code = cells[at]!
      if (done[at] || code === base || GROUND[code]!.solid) continue
      let w = 1
      while (col + w < cols && !done[at + w] && cells[at + w] === code) w += 1
      let h = 1
      grow: while (row + h < rows) {
        const below = (row + h) * cols + col
        for (let k = 0; k < w; k += 1) if (done[below + k] || cells[below + k] !== code) break grow
        h += 1
      }
      for (let dy = 0; dy < h; dy += 1) done.fill(1, (row + dy) * cols + col, (row + dy) * cols + col + w)
      out.push({ code, col, row, w, h })
    }
  }
  return out
}

/** The wraparound rule's values: 0 off, 1 both ways, 2 side to side, 3 top to bottom. */
export function wrapAxes(value: number | boolean | undefined): { x: boolean; y: boolean } {
  const n = value === true ? 1 : typeof value === 'number' ? value : 0
  return { x: n === 1 || n === 2, y: n === 1 || n === 3 }
}

/**
 * Take down the wall round the edge of an arena: every ring of tiles, from
 * the outside in, that is solid all the way round becomes the base ground.
 * Rock that only touches the edge stays, and meets whatever is opposite it.
 *
 * Wrapping one way only, only that way's two sides come down: each column
 * (or row) pair solid from end to end, inside the wall that stays.
 */
export function openEdge(cells: Uint8Array, cols: number, rows: number, base: number, axes = { x: true, y: true }): number {
  if (axes.x !== axes.y) return openSides(cells, cols, rows, base, axes.x)
  if (!axes.x) return 0
  const solidRing = (k: number): boolean => {
    for (let col = k; col < cols - k; col += 1) if (!GROUND[cells[k * cols + col]!]!.solid || !GROUND[cells[(rows - 1 - k) * cols + col]!]!.solid) return false
    for (let row = k; row < rows - k; row += 1) if (!GROUND[cells[row * cols + k]!]!.solid || !GROUND[cells[row * cols + cols - 1 - k]!]!.solid) return false
    return true
  }
  let rings = 0
  const most = Math.floor(Math.min(cols, rows) / 2) - 1
  while (rings < most && solidRing(rings)) rings += 1
  for (let k = 0; k < rings; k += 1) {
    for (let col = k; col < cols - k; col += 1) cells[k * cols + col] = cells[(rows - 1 - k) * cols + col] = base
    for (let row = k; row < rows - k; row += 1) cells[row * cols + k] = cells[row * cols + cols - 1 - k] = base
  }
  return rings
}

function openSides(cells: Uint8Array, cols: number, rows: number, base: number, across: boolean): number {
  // Along the way that wraps, `a` counts the pairs that come down; `b` runs the length of each.
  const along = across ? cols : rows
  const length = across ? rows : cols
  const at = (a: number, b: number): number => (across ? b * cols + a : a * cols + b)
  const solidLine = (a: number, from: number, to: number): boolean => {
    for (let b = from; b < to; b += 1) if (!GROUND[cells[at(a, b)]!]!.solid) return false
    return true
  }
  // The wall that stays: rows (or columns) solid from end to end at the other two sides.
  const other = across ? rows : cols
  const otherLength = across ? cols : rows
  const otherAt = (a: number, b: number): number => (across ? a * cols + b : b * cols + a)
  let kept = 0
  const keptMost = Math.floor(other / 2) - 1
  const solidOther = (a: number): boolean => {
    for (let b = 0; b < otherLength; b += 1) if (!GROUND[cells[otherAt(a, b)]!]!.solid) return false
    return true
  }
  while (kept < keptMost && solidOther(kept) && solidOther(other - 1 - kept)) kept += 1
  let pairs = 0
  const most = Math.floor(along / 2) - 1
  while (pairs < most && solidLine(pairs, 0, length) && solidLine(along - 1 - pairs, 0, length)) pairs += 1
  for (let k = 0; k < pairs; k += 1) {
    for (let b = kept; b < length - kept; b += 1) cells[at(k, b)] = cells[at(along - 1 - k, b)] = base
  }
  return pairs
}

/** How far past an edge a wheel can be before the car it is on comes on at the far side, in tiles. */
const EDGE_BAND = 3

/**
 * The ground just past each edge that wraps, as patches: what a wheel there
 * stands on is what is at the opposite edge. Past an edge that does not
 * wrap there is only wall, and no patch.
 */
function edgeCopies(cells: Uint8Array, cols: number, rows: number, base: number, axes: { x: boolean; y: boolean }): Array<{ code: number; col: number; row: number; w: number; h: number }> {
  const b = EDGE_BAND
  const wide = cols + b * 2
  const high = rows + b * 2
  const padded = new Uint8Array(wide * high).fill(base)
  for (let pr = 0; pr < high; pr += 1) {
    const row = pr - b
    const outY = row < 0 || row >= rows
    if (outY && !axes.y) continue
    for (let pc = 0; pc < wide; pc += 1) {
      const col = pc - b
      const outX = col < 0 || col >= cols
      if (!outX && !outY) continue
      if (outX && !axes.x) continue
      padded[pr * wide + pc] = cells[(((row % rows) + rows) % rows) * cols + (((col % cols) + cols) % cols)]!
    }
  }
  return groundPatches(padded, wide, high, base).map((rect) => ({ ...rect, col: rect.col - b, row: rect.row - b }))
}

/** How far past the edge a wraparound arena's track runs: a car is back on the far side long before it. */
const WRAP_MARGIN = 400

/**
 * The arena a match is played on. `wrap` is the wraparound rule's value
 * (see `wrapAxes`), or true for both ways.
 */
export function buildArena(input: unknown, options: { wrap?: boolean | number } = {}): ArenaWorld {
  const doc = normalizeArena(input)
  const { cols, rows } = doc
  const width = cols * TILE
  const height = rows * TILE
  const axes = wrapAxes(options.wrap)
  const wrap = axes.x || axes.y
  const cells = decodeGround(doc)
  if (wrap) openEdge(cells, cols, rows, groundIndex(doc.base), axes)
  const solid = new Uint8Array(cells.length)
  for (let i = 0; i < cells.length; i += 1) solid[i] = GROUND[cells[i]!]!.solid ? 1 : 0
  const base = groundIndex(doc.base)
  const baseSurface = GROUND[base]!.surface

  const rects = groundPatches(cells, cols, rows, base)
  const ramps = doc.spots.filter((spot) => spot.kind === 'ramp')
  // A wraparound arena's ramps near an edge are on the track again past the opposite one.
  const rampsAt: Array<{ ramp: Spot; x: number; y: number }> = ramps.map((ramp) => ({ ramp, x: ramp.x, y: ramp.y }))
  if (wrap) {
    const reach = EDGE_BAND * TILE + RAMP_LENGTH
    for (const ramp of ramps) {
      for (const j of axes.y ? [-1, 0, 1] : [0]) {
        for (const i of axes.x ? [-1, 0, 1] : [0]) {
          const x = ramp.x + i * width
          const y = ramp.y + j * height
          if ((i !== 0 || j !== 0) && x > -reach && x < width + reach && y > -reach && y < height + reach) rampsAt.push({ ramp, x, y })
        }
      }
    }
  }
  // The ramps are patches too, and go last: later patches lie on top, and a ramp is never the one dropped.
  // The ground past a wraparound arena's edges goes after the arena's own: it is the first dropped.
  const room = Math.max(0, MAX_PATCHES - rampsAt.length)
  const kept = rects.slice(0, room)
  const copies = wrap ? edgeCopies(cells, cols, rows, base, axes).slice(0, room - kept.length) : []
  const patches: Array<Record<string, unknown>> = kept.concat(copies).map((rect, index) => ({
    id: `g${index}`,
    x: (rect.col + rect.w / 2) * TILE,
    y: (rect.row + rect.h / 2) * TILE,
    shape: 'rect',
    length: rect.w * TILE,
    width: rect.h * TILE,
    angle: 0,
    surface: GROUND[rect.code]!.surface,
  }))
  rampsAt.forEach(({ ramp, x, y }, index) => {
    patches.push({ id: `r${index}`, x, y, shape: 'rect', length: RAMP_LENGTH, width: RAMP_WIDTH, angle: ramp.angle ?? 0, surface: RACING_RAMP })
  })

  // The route a racing track must have: a small loop in the middle, as
  // narrow as the format allows, open on both sides, made of the base ground.
  const cx = width / 2
  const cy = height / 2
  const spec = normalizeRacingTrack({
    name: doc.name,
    flavour: 'circuit',
    offroad: baseSurface,
    // The track's own wall is the arena's edge, but past an edge that wraps, where it stands clear of it.
    bounds: {
      x: axes.x ? -WRAP_MARGIN : 0,
      y: axes.y ? -WRAP_MARGIN : 0,
      w: width + (axes.x ? WRAP_MARGIN * 2 : 0),
      h: height + (axes.y ? WRAP_MARGIN * 2 : 0),
      beyond: 'wall',
    },
    route: {
      width: 8,
      verge: 0,
      edge: 'open',
      surface: baseSurface,
      nodes: [{ x: cx - 30, y: cy - 20 }, { x: cx + 30, y: cy - 20 }, { x: cx, y: cy + 30 }],
    },
    patches,
  })

  return {
    doc,
    cols,
    rows,
    width,
    height,
    wrap,
    wrapsX: axes.x,
    wrapsY: axes.y,
    cells,
    solid,
    track: buildRacingTrack(spec),
    spawns: doc.spawns,
    power: doc.spots.filter((spot) => spot.kind === 'power'),
    gas: doc.spots.filter((spot) => spot.kind === 'gas'),
    shrines: doc.spots.filter((spot) => spot.kind === 'shrine'),
    barrels: doc.spots.filter((spot) => spot.kind === 'barrel'),
    zippers: doc.spots.filter((spot) => spot.kind === 'zipper'),
    ramps,
    gates: doc.spots.filter((spot) => spot.kind === 'gate'),
    ...modeSpots(doc, width, height),
    patches: rects.length,
    dropped: rects.length - kept.length,
  }
}

/**
 * The spots the other ways to win use, from the arena where it has them and
 * stand-ins where it does not, so an arena made before the modes, or made
 * for deathmatch alone, plays every mode:
 *
 *   tokens  the weapon and gas spots
 *   crates  the shrines, then the weapon spots nearest the middle
 *   bases   each car's starting spot
 *   pads    the shrines, then the weapon spots nearest the middle: three,
 *           or one if there are fewer, so one side is always ahead; the
 *           middle of the arena if there are none at all
 *
 * Derived the same way on both machines from the same document.
 */
export function modeSpots(doc: ArenaDoc, width: number, height: number): Pick<ArenaWorld, 'tokens' | 'crates' | 'bases' | 'pads'> {
  const of = (kind: SpotKind) => doc.spots.filter((spot) => spot.kind === kind)
  const shrines = of('shrine')
  const power = of('power')
  const cx = width / 2
  const cy = height / 2
  const central = power
    .map((spot, index) => ({ spot, index, d: (spot.x - cx) * (spot.x - cx) + (spot.y - cy) * (spot.y - cy) }))
    .sort((a, b) => a.d - b.d || a.index - b.index)
    .map((entry) => entry.spot)
  const tokens = of('token')
  const crates = of('crate')
  const pads = of('pad')
  const startBase = (seat: number): Spot => {
    const spawn = doc.spawns[seat] ?? doc.spawns[0]!
    return { kind: seat === 0 ? 'base1' : 'base2', x: spawn.x, y: spawn.y }
  }
  return {
    tokens: tokens.length > 0 ? tokens : [...power, ...of('gas')],
    crates: crates.length > 0 ? crates : [...shrines, ...central].slice(0, 4),
    bases: [of('base1')[0] ?? startBase(0), of('base2')[0] ?? startBase(1)],
    pads: pads.length > 0 ? pads : standInPads([...shrines, ...central], cx, cy),
  }
}

function standInPads(candidates: Spot[], cx: number, cy: number): Spot[] {
  if (candidates.length === 0) return [{ kind: 'pad', x: Math.round(cx), y: Math.round(cy) }]
  return candidates.slice(0, candidates.length >= 3 ? 3 : 1)
}

// -- wraparound -------------------------------------------------------------------
//
// In a wraparound arena everything keeps its place on the arena itself
// (`wrapX`, `wrapY`), and the distance from one thing to another is the
// short way, across an edge when that is nearer (`gapX`, `gapY`). In a
// walled arena all four give back what they were handed.

/** Without `wrapsX` and `wrapsY`, a world that wraps wraps both ways. */
type Edges = Pick<ArenaWorld, 'wrap' | 'width' | 'height'> & { wrapsX?: boolean; wrapsY?: boolean }
const acrossX = (world: Edges): boolean => world.wrap && world.wrapsX !== false
const acrossY = (world: Edges): boolean => world.wrap && world.wrapsY !== false

/** A place along x brought back onto the arena. */
export function wrapX(world: Edges, x: number): number {
  if (!acrossX(world)) return x
  let out = x
  while (out < 0) out += world.width
  while (out >= world.width) out -= world.width
  return out
}
export function wrapY(world: Edges, y: number): number {
  if (!acrossY(world)) return y
  let out = y
  while (out < 0) out += world.height
  while (out >= world.height) out -= world.height
  return out
}
/** A difference along x made the short way round. */
export function gapX(world: Edges, d: number): number {
  if (!acrossX(world)) return d
  const half = world.width / 2
  return d > half ? d - world.width : d < -half ? d + world.width : d
}
export function gapY(world: Edges, d: number): number {
  if (!acrossY(world)) return d
  const half = world.height / 2
  return d > half ? d - world.height : d < -half ? d + world.height : d
}
/** Bring a thing back onto the arena, in place. */
export function onArena<T extends { x: number; y: number }>(world: Edges, thing: T): T {
  if (world.wrap) {
    thing.x = wrapX(world, thing.x)
    thing.y = wrapY(world, thing.y)
  }
  return thing
}

/** The tile index under a point, or -1 off the arena. Past an edge that wraps is not off it. */
export function tileAt(world: ArenaWorld, x: number, y: number): number {
  let col = Math.floor(x / TILE)
  let row = Math.floor(y / TILE)
  if (acrossX(world)) col = ((col % world.cols) + world.cols) % world.cols
  if (acrossY(world)) row = ((row % world.rows) + world.rows) % world.rows
  if (col < 0 || row < 0 || col >= world.cols || row >= world.rows) return -1
  return row * world.cols + col
}

export function solidAt(world: ArenaWorld, x: number, y: number): boolean {
  const at = tileAt(world, x, y)
  return at < 0 || world.solid[at] === 1
}

/** Whether a disc fits on open ground: used to keep spawns out of walls. */
export function discClear(world: ArenaWorld, x: number, y: number, radius: number): boolean {
  const c0 = Math.floor((x - radius) / TILE)
  const c1 = Math.floor((x + radius) / TILE)
  const r0 = Math.floor((y - radius) / TILE)
  const r1 = Math.floor((y + radius) / TILE)
  for (let row = r0; row <= r1; row += 1) {
    for (let col = c0; col <= c1; col += 1) {
      const at = tileAt(world, (col + 0.5) * TILE, (row + 0.5) * TILE)
      if (at < 0 || world.solid[at] || world.cells[at] === PIT) return false
    }
  }
  return true
}
