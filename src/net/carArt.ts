// The host's car art, sent with the match. The relay carries a match's
// payload once, at the start, and holds messages to a megabyte; the arena
// rides in the same payload, so car art gets a fifth of that. Anything
// bigger is left out and the other player sees the built-in buggy.
//
// Only the host's car travels: the payload is the host's, and a join carries
// nothing but the code. The joiner's car is drawn on the host's screen from
// the host's own workshop, as before.

import { normalizeAssets, type SpriteAsset } from '@ccllc/arcade/sprite'

/** The longest car art sent, as JSON text. */
export const MAX_CAR_ART = 200_000

/** The art to put in the payload: null for the buggy, or when it is too big to send. */
export function artToSend(sprite: SpriteAsset | null): { art: SpriteAsset | null; tooBig: boolean } {
  if (!sprite) return { art: null, tooBig: false }
  const tooBig = JSON.stringify(sprite).length > MAX_CAR_ART
  return { art: tooBig ? null : sprite, tooBig }
}

/**
 * The host's car art from a payload that came over the wire. It is checked
 * as GameBase checks any shared sprite (kinds, sizes, image types), and held
 * to the same size here; null, the buggy, for anything else.
 */
export function artReceived(payload: unknown): SpriteAsset | null {
  const raw = payload && typeof payload === 'object' ? (payload as { art?: unknown }).art : null
  if (!raw || typeof raw !== 'object') return null
  const [sprite] = normalizeAssets([raw])
  if (!sprite || JSON.stringify(sprite).length > MAX_CAR_ART) return null
  return sprite
}
