// THE SKIN: which look and sound the game wears.
//
// A skin is presentation and nothing else. The simulation never hears of it,
// so each player online picks their own, and changing it in the middle of a
// match changes only what is drawn and played. 'classic' is the dusty arena
// the game was made with; 'neon' is the same arena as a dark grid lit in
// neon: every kind of ground, car, pickup, effect and sound has its own
// counterpart there, class for class.
//
// This file holds only which skin is on. What each one looks like lives
// where the drawing is: terrain.ts and terrain-neon.ts, art.ts and
// art-neon.ts, effects.ts, sounds.ts, engine.ts and three/. Nothing here
// touches the page, so the tests can load it.

export type SkinId = 'classic' | 'neon'

export const SKINS: readonly { id: SkinId; name: string }[] = [
  { id: 'classic', name: 'Classic' },
  { id: 'neon', name: 'Neon grid' },
]

export const normalizeSkin = (value: unknown): SkinId => (value === 'neon' ? 'neon' : 'classic')

let current: SkinId = 'classic'
let version = 0
const listeners: Array<(skin: SkinId) => void> = []

/** The skin that is on. */
export const skinId = (): SkinId => current
export const neon = (): boolean => current === 'neon'
/** Goes up each time the skin changes: what was painted for another number is stale. */
export const skinVersion = (): number => version

/** Told of every change, at once and in the order they asked: for tables that follow the skin. */
export function onSkin(listener: (skin: SkinId) => void): void {
  listeners.push(listener)
}

/** Put a skin on. True if it was not on already. */
export function setSkin(skin: SkinId): boolean {
  if (skin === current) return false
  current = skin
  version += 1
  for (const listener of listeners) listener(skin)
  return true
}

/** The neon skin's own colours, the ones more than one file wants. */
export const NEON = {
  /** Behind everything. */
  night: '#05060c',
  /** A car's dark body, and other dark plates. */
  hull: '#0a0c16',
  glass: '#0f2233',
  cyan: '#22d3ee',
  magenta: '#ff3df0',
  violet: '#8b5cff',
  yellow: '#ffe93c',
  hot: '#ff2e5f',
  white: '#e8fbff',
} as const
