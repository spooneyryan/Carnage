// THE HANDS: keyboard and gamepad, read at the edge into one small integer.
//
// GameBase's `createInput` does the reading, one instance per driver, each
// with its own keys (from Settings, Controls) and its own pad: the first pad
// picked up drives car 1 and the next car 2 on a shared screen, and the first
// drives the only car anywhere else. Which pad is whose is `padSeats`
// (src/pads.ts): a seat keeps its pad across matches and through unplugging.
// Analogue sticks are snapped to on/off
// here, so the simulation only ever sees the bits a keyboard makes.

import { createInput, type Input as Device } from '@ccllc/arcade/platform'
import { ACTIONS, type Bindings, type KeySet } from './store.js'
import { pack, type Input } from './sim/index.js'
import { createPadSeats } from './pads.js'

/** One for the page, so a pad stays with its player from match to match. */
export const padSeats = createPadSeats(2)

/** Standard-mapping pad buttons for each action. */
const PAD: Record<(typeof ACTIONS)[number], { buttons?: number[]; axis?: { index: number; dir: 1 | -1 } }> = {
  gas: { buttons: [7, 0] },
  brake: { buttons: [6] },
  left: { axis: { index: 0, dir: -1 }, buttons: [14] },
  right: { axis: { index: 0, dir: 1 }, buttons: [15] },
  fire: { buttons: [2, 5] },
  special: { buttons: [3, 4] },
  handbrake: { buttons: [1] },
}

export interface Hands {
  read(): Input
  destroy(): void
}

export function createHands(set: KeySet, bindings: Bindings, seat: number): Hands {
  const actions: Record<string, { keys: string[]; pad: (typeof PAD)[keyof typeof PAD] }> = {}
  for (const action of ACTIONS) actions[action] = { keys: bindings[set][action], pad: PAD[action] }
  const device: Device = createInput({
    target: window,
    actions,
    getGamepads: padSeats.forSeat(seat),
  })
  return {
    read() {
      device.poll()
      return pack({
        left: device.isDown('left'),
        right: device.isDown('right'),
        gas: device.isDown('gas'),
        brake: device.isDown('brake'),
        fire: device.isDown('fire'),
        special: device.isDown('special'),
        handbrake: device.isDown('handbrake'),
      })
    },
    destroy: () => device.destroy(),
  }
}

/** A key's name for people: `KeyW` is W, `ArrowUp` is ↑. */
export function keyName(code: string): string {
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  const names: Record<string, string> = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: 'Space',
    ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl',
    AltLeft: 'Left Alt', AltRight: 'Right Alt', Slash: '/', Period: '.', Comma: ',', Semicolon: ';',
    Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Enter: 'Enter',
    Backspace: 'Backspace', Tab: 'Tab',
  }
  if (names[code]) return names[code]!
  if (code.startsWith('Numpad')) return `Num ${code.slice(6).replace('Decimal', '.')}`
  return code
}
