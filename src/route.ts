// ROUTES ACROSS AN ARENA, for the computer driver.
//
// A car is wide and the arena is a grid of tiles, so a route is a walk over
// tiles a car can drive on, kept off the walls: a tile beside rock or a pit
// costs more than open ground, so routes keep to the middle of a gap and
// only hug a wall where there is no other way. A narrow path three tiles
// wide is still a route, down its middle.
//
// `distanceField` floods out from a goal (Dijkstra over eight neighbours,
// never cutting a corner), and `waypoint` walks downhill from a car a few
// tiles to the point it should steer at. Local and presentation-free: the
// driver runs on one machine, so none of this has to be deterministic.

import { GROUND, PIT, TILE, type ArenaWorld } from './sim/arena.js'

export interface RouteMap {
  cols: number
  rows: number
  /** Per tile: 0 where no car can go, else what crossing it costs. */
  cost: Uint8Array
  /** A wraparound arena: the tile past an edge that wraps is the one at the opposite edge. */
  wrap: boolean
  wrapsX: boolean
  wrapsY: boolean
}

/** A column or row of a wraparound map, brought back onto it. */
const onto = (n: number, size: number): number => ((n % size) + size) % size

const OPEN = 10
const NEAR_WALL = 30
const DIAGONAL = 1.4142

const maps = new WeakMap<ArenaWorld, RouteMap>()

/** The cost of every tile of an arena, worked out once per arena. */
export function routeMap(world: ArenaWorld): RouteMap {
  const cached = maps.get(world)
  if (cached) return cached
  const { cols, rows, cells } = world
  const closed = (col: number, row: number) => {
    if (world.wrapsX) col = onto(col, cols)
    if (world.wrapsY) row = onto(row, rows)
    if (col < 0 || row < 0 || col >= cols || row >= rows) return true
    const code = cells[row * cols + col]!
    return GROUND[code]!.solid || code === PIT
  }
  const cost = new Uint8Array(cols * rows)
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      if (closed(col, row)) continue
      let nearWall = false
      for (let dy = -1; dy <= 1 && !nearWall; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if (closed(col + dx, row + dy)) nearWall = true
      cost[row * cols + col] = nearWall ? NEAR_WALL : OPEN
    }
  }
  const map = { cols, rows, cost, wrap: world.wrap, wrapsX: world.wrapsX, wrapsY: world.wrapsY }
  maps.set(world, map)
  return map
}

/** A binary heap of tile indices keyed by distance: small, and enough here. */
class Heap {
  private items: number[] = []
  constructor(private readonly key: Float64Array) {}
  get size(): number {
    return this.items.length
  }
  push(item: number): void {
    const items = this.items
    items.push(item)
    let i = items.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (this.key[items[parent]!]! <= this.key[item]!) break
      items[i] = items[parent]!
      i = parent
    }
    items[i] = item
  }
  pop(): number {
    const items = this.items
    const top = items[0]!
    const last = items.pop()!
    if (items.length > 0) {
      let i = 0
      for (;;) {
        const l = i * 2 + 1
        const r = l + 1
        let least = i
        const at = (k: number) => this.key[k === i ? last : items[k]!]!
        if (l < items.length && at(l) < at(least)) least = l
        if (r < items.length && at(r) < at(least)) least = r
        if (least === i) break
        items[i] = items[least]!
        i = least
      }
      items[i] = last
    }
    return top
  }
}

const NEIGHBOURS: ReadonlyArray<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]

