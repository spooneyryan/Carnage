// THE ARENA IN THREE DIMENSIONS, as plain numbers.
//
// The simulation's arena is a grid of tiles. Seen from a car rather than from
// above, the solid ones have to stand up: rock becomes mounds that rise away
// from their edges, concrete becomes flat-topped blocks, and a pit becomes a
// hole with walls and a floor. All of that is worked out here into flat
// arrays of triangles, with no drawing library in sight, so it can be tested
// in node and handed to whatever draws it (scene.ts).
//
// Everything is in the simulation's own pixels: x is x, the simulation's y is
// z here, and y is up. A wall stands exactly on the edge of its tile, so what
// a car bumps into is what the driver sees.

import { GROUND, TILE, type ArenaWorld } from '../../sim/index.js'

/** How far rock rises at its rim, how much more for each tile in from it, and how deep it goes. */
export const ROCK_RIM = 58
export const ROCK_RISE = 30
export const ROCK_LEVELS = 3
/** Rock past the arena's edge climbs one level further: the rim of the bowl. */
export const RIM_TILES = 5
export const CONCRETE_TOP = 46
export const PIT_DEPTH = 70

const ROCK = GROUND.findIndex((kind) => kind.char === '#')
const CONCRETE = GROUND.findIndex((kind) => kind.char === 'c')
const PIT_CODE = GROUND.findIndex((kind) => kind.char === 'p')

/** A repeatable 0..1 from a position and a salt. Presentation only. */
export function hash(x: number, y: number, salt = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(salt | 0, 2147483647)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

export interface MeshData {
  /** Three numbers a corner, three corners a triangle. */
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array
  /** Two numbers a corner: across and up, in world pixels over 160. */
  uvs: Float32Array
}

/**
 * The arena with a margin of rock round it, so the walls can ask about any
 * tile without caring where the edge is.
 */
interface Padded {
  cols: number
  rows: number
  margin: number
  /** GROUND index per tile; everything past the arena is rock. */
  code: Uint8Array
  /** For rock: tiles in from the nearest tile that is not rock, 1 at its rim. 0 for anything else. */
  depth: Uint8Array
}

function pad(world: Pick<ArenaWorld, 'cols' | 'rows' | 'cells'>): Padded {
  const margin = RIM_TILES
  const cols = world.cols + margin * 2
  const rows = world.rows + margin * 2
  const code = new Uint8Array(cols * rows).fill(ROCK)
  for (let row = 0; row < world.rows; row += 1) {
    for (let col = 0; col < world.cols; col += 1) code[(row + margin) * cols + col + margin] = world.cells[row * world.cols + col]!
  }
  // Depth by peeling: a rock tile beside anything else is 1, beside a 1 is 2, and so on.
  const depth = new Uint8Array(cols * rows)
  const most = ROCK_LEVELS + 2
  for (let i = 0; i < code.length; i += 1) depth[i] = code[i] === ROCK ? most : 0
  for (let level = 1; level < most; level += 1) {
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const i = row * cols + col
        if (depth[i]! < most) continue
        let least = most
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            const r = row + dr
            const c = col + dc
            // Past the margin it is rock for ever: as deep as it gets.
            const d = r < 0 || c < 0 || r >= rows || c >= cols ? most : depth[r * cols + c]!
            if (d < least) least = d
          }
        }
        if (least === level - 1) depth[i] = level
      }
    }
  }
  return { cols, rows, margin, code, depth }
}

/** How high the ground stands at a corner where four tiles meet (padded tile coordinates). */
function cornerHeight(grid: Padded, col: number, row: number): number {
  let least = 99
  for (let dr = -1; dr <= 0; dr += 1) {
    for (let dc = -1; dc <= 0; dc += 1) {
      const r = row + dr
      const c = col + dc
      const d = r < 0 || c < 0 || r >= grid.rows || c >= grid.cols ? ROCK_LEVELS + 2 : grid.depth[r * grid.cols + c]!
      if (d < least) least = d
    }
  }
  if (least === 0) least = 1
  // Outside the arena the rock keeps climbing one level more than inside it.
  const inside = col > grid.margin && row > grid.margin && col < grid.cols - grid.margin && row < grid.rows - grid.margin
  const levels = Math.min(inside ? ROCK_LEVELS : ROCK_LEVELS + 1, least - 1)
  const rough = hash(col, row, 71)
  return ROCK_RIM + levels * ROCK_RISE + rough * (levels > 0 ? 22 : 12)
}

