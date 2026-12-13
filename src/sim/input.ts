// THE INPUT: what one driver does in one tick, as one small integer.
//
// Sent every tick and compared with `===` by the prediction check, so it is a
// primitive. Analogue sticks are snapped to on/off here at the edge: both
// machines then see exactly the same steering, and a guess of "same as last
// tick" is right most of the time, which is what keeps rollback cheap.

import { bitAt, packBits } from '@ccllc/coop/determinism'

export type Input = number

export const LEFT = 0
export const RIGHT = 1
export const GAS = 2
export const BRAKE = 3
export const FIRE = 4
export const SPECIAL = 5
export const HANDBRAKE = 6

export interface Controls {
  left: boolean
  right: boolean
  gas: boolean
  brake: boolean
  fire: boolean
  special: boolean
  handbrake: boolean
}

export const NO_INPUT: Input = 0

export const pack = (c: Controls): Input =>
  packBits([c.left, c.right, c.gas, c.brake, c.fire, c.special, c.handbrake])

export const held = (input: Input, bit: number): boolean => bitAt(input, bit)

export function unpack(input: Input): Controls {
  return {
    left: held(input, LEFT),
    right: held(input, RIGHT),
    gas: held(input, GAS),
    brake: held(input, BRAKE),
    fire: held(input, FIRE),
    special: held(input, SPECIAL),
    handbrake: held(input, HANDBRAKE),
  }
}