/** How far every tile is from a goal tile, by the cheapest route; Infinity where none reaches. */
export function distanceField(map: RouteMap, goalCol: number, goalRow: number): Float64Array {
  const { cols, rows, cost, wrapsX, wrapsY } = map
  const field = new Float64Array(cols * rows).fill(Infinity)
  if (goalCol < 0 || goalRow < 0 || goalCol >= cols || goalRow >= rows) return field
  const start = goalRow * cols + goalCol
  field[start] = 0
  const heap = new Heap(field)
  heap.push(start)
  while (heap.size > 0) {
    const at = heap.pop()
    const col = at % cols
    const row = (at - col) / cols
    const here = field[at]!
    for (const [dx, dy] of NEIGHBOURS) {
      const c = wrapsX ? onto(col + dx, cols) : col + dx
      const r = wrapsY ? onto(row + dy, rows) : row + dy
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue
      const next = r * cols + c
      const step = cost[next]!
      if (step === 0) continue
      // A diagonal only between two open sides: never through a corner.
      if (dx !== 0 && dy !== 0 && (cost[row * cols + c] === 0 || cost[r * cols + col] === 0)) continue
      const d = here + step * (dx !== 0 && dy !== 0 ? DIAGONAL : 1)
      if (d < field[next]!) {
        field[next] = d
        heap.push(next)
      }
    }
  }
  return field
}

/**
 * The point to steer at: `look` tiles downhill from where the car is, or
 * null when no route reaches it (it is off the map, or walled off). On a
 * wraparound map the route may go over an edge, and the point is then past
 * it: where to steer, not a place on the map.
 */
export function waypoint(map: RouteMap, field: Float64Array, x: number, y: number, look = 4): { x: number; y: number } | null {
  if (map.wrap) return waypointRound(map, field, x, y, look)
  const { cols, rows } = map
  let col = Math.floor(x / TILE)
  let row = Math.floor(y / TILE)
  if (col < 0 || row < 0 || col >= cols || row >= rows) return null
  if (!Number.isFinite(field[row * cols + col]!)) {
    // On a tile the map calls closed (an edge of a wall): start from the best neighbour.
    let best = Infinity
    for (const [dx, dy] of NEIGHBOURS) {
      const c = col + dx
      const r = row + dy
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue
      if (field[r * cols + c]! < best) {
        best = field[r * cols + c]!
        col = c
        row = r
      }
    }
    if (!Number.isFinite(best)) return null
  }
  for (let k = 0; k < look; k += 1) {
    let best = field[row * cols + col]!
    let nextCol = col
    let nextRow = row
    for (const [dx, dy] of NEIGHBOURS) {
      const c = col + dx
      const r = row + dy
      if (c < 0 || r < 0 || c >= cols || r >= rows) continue
      if (field[r * cols + c]! < best) {
        best = field[r * cols + c]!
        nextCol = c
        nextRow = r
      }
    }
    if (nextCol === col && nextRow === row) break
    col = nextCol
    row = nextRow
  }
  return { x: (col + 0.5) * TILE, y: (row + 0.5) * TILE }
}

/** The same on a wraparound map: columns and rows run on past the edges that wrap, and are looked up where they wrap to. */
function waypointRound(map: RouteMap, field: Float64Array, x: number, y: number, look: number): { x: number; y: number } | null {
  const { cols, rows, wrapsX, wrapsY } = map
  const at = (col: number, row: number): number => {
    if ((!wrapsX && (col < 0 || col >= cols)) || (!wrapsY && (row < 0 || row >= rows))) return Infinity
    return field[onto(row, rows) * cols + onto(col, cols)]!
  }
  let col = Math.floor(x / TILE)
  let row = Math.floor(y / TILE)
  const steps = Number.isFinite(at(col, row)) ? look : look + 1
  for (let k = 0; k < steps; k += 1) {
    let best = at(col, row)
    let nextCol = col
    let nextRow = row
    for (const [dx, dy] of NEIGHBOURS) {
      const d = at(col + dx, row + dy)
      if (d < best) {
        best = d
        nextCol = col + dx
        nextRow = row + dy
      }
    }
    if (nextCol === col && nextRow === row) break
    col = nextCol
    row = nextRow
  }
  if (!Number.isFinite(at(col, row))) return null
  return { x: (col + 0.5) * TILE, y: (row + 0.5) * TILE }
}
