// The neon skin is a second look and sound for every class of thing in the
// game. These hold it to that: nothing in it is left out, nothing in it is
// silent, and putting it on and taking it off leaves the classic skin as it
// was. A skin is presentation, so nothing here runs the simulation.

import test from 'node:test'
import assert from 'node:assert/strict'
import { renderSfx, sfxDuration } from '@ccllc/arcade/sfx'
import { GROUND, CAR_MODELS, PICKUP_KINDS } from '../dist/sim/index.js'
import { NEON, SKINS, neon, normalizeSkin, setSkin, skinId, skinVersion } from '../dist/render/skin.js'
import { LIVERIES, LIVERY_DARK, PAINTS, coloursOf, drawBarrel, drawCar, drawCrate, drawFlag, drawMine, drawPickup, drawPickupIcon, drawRamp, drawZipper } from '../dist/render/art.js'
import { NEON_LIVERIES, NEON_PICKUP_GLOW, drawNeonBody, neonLines } from '../dist/render/art-neon.js'
import { NEON_LOOKS, createNeonPasses, neonTileColour } from '../dist/render/terrain-neon.js'
import { hash, tileColour } from '../dist/render/terrain.js'
import { NEON_SOUNDS, defaultSound, neonSound } from '../dist/render/sounds.js'
import { defaultBurst } from '../dist/render/effects.js'
import { BURST_SLOTS, SOUND_SLOTS } from '../dist/store.js'

/** Runs `body` in the neon skin and puts the classic one back, whatever happens. */
function inNeon(body) {
  setSkin('neon')
  try {
    return body()
  } finally {
    setSkin('classic')
  }
}

/** A canvas context that takes every call and counts them: enough to run a drawing from end to end. */
function fakeContext() {
  const calls = { count: 0 }
  const gradient = { addColorStop() {} }
  const state = { globalAlpha: 1, lineWidth: 1, calls }
  return new Proxy(state, {
    get(target, name) {
      if (name in target) return target[name]
      return () => {
        calls.count += 1
        return gradient
      }
    },
    set(target, name, value) {
      target[name] = value
      return true
    },
  })
}

/** How bright a '#rrggbb' is, 0 to 1. */
function lum(hex) {
  const n = Number.parseInt(hex.slice(1), 16)
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}

test('there are two skins, and anything else is read as the classic one', () => {
  assert.deepEqual(SKINS.map((s) => s.id), ['classic', 'neon'])
  assert.equal(normalizeSkin('neon'), 'neon')
  for (const odd of ['classic', '', 'NEON', undefined, null, 7]) assert.equal(normalizeSkin(odd), 'classic')
})

test('putting a skin on says so once, and counts the change', () => {
  assert.equal(skinId(), 'classic')
  const before = skinVersion()
  assert.equal(setSkin('classic'), false)
  assert.equal(skinVersion(), before)
  assert.equal(setSkin('neon'), true)
  assert.equal(neon(), true)
  assert.equal(skinVersion(), before + 1)
  assert.equal(setSkin('classic'), true)
  assert.equal(skinVersion(), before + 2)
})

test('the side colours follow the skin, in the same arrays, and come back', () => {
  const classic = [...LIVERIES]
  const classicDark = [...LIVERY_DARK]
  const held = LIVERIES
  inNeon(() => {
    assert.deepEqual([...LIVERIES], [...NEON_LIVERIES])
    assert.equal(LIVERIES.length, classic.length)
    assert.equal(LIVERY_DARK.length, classicDark.length)
    assert.equal(coloursOf(0).livery, NEON_LIVERIES[0])
    // A paint job is the player's own choice, and is the same in either skin.
    assert.deepEqual(coloursOf(0, 1), PAINTS[1].colours)
  })
  assert.equal(LIVERIES, held)
  assert.deepEqual([...LIVERIES], classic)
  assert.deepEqual([...LIVERY_DARK], classicDark)
})

test('every kind of ground has a neon look of its own, dark with a bright line', () => {
  const seen = new Set()
  GROUND.forEach((kind, code) => {
    const look = NEON_LOOKS[kind.char]
    assert.ok(look, `no neon look for ${kind.char}`)
    assert.ok(lum(look.base) < 0.2, `${kind.char} is not dark`)
    if (kind.char !== 'p') assert.ok(lum(look.line) > 0.3, `${kind.char} has no bright line`)
    assert.equal(neonTileColour(code), look.map)
    seen.add(look.line)
    assert.equal(tileColour(code) === look.map, false, 'the classic minimap is showing neon')
    inNeon(() => assert.equal(tileColour(code), look.map))
  })
  // Told apart by their light: no two kinds of ground a car drives on share a line colour, save the two that are both cyan by design.
  assert.ok(seen.size >= GROUND.length - 1)
})

