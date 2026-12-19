// WHERE THE CAMERA GOES, as plain numbers.
//
// Two cameras ride with a car in the 3D view: one behind and above it (the
// chase view), one where its driver sits (the cockpit view). Both are worked
// out here from the car's pose alone, with no drawing library, so the sums
// can be tested in node. Coordinates are the simulation's pixels: x and y on
// the ground, and a height above it.

import type { ArenaWorld } from '../../sim/index.js'
import { heightAt } from './ground.js'

export interface Pose {
  x: number
  y: number
  heading: number
}

export interface Shot {
  /** Where the camera is: on the ground at (x, y), `h` above it. */
  x: number
  y: number
  h: number
  /** What it looks at. */
  tx: number
  ty: number
  th: number
}

/** The chase camera at a zoom of 1: how far back it sits, and how high for that. */
export const CHASE_DISTANCE = 190
export const CHASE_LIFT = 0.42
/** The least the chase camera closes to when a wall is behind the car. */
export const CHASE_NEAREST = 36
const STEP = 8
const CLEAR = 8

/**
 * The chase view: behind the car along `yaw` (the camera's own heading, which
 * trails the car's), `distance` back and a share of that up, looking at a
 * point ahead of the bonnet. A wall between the car and the camera pulls the
 * camera in and lifts it, so the driver never looks at the inside of a rock.
 */
export function chaseShot(world: Pick<ArenaWorld, 'cols' | 'rows'>, heights: Float32Array, pose: Pose, yaw: number, distance: number, pitch = 0): Shot {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const lift = CHASE_LIFT + pitch
  const heightFor = (d: number): number => 14 + d * lift
  let reach = distance
  for (let d = STEP; d <= distance; d += STEP) {
    const top = heightAt(world, heights, pose.x - c * d, pose.y - s * d)
    if (top > 0 && heightFor(d) < top + CLEAR) {
      reach = Math.max(CHASE_NEAREST, d - STEP * 1.5)
      break
    }
  }
  // Pulled in, it rises to keep the car in sight over its own roof.
  const pulled = distance - reach
  const h = heightFor(reach) + pulled * 0.3
  return {
    x: pose.x - c * reach,
    y: pose.y - s * reach,
    h,
    tx: pose.x + Math.cos(pose.heading) * 60,
    ty: pose.y + Math.sin(pose.heading) * 60,
    th: 18,
  }
}

/**
 * The cockpit view: from the driver's eye (`forward` of the car's middle,
 * `h` up), looking along the car's heading turned by `turn`, a little down.
 */
export function cockpitShot(pose: Pose, forward: number, h: number, turn = 0, pitch = 0): Shot {
  const c = Math.cos(pose.heading)
  const s = Math.sin(pose.heading)
  const x = pose.x + c * forward
  const y = pose.y + s * forward
  const look = pose.heading + turn
  return {
    x,
    y,
    h,
    tx: x + Math.cos(look) * 200,
    ty: y + Math.sin(look) * 200,
    th: h - 12 + pitch * 200,
  }
}

/** The shorter way round from one angle to another, a share `t` of the way. */
export function turnToward(from: number, to: number, t: number): number {
  let d = to - from
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return from + d * t
}
