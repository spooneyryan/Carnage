// The arena editor's arithmetic, apart from its page so the tests can reach
// it: which tiles a brush, line, rectangle, ellipse or fill covers, where the
// mirror puts their twins, and what is wrong with an arena before anyone
// drives on it. Nothing here touches the DOM.

import { BASE_RADIUS, GROUND, PIT, TILE, buildArena, decodeGround, groundIndex, MAX_PATCHES, type ArenaDoc, type SpotKind } from '../sim/index.js'

export type Mirror = 'none' | 'x' | 'y' | 'both' | 'point'

export const MIRRORS: ReadonlyArray<{ id: Mirror; label: string }> = [
  { id: 'none', label: 'Off' },
  { id: 'x', label: 'Left ↔ right' },
  { id: 'y', label: 'Top ↕ bottom' },
  { id: 'both', label: 'Four ways' },
  { id: 'point', label: 'Turned half round' },
]

type Cell = [number, number]

/** The tile and its twins under the mirror, without repeats. */
export function mirrorCells(col: number, row: number, cols: number, rows: number, mirror: Mirror): Cell[] {
  const out: Cell[] = [[col, row]]
  const fx = cols - 1 - col
  const fy = rows - 1 - row
  if (mirror === 'x' || mirror === 'both') out.push([fx, row])
  if (mirror === 'y' || mirror === 'both') out.push([col, fy])
  if (mirror === 'both' || mirror === 'point') out.push([fx, fy])
  return dedupe(out)
}

/** The same for a point in pixels, such as a spot or a start. */
export function mirrorPoint(x: number, y: number, width: number, height: number, mirror: Mirror): Cell[] {
  const out: Cell[] = [[x, y]]
  if (mirror === 'x' || mirror === 'both') out.push([width - x, y])
  if (mirror === 'y' || mirror === 'both') out.push([x, height - y])
  if (mirror === 'both' || mirror === 'point') out.push([width - x, height - y])
  return dedupe(out)
}

/**
 * Where the OTHER car starts when one is placed under a mirror, facing the
 * mirrored way. Four ways has no single twin, so it turns half round.
 */
export function mirrorStart(x: number, y: number, angle: number, width: number, height: number, mirror: Mirror): { x: number; y: number; angle: number } | null {
  switch (mirror) {
    case 'none':
      return null
    case 'x':
      return { x: width - x, y, angle: wrapDegrees(180 - angle) }
    case 'y':
      return { x, y: height - y, angle: wrapDegrees(-angle) }
    case 'both':
    case 'point':
      return { x: width - x, y: height - y, angle: wrapDegrees(angle + 180) }
  }
}

export function wrapDegrees(angle: number): number {
  const a = Math.round(angle) % 360
  return a < 0 ? a + 360 : a
}

