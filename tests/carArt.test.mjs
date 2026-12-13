// The host's car art rides in the match payload, so it arrives from a
// stranger: checked as GameBase checks any shared sprite, and held to a size.

import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_CAR_ART, artReceived, artToSend } from '../dist/net/carArt.js'
import { normalizeSetup } from '../dist/sim/index.js'

const pixelCar = { id: 'c1', name: 'Red', kind: 'raster', width: 16, height: 8, pixels: Array.from({ length: 128 }, (_, i) => (i % 3 ? '#e0453a' : '')) }

test('pixel art goes out with the match and comes back the same', () => {
  const { art, tooBig } = artToSend(pixelCar)
  assert.equal(tooBig, false)
  const payload = JSON.parse(JSON.stringify({ ...normalizeSetup({}), art }))
  assert.deepEqual(artReceived(payload), pixelCar)
  // The simulation's setup takes no notice of it.
  assert.equal('art' in normalizeSetup(payload), false)
})

test('no art, or too much of it, is the buggy', () => {
  assert.deepEqual(artToSend(null), { art: null, tooBig: false })
  const huge = { id: 'big', name: 'Big', kind: 'image', width: 2048, height: 2048, data: 'data:image/png;base64,' + 'A'.repeat(MAX_CAR_ART + 4) }
  assert.deepEqual(artToSend(huge), { art: null, tooBig: true })
  assert.equal(artReceived({ art: huge }), null)
  assert.equal(artReceived({}), null)
  assert.equal(artReceived(null), null)
})

test('what a stranger sends is checked: no SVG, no junk', () => {
  const svg = { id: 's', name: 'S', kind: 'image', width: 10, height: 10, data: 'data:image/svg+xml;base64,PHN2Zz4=' }
  assert.equal(artReceived({ art: svg }), null)
  assert.equal(artReceived({ art: 'car' }), null)
  assert.equal(artReceived({ art: { kind: 'raster' } }), null)
  // Clamped, not refused: an oversized grid comes back at the largest size allowed.
  const wide = artReceived({ art: { ...pixelCar, width: 9999, height: 8 } })
  assert.equal(wide.width, 128)
})