/**
 * How far in from the corner of its tile the top of a rock stands (padded tile
 * coordinates of the corner), so a rock tapers as it rises instead of
 * standing as a box. Its foot stays on the tile's edge, where a car meets it.
 * Nothing where the corner is rock on every side, or on none.
 */
function cornerLean(grid: Padded, col: number, row: number): [number, number] {
  let x = 0
  let z = 0
  for (let dr = -1; dr <= 0; dr += 1) {
    for (let dc = -1; dc <= 0; dc += 1) {
      const r = row + dr
      const c = col + dc
      const rock = r < 0 || c < 0 || r >= grid.rows || c >= grid.cols || grid.code[r * grid.cols + c] === ROCK
      if (!rock) continue
      x += dc === 0 ? 1 : -1
      z += dr === 0 ? 1 : -1
    }
  }
  const length = Math.hypot(x, z)
  if (length === 0) return [0, 0]
  const lean = 8 + hash(col, row, 83) * 7
  return [(x / length) * lean, (z / length) * lean]
}

/**
 * The highest a tile's top stands, one number per arena tile, 0 for open
 * ground: what a camera has to clear to see over it.
 */
export function buildHeights(world: Pick<ArenaWorld, 'cols' | 'rows' | 'cells'>): Float32Array {
  const grid = pad(world)
  const out = new Float32Array(world.cols * world.rows)
  for (let row = 0; row < world.rows; row += 1) {
    for (let col = 0; col < world.cols; col += 1) {
      const c = col + grid.margin
      const r = row + grid.margin
      const code = grid.code[r * grid.cols + c]!
      if (code === CONCRETE) out[row * world.cols + col] = CONCRETE_TOP
      else if (code === ROCK) {
        out[row * world.cols + col] = Math.max(cornerHeight(grid, c, r), cornerHeight(grid, c + 1, r), cornerHeight(grid, c, r + 1), cornerHeight(grid, c + 1, r + 1))
      }
    }
  }
  return out
}

/** The height of the top of the tile under a point, 0 on open ground; past the edge it is as tall as rock gets. */
export function heightAt(world: Pick<ArenaWorld, 'cols' | 'rows'>, heights: Float32Array, x: number, y: number): number {
  const col = Math.floor(x / TILE)
  const row = Math.floor(y / TILE)
  if (col < 0 || row < 0 || col >= world.cols || row >= world.rows) return ROCK_RIM + (ROCK_LEVELS + 1) * ROCK_RISE + 22
  return heights[row * world.cols + col]!
}

type Vec = [number, number, number]
type Rgb = [number, number, number]