function dedupe(cells: Cell[]): Cell[] {
  const seen = new Set<string>()
  return cells.filter(([a, b]) => {
    const key = `${a},${b}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** A round brush `size` tiles across, centred on the tile. */
export function brushCells(col: number, row: number, size: number): Cell[] {
  const out: Cell[] = []
  const r = (size - 1) / 2
  const reach = Math.ceil(r)
  for (let dy = -reach; dy <= reach; dy += 1) {
    for (let dx = -reach; dx <= reach; dx += 1) {
      if (dx * dx + dy * dy <= (r + 0.5) * (r + 0.5)) out.push([col + dx, row + dy])
    }
  }
  return out
}

/** The tiles a straight line crosses, end to end (Bresenham). */
export function lineCells(c0: number, r0: number, c1: number, r1: number): Cell[] {
  const out: Cell[] = []
  const dx = Math.abs(c1 - c0)
  const dy = -Math.abs(r1 - r0)
  const sx = c0 < c1 ? 1 : -1
  const sy = r0 < r1 ? 1 : -1
  let err = dx + dy
  let c = c0
  let r = r0
  for (;;) {
    out.push([c, r])
    if (c === c1 && r === r1) return out
    const e2 = 2 * err
    if (e2 >= dy) {
      err += dy
      c += sx
    }
    if (e2 <= dx) {
      err += dx
      r += sy
    }
  }
}

export function rectCells(c0: number, r0: number, c1: number, r1: number, filled: boolean): Cell[] {
  const out: Cell[] = []
  const [left, right] = c0 < c1 ? [c0, c1] : [c1, c0]
  const [top, bottom] = r0 < r1 ? [r0, r1] : [r1, r0]
  for (let r = top; r <= bottom; r += 1) {
    for (let c = left; c <= right; c += 1) {
      if (filled || r === top || r === bottom || c === left || c === right) out.push([c, r])
    }
  }
  return out
}

/** The ellipse inside the box from one corner to the other. */
export function ellipseCells(c0: number, r0: number, c1: number, r1: number, filled: boolean): Cell[] {
  const [left, right] = c0 < c1 ? [c0, c1] : [c1, c0]
  const [top, bottom] = r0 < r1 ? [r0, r1] : [r1, r0]
  const cx = (left + right + 1) / 2
  const cy = (top + bottom + 1) / 2
  const rx = (right - left + 1) / 2
  const ry = (bottom - top + 1) / 2
  const inside = (c: number, r: number): boolean => {
    const x = (c + 0.5 - cx) / rx
    const y = (r + 0.5 - cy) / ry
    return x * x + y * y <= 1
  }
  const out: Cell[] = []
  for (let r = top; r <= bottom; r += 1) {
    for (let c = left; c <= right; c += 1) {
      if (!inside(c, r)) continue
      if (filled || !inside(c - 1, r) || !inside(c + 1, r) || !inside(c, r - 1) || !inside(c, r + 1)) out.push([c, r])
    }
  }
  return out
}

/** Every tile joined to this one, edge to edge, by the same ground. */
export function fillCells(cells: Uint8Array, cols: number, rows: number, col: number, row: number): Cell[] {
  if (col < 0 || row < 0 || col >= cols || row >= rows) return []
  const target = cells[row * cols + col]
  const seen = new Uint8Array(cols * rows)
  const out: Cell[] = []
  const stack = [row * cols + col]
  seen[row * cols + col] = 1
  while (stack.length) {
    const i = stack.pop()!
    const c = i % cols
    const r = (i - c) / cols
    out.push([c, r])
    const next = [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, r > 0 ? i - cols : -1, r < rows - 1 ? i + cols : -1]
    for (const n of next) {
      if (n < 0 || seen[n] || cells[n] !== target) continue
      seen[n] = 1
      stack.push(n)
    }
  }
  return out
}

/** A car can drive here: not solid and not a pit. */
const passable = (code: number): boolean => code !== PIT && !GROUND[code]?.solid

/** Every tile a car could drive to from this one. */
export function reachableFrom(cells: Uint8Array, cols: number, rows: number, col: number, row: number): Uint8Array {
  const seen = new Uint8Array(cols * rows)
  if (col < 0 || row < 0 || col >= cols || row >= rows || !passable(cells[row * cols + col]!)) return seen
  const stack = [row * cols + col]
  seen[row * cols + col] = 1
  while (stack.length) {
    const i = stack.pop()!
    const c = i % cols
    const r = (i - c) / cols
    const next = [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, r > 0 ? i - cols : -1, r < rows - 1 ? i + cols : -1]
    for (const n of next) {
      if (n < 0 || seen[n] || !passable(cells[n]!)) continue
      seen[n] = 1
      stack.push(n)
    }
  }
  return seen
}

export interface Problem {
  /** `error`: the match would be broken. `warning`: it plays, but oddly. */
  level: 'error' | 'warning'
  text: string
  /** Where, in pixels, so the editor can show it. */
  x?: number
  y?: number
}

const SPOT_NAMES: Record<SpotKind, string> = {
  power: 'weapon spot',
  gas: 'gas spot',
  shrine: 'shrine',
  token: 'token spot',
  crate: 'crate spot',
  base1: 'red base',
  base2: 'blue base',
  pad: 'control pad',
  barrel: 'barrel',
  zipper: 'zipper',
  ramp: 'ramp',
  gate: 'gate',
}

/** What is wrong with an arena, worst first. An empty list means it is ready. */
export function arenaProblems(doc: ArenaDoc): Problem[] {
  const out: Problem[] = []
  const cells = decodeGround(doc)
  const { cols, rows } = doc
  const at = (x: number, y: number): number => {
    const c = Math.min(cols - 1, Math.max(0, Math.floor(x / TILE)))
    const r = Math.min(rows - 1, Math.max(0, Math.floor(y / TILE)))
    return r * cols + c
  }

  const spawns = doc.spawns.slice(0, 2)
  spawns.forEach((spawn, i) => {
    const code = cells[at(spawn.x, spawn.y)]!
    if (!passable(code)) out.push({ level: 'error', text: `Car ${i + 1} starts on ${GROUND[code]!.name.toLowerCase()}`, x: spawn.x, y: spawn.y })
  })

  // A ramp takes a car over what it cannot drive through, so with one about, "cannot be reached" proves nothing.
  const ramps = doc.spots.some((s) => s.kind === 'ramp')
  // An arena with gates is a time-trial course: it has no shooting, and no gas to run out of.
  const course = doc.spots.some((s) => s.kind === 'gate')
  const first = spawns[0]!
  const reach = reachableFrom(cells, cols, rows, Math.floor(first.x / TILE), Math.floor(first.y / TILE))
  const second = spawns[1]!
  if (!ramps && !course && passable(cells[at(first.x, first.y)]!) && passable(cells[at(second.x, second.y)]!) && !reach[at(second.x, second.y)]) {
    out.push({ level: 'error', text: 'The two cars cannot drive to each other', x: second.x, y: second.y })
  }

  let unreachable = 0
  let blocked = 0
  for (const spot of doc.spots) {
    const i = at(spot.x, spot.y)
    if (!passable(cells[i]!)) {
      blocked += 1
      if (blocked <= 3) out.push({ level: 'warning', text: `A ${SPOT_NAMES[spot.kind]} is on ${GROUND[cells[i]!]!.name.toLowerCase()}: nothing appears there`, x: spot.x, y: spot.y })
    } else if (!reach[i] && !ramps) {
      unreachable += 1
      if (unreachable <= 3) out.push({ level: 'warning', text: `A ${SPOT_NAMES[spot.kind]} cannot be reached from car 1's start`, x: spot.x, y: spot.y })
    }
  }
  if (blocked > 3) out.push({ level: 'warning', text: `…and ${blocked - 3} more spots on rock, concrete or a pit` })
  if (unreachable > 3) out.push({ level: 'warning', text: `…and ${unreachable - 3} more spots nobody can reach` })

  const count = (kind: string) => doc.spots.filter((s) => s.kind === kind).length
  if (count('gas') === 0 && !course) out.push({ level: 'warning', text: 'No gas spots: cans still turn up, anywhere at all' })
  if (count('power') === 0 && !course) out.push({ level: 'warning', text: 'No weapon spots: weapons still turn up, anywhere at all' })

  // The other ways to win. An arena without their spots still plays them
  // (the game finds stand-ins), so only spots that are there are judged.
  const pads = count('pad')
  if (pads > 0 && pads % 2 === 0) out.push({ level: 'warning', text: `${pads} control pads: an even number can leave the two cars level for good. An odd number always has someone ahead.` })
  const world = buildArena(doc)
  const [red, blue] = world.bases
  // A base not placed is stood in for by a car's start, so judge them only as a pair.
  if ((count('base1') > 0) !== (count('base2') > 0)) {
    const has = count('base1') > 0 ? 'red' : 'blue'
    out.push({ level: 'warning', text: `Only the ${has} base is placed: the other side's will be its car's start` })
  }
  if (count('base1') > 0 && count('base2') > 0 && red && blue) {
    if (Math.hypot(red.x - blue.x, red.y - blue.y) < BASE_RADIUS * 2) {
      out.push({ level: 'warning', text: 'The two bases overlap: a crate or a flag could count for both', x: blue.x, y: blue.y })
    }
    const near = (base: { x: number; y: number }, seat: number) => {
      const spawn = doc.spawns[seat]!
      return Math.hypot(base.x - spawn.x, base.y - spawn.y)
    }
    const [a, b] = [near(red, 0), near(blue, 1)]
    if (Math.abs(a - b) > Math.max(400, 0.35 * Math.max(a, b))) {
      out.push({ level: 'warning', text: `Uneven bases: red's is ${Math.round(a / TILE)} tiles from car 1's start, blue's ${Math.round(b / TILE)} from car 2's`, x: a > b ? red.x : blue.x, y: a > b ? red.y : blue.y })
    }
  }


  if (world.dropped > 0) {
    out.push({
      level: 'warning',
      text: `Too busy: ${world.dropped} patches of ground past the ${MAX_PATCHES} the cars can feel drive like ${GROUND[groundIndex(doc.base)]!.name.toLowerCase()}. Fewer, larger areas fix it.`,
    })
  }
  return out
}

/** How many separate patches the ground comes to, and how many of them the cars cannot feel. */
export function patchCount(doc: ArenaDoc): { used: number; dropped: number } {
  const world = buildArena(doc)
  return { used: world.patches, dropped: world.dropped }
}
