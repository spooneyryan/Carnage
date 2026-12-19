// WHERE THE CAMERA GOES: GameBase's cameras, over Carnage's arena.
//
// The chase and cockpit cameras are GameBase's (@ccllc/arcade/view3d). The
// chase camera asks the arena what stands behind the car, so a wall pulls it
// in and lifts it; that question is this file's only work.

import { CHASE_DEFAULTS, chaseShot as chaseOver, cockpitShot, turnToward, type Pose, type Shot } from '@ccllc/arcade/view3d'
import type { ArenaWorld } from '../../sim/index.js'
import { heightAt } from './ground.js'

export { cockpitShot, turnToward, type Pose, type Shot }

/** The chase camera at a zoom of 1: how far back it sits. */
export const CHASE_DISTANCE = 190
/** The least the chase camera closes to when a wall is behind the car. */
export const CHASE_NEAREST = CHASE_DEFAULTS.nearest

/** What stands at a point of this arena, for the chase camera to clear. */
export const arenaHeights = (world: Pick<ArenaWorld, 'cols' | 'rows' | 'cells'>, heights: Float32Array) => (x: number, y: number): number => heightAt(world, heights, x, y)

/** The chase view over this arena: behind the car along `yaw`, pulled in by any wall behind it. */
export function chaseShot(world: Pick<ArenaWorld, 'cols' | 'rows' | 'cells'>, heights: Float32Array, pose: Pose, yaw: number, distance: number, pitch = 0): Shot {
  return chaseOver(pose, yaw, distance, { heightAt: arenaHeights(world, heights), pitch })
}