test('the neon ground paints every kind of tile, next to every other', () => {
  const cols = GROUND.length + 2
  const codeAt = (col, row) => ((((col + row * 3) % GROUND.length) + GROUND.length) % GROUND.length)
  const passes = createNeonPasses(codeAt, hash)
  assert.equal(passes.length, 4)
  const ctx = fakeContext()
  for (const pass of passes) for (let row = -1; row < 6; row += 1) for (let col = -1; col < cols; col += 1) pass(ctx, col, row, col * 40, row * 40)
  assert.ok(ctx.calls.count > 500)
})

test('every car, in every paint, has a neon body drawn in a light bright enough to see', () => {
  inNeon(() => {
    for (const model of CAR_MODELS) {
      const ctx = fakeContext()
      drawNeonBody(ctx, model.id, coloursOf(0), 0.2, true)
      assert.ok(ctx.calls.count > 30, `${model.id} draws almost nothing`)
    }
    for (let paint = 0; paint < PAINTS.length; paint += 1) {
      for (const seat of [0, 1]) {
        const { main, second } = neonLines(coloursOf(seat, paint))
        assert.ok(main && second && main !== second, `paint ${paint} has one light`)
        if (main.startsWith('#')) assert.ok(lum(main) >= 0.32, `paint ${paint} is lit in ${main}`)
      }
    }
    // The whole car: with nitro, a shield, each gun and each mod.
    CAR_MODELS.forEach((_, model) => {
      for (const mod of ['', 'spread', 'reverse']) {
        const ctx = fakeContext()
        drawCar(ctx, { seat: 1, x: 0, y: 0, heading: 1, steer: 0, brake: false, nitro: true, shield: true, mod, model, paint: 0, time: 1.5 })
        assert.ok(ctx.calls.count > 60)
      }
    })
  })
})

test('every pickup and everything else on the ground has a neon drawing', () => {
  inNeon(() => {
    for (const kind of PICKUP_KINDS) {
      assert.ok(NEON_PICKUP_GLOW[kind], `no neon colour for ${kind}`)
      const icon = fakeContext()
      drawPickupIcon(icon, kind)
      assert.ok(icon.calls.count > 5, `${kind} has no neon icon`)
      const whole = fakeContext()
      drawPickup(whole, kind, 0.4, kind === 'token')
      assert.ok(whole.calls.count > icon.calls.count)
    }
    const things = [
      (ctx) => drawMine(ctx, true, 0, 1),
      (ctx) => drawMine(ctx, false, 0, -1),
      (ctx) => drawBarrel(ctx, 0.6, true, 0.1),
      (ctx) => drawCrate(ctx, 0),
      (ctx) => drawCrate(ctx, -1),
      (ctx) => drawFlag(ctx, 1, 0.3, 1),
      (ctx) => drawZipper(ctx, 0.3),
      (ctx) => drawRamp(ctx, 120, 90),
    ]
    for (const draw of things) {
      const ctx = fakeContext()
      draw(ctx)
      assert.ok(ctx.calls.count > 8)
    }
  })
})

test('every sound has a neon one, which is heard, and is not the classic one', () => {
  for (const slot of SOUND_SLOTS) {
    assert.ok(NEON_SOUNDS[slot], `no neon sound for ${slot}`)
    const sound = neonSound(slot)
    const samples = renderSfx(sound, { sampleRate: 22050 })
    let peak = 0
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
    assert.ok(peak > 0.02, `${slot} is silent (${peak})`)
    assert.ok(Number.isFinite(peak) && peak <= 1.5, `${slot} is broken (${peak})`)
    const long = sfxDuration(sound)
    assert.ok(long > 0.03 && long < 2.5, `${slot} lasts ${long}s`)
    const classic = defaultSound(slot)
    assert.notDeepEqual({ ...sound, name: '' }, { ...classic, name: '' })
    inNeon(() => assert.deepEqual(defaultSound(slot), sound))
  }
  assert.deepEqual(Object.keys(NEON_SOUNDS).sort(), [...SOUND_SLOTS].sort())
})

test('every burst has a neon one: the same motion, in other colours', () => {
  for (const slot of BURST_SLOTS) {
    const classic = defaultBurst(slot)
    const lit = inNeon(() => defaultBurst(slot))
    assert.equal(lit.layers.length, classic.layers.length)
    lit.layers.forEach((layer, index) => {
      assert.equal(layer.kind, classic.layers[index].kind)
      assert.match(layer.colorFrom, /^#[0-9a-f]{6}$/i)
      assert.match(layer.colorTo, /^#[0-9a-f]{6}$/i)
    })
    assert.notDeepEqual(lit.layers.map((l) => [l.colorFrom, l.colorTo]), classic.layers.map((l) => [l.colorFrom, l.colorTo]))
  }
})

test('the neon palette is what its name says', () => {
  assert.ok(lum(NEON.night) < 0.05)
  for (const name of ['cyan', 'magenta', 'yellow', 'hot', 'white']) assert.ok(lum(NEON[name]) > 0.3, name)
})