const hex = (text: string): Rgb => {
  const n = parseInt(text.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k]
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

const ROCK_LOW = hex('#6a635c')
const ROCK_HIGH = hex('#9a9288')
const ROCK_FOOT = hex('#4a443f')
const CONCRETE_COLOUR = hex('#aaa69d')
const CONCRETE_FOOT = hex('#6f6b64')
const STRIPE = hex('#d9b52c')
const PIT_LIP = hex('#3a2c1e')
const PIT_FLOOR = hex('#050506')

/**
 * Every solid tile as a top and the sides that show, and every pit as walls
 * and a floor, in one list of triangles. Corners wind anticlockwise seen from
 * outside, and each triangle carries its own flat normal.
 */
export function buildWalls(world: Pick<ArenaWorld, 'cols' | 'rows' | 'cells'>): MeshData {
  const grid = pad(world)
  const positions: number[] = []
  const normals: number[] = []
  const colors: number[] = []
  const uvs: number[] = []

  const tri = (a: Vec, b: Vec, c: Vec, ca: Rgb, cb: Rgb, cc: Rgb, ua: [number, number], ub: [number, number], uc: [number, number]): void => {
    const ux = b[0] - a[0]
    const uy = b[1] - a[1]
    const uz = b[2] - a[2]
    const vx = c[0] - a[0]
    const vy = c[1] - a[1]
    const vz = c[2] - a[2]
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const length = Math.hypot(nx, ny, nz) || 1
    nx /= length
    ny /= length
    nz /= length
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz)
    colors.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2])
    uvs.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1])
  }

  /** A top (or a floor): four corners going round, facing up. */
  const top = (p00: Vec, p10: Vec, p11: Vec, p01: Vec, c00: Rgb, c10: Rgb, c11: Rgb, c01: Rgb): void => {
    const uv = (p: Vec): [number, number] => [p[0] / 160, p[2] / 160]
    tri(p00, p01, p11, c00, c01, c11, uv(p00), uv(p01), uv(p11))
    tri(p00, p11, p10, c00, c11, c10, uv(p00), uv(p11), uv(p10))
  }

  /**
   * A side between two points along a tile's edge, from `low` up to a height
   * at each end, facing (nx, nz). Nothing when it has no height.
   */
  const side = (ax: number, az: number, bx: number, bz: number, lowA: number, lowB: number, highA: number, highB: number, nx: number, nz: number, foot: Rgb, head: Rgb, leanA: readonly [number, number] = [0, 0], leanB: readonly [number, number] = [0, 0]): void => {
    if (highA - lowA < 0.5 && highB - lowB < 0.5) return
    const a0: Vec = [ax, lowA, az]
    const b0: Vec = [bx, lowB, bz]
    const a1: Vec = [ax + leanA[0], Math.max(lowA, highA), az + leanA[1]]
    const b1: Vec = [bx + leanB[0], Math.max(lowB, highB), bz + leanB[1]]
    const along = Math.abs(bx - ax) + Math.abs(bz - az)
    const base = (ax + az) / 160
    const u0: [number, number] = [base, a0[1] / 160]
    const u1: [number, number] = [base + along / 160, b0[1] / 160]
    const u2: [number, number] = [base, a1[1] / 160]
    const u3: [number, number] = [base + along / 160, b1[1] / 160]
    // Which way round faces outward depends on the side: try one, and turn it over if it faces in.
    const ex = b0[0] - a0[0]
    const ez = b0[2] - a0[2]
    // The normal of (a0, b0, a1) is (-ez, 0, ex): where that points away from (nx, nz), go round the other way.
    const outward = -ez * nx + ex * nz
    if (outward < 0) {
      tri(a0, a1, b0, foot, head, foot, u0, u2, u1)
      tri(b0, a1, b1, foot, head, head, u1, u2, u3)
    } else {
      tri(a0, b0, a1, foot, foot, head, u0, u1, u2)
      tri(b0, b1, a1, foot, head, head, u1, u3, u2)
    }
  }

  const codeAt = (col: number, row: number): number => (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows ? ROCK : grid.code[row * grid.cols + col]!)
  const solid = (code: number): boolean => GROUND[code]!.solid
  /** The floor a side stands on beside a tile of this kind. */
  const floorOf = (code: number): number => (code === PIT_CODE ? -PIT_DEPTH : 0)
  /** How high a tile's top is at one of its corners (padded tile coordinates of the corner). */
  const topAt = (code: number, col: number, row: number): number => (code === CONCRETE ? CONCRETE_TOP : code === ROCK ? cornerHeight(grid, col, row) : floorOf(code))

  const off = grid.margin * TILE
  for (let row = 0; row < grid.rows; row += 1) {
    for (let col = 0; col < grid.cols; col += 1) {
      const code = codeAt(col, row)
      const isPit = code === PIT_CODE
      if (!solid(code) && !isPit) continue
      const x0 = col * TILE - off
      const x1 = x0 + TILE
      const z0 = row * TILE - off
      const z1 = z0 + TILE
      const h00 = topAt(code, col, row)
      const h10 = topAt(code, col + 1, row)
      const h11 = topAt(code, col + 1, row + 1)
      const h01 = topAt(code, col, row + 1)
      // Rock tapers: the top of each corner stands a little in from its foot.
      const still: [number, number] = [0, 0]
      const l00 = code === ROCK ? cornerLean(grid, col, row) : still
      const l10 = code === ROCK ? cornerLean(grid, col + 1, row) : still
      const l11 = code === ROCK ? cornerLean(grid, col + 1, row + 1) : still
      const l01 = code === ROCK ? cornerLean(grid, col, row + 1) : still

      // Its colours: rock lightens as it climbs and varies tile to tile, concrete is even.
      const grain = 0.9 + hash(col, row, 13) * 0.2
      const tint = (h: number): Rgb => {
        if (isPit) return PIT_FLOOR
        if (code === CONCRETE) return shade(CONCRETE_COLOUR, grain)
        return shade(mix(ROCK_LOW, ROCK_HIGH, Math.min(1, (h - ROCK_RIM) / (ROCK_LEVELS * ROCK_RISE + 20))), grain)
      }
      const foot = isPit ? PIT_FLOOR : code === CONCRETE ? CONCRETE_FOOT : ROCK_FOOT

      top([x0 + l00[0], h00, z0 + l00[1]], [x1 + l10[0], h10, z0 + l10[1]], [x1 + l11[0], h11, z1 + l11[1]], [x0 + l01[0], h01, z1 + l01[1]], tint(h00), tint(h10), tint(h11), tint(h01))
      if (code === CONCRETE && (col + row) % 2 === 0) {
        // A hazard stripe across every other block, as the map from above has.
        const y = CONCRETE_TOP + 0.4
        top([x0 + 6, y, z0 + 17], [x1 - 6, y, z0 + 17], [x1 - 6, y, z0 + 23], [x0 + 6, y, z0 + 23], STRIPE, STRIPE, STRIPE, STRIPE)
      }

      // The four sides: west, east, north, south. Each shows only where its neighbour stands lower.
      const edges: Array<[number, number, number, number, number, number, number, number, number, number, number, number, [number, number], [number, number]]> = [
        // [neighbour col, row, ax, az, bx, bz, this top at a, at b, corner a col, row, corner b col, row, lean at a, at b]
        [col - 1, row, x0, z0, x0, z1, h00, h01, col, row, col, row + 1, l00, l01],
        [col + 1, row, x1, z0, x1, z1, h10, h11, col + 1, row, col + 1, row + 1, l10, l11],
        [col, row - 1, x0, z0, x1, z0, h00, h10, col, row, col + 1, row, l00, l10],
        [col, row + 1, x0, z1, x1, z1, h01, h11, col, row + 1, col + 1, row + 1, l01, l11],
      ]
      for (const [nc, nr, ax, az, bx, bz, ha, hb, cac, car, cbc, cbr, leanA, leanB] of edges) {
        // Past the margin there is only more rock at the same height: nothing to show.
        if (nc < 0 || nr < 0 || nc >= grid.cols || nr >= grid.rows) continue
        const other = codeAt(nc, nr)
        const nx = nc - col
        const nz = nr - row
        if (isPit) {
          // A pit's wall is the ground beside it, seen from inside the hole: it faces back into the pit.
          if (other === PIT_CODE || solid(other)) continue
          side(ax, az, bx, bz, -PIT_DEPTH, -PIT_DEPTH, 0, 0, -nx, -nz, PIT_FLOOR, PIT_LIP)
          continue
        }
        const lowA = solid(other) ? topAt(other, cac, car) : floorOf(other)
        const lowB = solid(other) ? topAt(other, cbc, cbr) : floorOf(other)
        // Rock against rock shares its corners, so there is nothing between them to show.
        if (code === ROCK && other === ROCK) continue
        side(ax, az, bx, bz, lowA, lowB, ha, hb, nx, nz, lowA <= 0 ? foot : tint(lowA), tint(Math.max(ha, hb)), leanA, leanB)
      }
    }
  }

  return { positions: new Float32Array(positions), normals: new Float32Array(normals), colors: new Float32Array(colors), uvs: new Float32Array(uvs) }
}

/** One byte a tile for the ground's shader: which kind of ground it is. */
export function kindMap(world: Pick<ArenaWorld, 'cols' | 'rows' | 'cells'>): Uint8Array {
  return Uint8Array.from(world.cells)
}

export const PIT_KIND = PIT_CODE
