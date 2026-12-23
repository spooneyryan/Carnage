// THE ARENA IN THREE DIMENSIONS: Carnage's tiles, stood up by GameBase.
//
// GameBase's buildTileTerrain (@ccllc/arcade/view3d) stands a tile grid up:
// each kind of tile is open floor, a mound of rock that rises away from its
// edges, a flat-topped block, or a pit. This says which of Carnage's ground
// kinds is which, and keeps the names the 3D view and its tests use. The
// numbers and colours are GameBase's defaults, which were Carnage's: rock
// rises from 58 by 30 a level, concrete stands 46, a pit is 70 deep.
//
// Everything is in the simulation's own pixels: x is x, the simulation's y is
// z here, and y is up.

import { TILE_TERRAIN_DEFAULTS, buildTileTerrain, type MeshData, type TileStand, type TileTerrain } from '@ccllc/arcade/view3d'
import { GROUND, RAMP_LENGTH, RAMP_WIDTH, TILE, spotAim, type ArenaWorld } from '../../sim/index.js'
import { neon, skinId, type SkinId } from '../skin.js'

export type { MeshData }

export const ROCK_RIM = TILE_TERRAIN_DEFAULTS.moundRim
export const ROCK_RISE = TILE_TERRAIN_DEFAULTS.moundRise
export const ROCK_LEVELS = TILE_TERRAIN_DEFAULTS.moundLevels
export const RIM_TILES = TILE_TERRAIN_DEFAULTS.rimTiles
export const CONCRETE_TOP = TILE_TERRAIN_DEFAULTS.blockTop
export const PIT_DEPTH = TILE_TERRAIN_DEFAULTS.pitDepth

/** How each ground kind stands: rock is a mound, concrete a block, a pit a hole. */
const STANDS: readonly TileStand[] = GROUND.map((kind) => (kind.char === '#' ? 'mound' : kind.char === 'c' ? 'block' : kind.char === 'p' ? 'pit' : 'floor'))

type Grid = Pick<ArenaWorld, 'cols' | 'rows' | 'cells'> & { wrap?: boolean; wrapsX?: boolean; wrapsY?: boolean }

/** Which ways a grid wraps: a wraparound one without `wrapsX` and `wrapsY` wraps both. */
const across = (world: Grid): { x: boolean; y: boolean } => ({ x: Boolean(world.wrap) && world.wrapsX !== false, y: Boolean(world.wrap) && world.wrapsY !== false })

const ROCK = GROUND.findIndex((kind) => kind.char === '#')

/**
 * How a wraparound arena's terrain is laid out: three times over along each
 * way it wraps (itself in the middle and again on each side, which is what
 * is seen past those edges), and along a way it does not wrap, a rim of rock
 * as deep as GameBase's on each side, as a walled arena has.
 */
function layout(world: Grid): { x: { copies: number; pad: number }; y: { copies: number; pad: number } } {
  const ways = across(world)
  return { x: ways.x ? { copies: 3, pad: 0 } : { copies: 1, pad: RIM_TILES }, y: ways.y ? { copies: 3, pad: 0 } : { copies: 1, pad: RIM_TILES } }
}

/**
 * A wraparound arena laid out as `layout` says, as one map, so rock that
 * crosses an edge is one piece of rock, with a face wherever it meets open
 * ground and none where it meets itself.
 */
function tiled(world: Grid): Grid {
  const { x, y } = layout(world)
  const cols = world.cols * x.copies + x.pad * 2
  const rows = world.rows * y.copies + y.pad * 2
  const cells = new Uint8Array(cols * rows).fill(ROCK)
  for (let row = 0; row < rows; row += 1) {
    const r = row - y.pad
    if (r < 0 || r >= world.rows * y.copies) continue
    for (let col = 0; col < cols; col += 1) {
      const c = col - x.pad
      if (c < 0 || c >= world.cols * x.copies) continue
      cells[row * cols + col] = world.cells[(r % world.rows) * world.cols + (c % world.cols)]!
    }
  }
  return { cols, rows, cells }
}

/**
 * One arena's terrain, built once however many times it is asked for. A
 * walled arena has GameBase's rim of rock round it. A wraparound one has
 * none: it is built three times over (see `tiled`), and its mesh starts
 * one arena up and to the left of the arena itself: `wallsOrigin`.
 */
