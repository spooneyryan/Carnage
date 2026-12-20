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

export type { MeshData }

export const ROCK_RIM = TILE_TERRAIN_DEFAULTS.moundRim
export const ROCK_RISE = TILE_TERRAIN_DEFAULTS.moundRise
export const ROCK_LEVELS = TILE_TERRAIN_DEFAULTS.moundLevels
export const RIM_TILES = TILE_TERRAIN_DEFAULTS.rimTiles
export const CONCRETE_TOP = TILE_TERRAIN_DEFAULTS.blockTop
export const PIT_DEPTH = TILE_TERRAIN_DEFAULTS.pitDepth

/** How each ground kind stands: rock is a mound, concrete a block, a pit a hole. */
const STANDS: readonly TileStand[] = GROUND.map((kind) => (kind.char === '#' ? 'mound' : kind.char === 'c' ? 'block' : kind.char === 'p' ? 'pit' : 'floor'))

type Grid = Pick<ArenaWorld, 'cols' | 'rows' | 'cells'> & { wrap?: boolean }

/**
 * A wraparound arena three times over each way: itself in the middle and
 * itself again on every side, which is what is seen past its edges. Built
 * as one map so rock that crosses an edge is one piece of rock, with a face
 * wherever it meets open ground and none where it meets itself.
 */
function tiled(world: Grid): Grid {
  const cols = world.cols * 3
  const rows = world.rows * 3
  const cells = new Uint8Array(cols * rows)
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) cells[row * cols + col] = world.cells[(row % world.rows) * world.cols + (col % world.cols)]!
  }
  return { cols, rows, cells }
}

/**
 * One arena's terrain, built once however many times it is asked for. A
 * walled arena has GameBase's rim of rock round it. A wraparound one has
 * none: it is built three times over (see `tiled`), and its mesh starts
 * one arena up and to the left of the arena itself: `wallsOrigin`.
 */
const built = new WeakMap<Grid, TileTerrain>()
export function terrainOf(world: Grid): TileTerrain {
  let found = built.get(world)
  if (!found) {
    found = world.wrap ? buildTileTerrain(tiled(world), { tile: TILE, stand: STANDS, rimTiles: 0 }) : buildTileTerrain(world, { tile: TILE, stand: STANDS })
    built.set(world, found)
  }
  return found
}

/** Where the terrain's mesh goes: at the arena's own corner, or one arena before it when it is a wraparound arena built three times over. */
export const wallsOrigin = (world: Grid): { x: number; y: number } => (world.wrap ? { x: -world.cols * TILE, y: -world.rows * TILE } : { x: 0, y: 0 })

/** The height of the top of the tile under a point. Past the edge of a walled arena that is its rim; of a wraparound one, its far side. */
function topAt(world: Grid, x: number, y: number): number {
  if (!world.wrap) return terrainOf(world).heightAt(x, y)
  const width = world.cols * TILE
  const height = world.rows * TILE
  // Looked up in the middle one of the three.
  return terrainOf(world).heightAt(x - Math.floor(x / width) * width + width, y - Math.floor(y / height) * height + height)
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
