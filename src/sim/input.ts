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

// -- names, carried in the countdown -------------------------------------------
//
// The relay pairs two players but carries only the host's name, in the lobby.
// So each player spells their own name into the bits above the controls, one
// character a tick, for the first NAME_LENGTH ticks of the countdown, when
// nobody can drive anyway. The simulation writes what arrives onto the car,
// which makes the names part of the match: both machines agree on them,
// a rewind cannot garble them, and a rematch spells them again.

/** The longest name a match carries. */
export const NAME_LENGTH = 12
const NAME_SHIFT = 8
const NAME_MASK = 0xffff

/** A name as the match will carry it: trimmed, single-spaced, at most NAME_LENGTH. */
export function cleanName(name: string): string {
  let out = ''
  for (const ch of name.replace(/\s+/g, ' ').trim()) {
    const code = ch.charCodeAt(0)
    if (ch.length !== 1 || !nameCodeOk(code)) continue
    out += ch
    if (out.length >= NAME_LENGTH) break
  }
  return out.trim()
}

/** Characters a name may hold: printable, one UTF-16 unit, no controls. */
export function nameCodeOk(code: number): boolean {
  return code >= 32 && code <= NAME_MASK && !(code >= 0x7f && code <= 0x9f) && !(code >= 0xd800 && code <= 0xdfff)
}

/** The bits to add to this player's input on `tick`: the tick'th letter of the name, if any. */
export function nameBits(name: string, tick: number): Input {
  if (tick < 0 || tick >= NAME_LENGTH || tick >= name.length) return 0
  const code = name.charCodeAt(tick)
  return nameCodeOk(code) ? code * (1 << NAME_SHIFT) : 0
}

/**
 * The bits that carry this player's car model, on the tick after the name:
 * the model's index plus one, so no code means no choice.
 */
export function modelBits(model: number, tick: number): Input {
  return tick === NAME_LENGTH && model >= 0 ? (model + 1) * (1 << NAME_SHIFT) : 0
}

/**
 * And the tick after that, this player's paint job, the same way: its index
 * plus one (see PAINT_COUNT in cars.ts).
 */
export function paintBits(paint: number, tick: number): Input {
  return tick === NAME_LENGTH + 1 && paint >= 0 ? (paint + 1) * (1 << NAME_SHIFT) : 0
}

/** The letter an input carries, or 0 for none. */
export const nameCodeOf = (input: Input): number => Math.floor(input / (1 << NAME_SHIFT)) & NAME_MASK