const built: Record<SkinId, WeakMap<Grid, TileTerrain>> = { classic: new WeakMap(), neon: new WeakMap() }
/**
 * What the neon skin's rock and concrete are coloured (skin.ts): rock
 * climbs from near-black to violet, concrete is a dark slab with a cyan
 * stripe, and a pit's lip is the red its edge is drawn in from above. The
 * scene lights them from inside, so these are what shows at night.
 */
const NEON_TERRAIN = {
  moundFoot: '#0a0820',
  moundLow: '#1c1556',
  moundHigh: '#7a58ff',
  block: '#0e2c3c',
  blockFoot: '#050d14',
  stripe: '#22d3ee',
  pitLip: '#ff2e5f',
  pitFloor: '#000000',
}
export function terrainOf(world: Grid): TileTerrain {
  // The shape is the same in either skin; the colours are in the mesh, so each skin has its own.
  const cache = built[skinId()]
  let found = cache.get(world)
  if (!found) {
    const colours = neon() ? NEON_TERRAIN : {}
    found = world.wrap ? buildTileTerrain(tiled(world), { tile: TILE, stand: STANDS, rimTiles: 0, colours }) : buildTileTerrain(world, { tile: TILE, stand: STANDS, colours })
    cache.set(world, found)
  }
  return found
}

/** Where the terrain's mesh goes: at the arena's own corner, or for a wraparound arena, one arena before it each way it wraps and a rim before it each way it does not. */
export function wallsOrigin(world: Grid): { x: number; y: number } {
  if (!world.wrap) return { x: 0, y: 0 }
  const { x, y } = layout(world)
  return { x: -(x.copies === 3 ? world.cols : x.pad) * TILE, y: -(y.copies === 3 ? world.rows : y.pad) * TILE }
}

/** The height of the top of the tile under a point. Past the edge of a walled arena that is its rim; of a wraparound one, its far side. */
function topAt(world: Grid, x: number, y: number): number {
  if (!world.wrap) return terrainOf(world).heightAt(x, y)
  const width = world.cols * TILE
  const height = world.rows * TILE
  const ways = across(world)
  const origin = wallsOrigin(world)
  // Along a way it wraps, looked up in the middle one of the three.
  const lx = ways.x ? x - Math.floor(x / width) * width : x
  const ly = ways.y ? y - Math.floor(y / height) * height : y
  return terrainOf(world).heightAt(lx - origin.x, ly - origin.y)
}

/** The highest a tile's top stands, one number per arena tile, 0 for open ground. */
export const buildHeights = (world: Grid): Float32Array => terrainOf(world).heights

/** Every solid tile as a top and the sides that show, and every pit as walls and a floor. */
export const buildWalls = (world: Grid): MeshData => terrainOf(world).mesh

/** The height of the top of the tile under a point, 0 on open ground; past the edge it is as tall as rock gets. */
export function heightAt(world: Grid, _heights: Float32Array, x: number, y: number): number {
  return topAt(world, x, y)
}

/**
 * The same, for a point that may be past the edge of a wraparound arena:
 * there, past the edge is the far side, not a wall of rock.
 */
export function heightOn(world: Grid, x: number, y: number): number {
  return topAt(world, x, y)
}

export const PIT_KIND = GROUND.findIndex((kind) => kind.char === 'p')

/** How high a ramp's lip stands. Only a picture: the simulation's ramp is a patch of ground that throws. */
export const RAMP_RISE = 26

/** How high a ramp's slope stands under a point: 0 off every ramp. */
export function rampRise(world: Pick<ArenaWorld, 'ramps'>, x: number, y: number): number {
  let best = 0
  for (const ramp of world.ramps) {
    const aim = spotAim(ramp)
    const along = (x - ramp.x) * aim.x + (y - ramp.y) * aim.y
    const across = (y - ramp.y) * aim.x - (x - ramp.x) * aim.y
    if (Math.abs(along) > RAMP_LENGTH / 2 || Math.abs(across) > RAMP_WIDTH / 2) continue
    best = Math.max(best, (along / RAMP_LENGTH + 0.5) * RAMP_RISE)
  }
  return best
}
