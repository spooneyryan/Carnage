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

type Grid = Pick<ArenaWorld, 'cols' | 'rows' | 'cells'>

/** One arena's terrain, built once however many times it is asked for. */
const built = new WeakMap<Grid, TileTerrain>()
export function terrainOf(world: Grid): TileTerrain {
  let found = built.get(world)
  if (!found) {
    found = buildTileTerrain(world, { tile: TILE, stand: STANDS })
    built.set(world, found)
  }
  return found
}

/** The highest a tile's top stands, one number per arena tile, 0 for open ground. */
export const buildHeights = (world: Grid): Float32Array => terrainOf(world).heights

/** Every solid tile as a top and the sides that show, and every pit as walls and a floor. */
export const buildWalls = (world: Grid): MeshData => terrainOf(world).mesh

/** The height of the top of the tile under a point, 0 on open ground; past the edge it is as tall as rock gets. */
export function heightAt(world: Grid, _heights: Float32Array, x: number, y: number): number {
  return terrainOf(world).heightAt(x, y)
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
