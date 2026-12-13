// Step 10 of GameBase's co-op procedure, and the only test that catches the
// failure that matters: two clients over a laggy link, compared tick by tick.
//
// @ccllc/coop-testkit runs both on a simulated clock, so a minute of play
// costs well under a second and the same seed gives the same link every run.

import test from 'node:test'
import assert from 'node:assert/strict'
import { createMatch, expectHealthy } from '@ccllc/coop-testkit'
import { buildMatch, drainEvents, fingerprint, normalizeSetup, pack, restore, snapshot, step } from '../dist/sim/index.js'

const setup = normalizeSetup({})

/** Hands that drive, turn, shoot and use specials, differently per seat. */
const inputFor = (seat, tick) => {
  const phase = Math.floor(tick / (30 + seat * 7)) % 5
  return pack({
    left: phase === 1,
    right: phase === 3,
    gas: phase !== 4,
    brake: phase === 4,
    fire: (tick + seat) % 4 < 2,
    special: tick % 37 === seat,
    handbrake: phase === 3 && seat === 1,
  })
}

function seatUnder(seat) {
  let sim = buildMatch(0, setup)
  const settled = new Map()
  return {
    settled,
    hooks: {
      localInput: (tick) => inputFor(seat, tick),
      start: (ctx) => {
        sim = buildMatch(ctx.seed, setup)
        settled.clear()
      },
      step: (inputs) => {
        step(sim, inputs)
        drainEvents(sim)
        settled.set(sim.tick - 1, fingerprint(sim))
      },
      isFinished: () => false,
      snapshot: () => snapshot(sim),
      restore: (snap) => restore(sim, snap),
      fingerprint: () => fingerprint(sim),
    },
  }
}

for (const [label, link] of [
  ['a desk', {}],
  ['80ms', { latencyMs: 80 }],
  ['150ms with jitter and loss', { latencyMs: 150, jitterMs: 40, loss: 0.02 }],
]) {
  test(`two clients agree over ${label}`, () => {
    const seats = [seatUnder(0), seatUnder(1)]
    const match = createMatch({ seed: 4242, link: { seed: 1, ...link }, hooks: (seat) => seats[seat].hooks })
    match.advance(20_000)
    // The drain: a rollback client's newest ticks are provisional by design.
    assert.ok(match.drain(), `${label}: the link never settled`)
    expectHealthy(match, { rollback: Object.keys(link).length > 0 })
    let compared = 0
    for (const [tick, print] of seats[0].settled) {
      if (!seats[1].settled.has(tick)) continue
      assert.equal(print, seats[1].settled.get(tick), `${label}: differ at tick ${tick}`)
      compared += 1
    }
    assert.ok(compared > 600, `${label}: too little shared history (${compared})`)
    match.dispose()
  })
}

test('a deliberately broken seat is caught', () => {
  // Seen to fail before it is trusted green.
  const seats = [seatUnder(0), seatUnder(1)]
  const match = createMatch({
    seed: 4242,
    link: { latencyMs: 80, seed: 2 },
    hooks: (seat) => (seat === 0 ? seats[0].hooks : {
      ...seats[1].hooks,
      step: (inputs) => seats[1].hooks.step([inputs[0] ^ 4, inputs[1] ?? 0]),
    }),
  })
  match.advance(10_000)
  match.drain()
  assert.ok(match.desyncs.length > 0, 'a divergence must be reported')
  match.dispose()
})

test('both names reach both machines, through rewinds', async () => {
  const { cleanName, nameBits } = await import('../dist/sim/index.js')
  const names = ['Ryan', 'Zoë the Quick Ö']
  const sims = []
  const seat = (s) => {
    let sim = buildMatch(0, setup)
    sims[s] = () => sim
    return {
      // Gas and steering held through the countdown too, so the letters ride on busy inputs.
      localInput: (tick) => inputFor(s, tick) + nameBits(cleanName(names[s]), tick),
      start: (ctx) => { sim = buildMatch(ctx.seed, setup) },
      step: (inputs) => { step(sim, inputs); drainEvents(sim) },
      isFinished: () => false,
      snapshot: () => snapshot(sim),
      restore: (snap) => restore(sim, snap),
      fingerprint: () => fingerprint(sim),
    }
  }
  const match = createMatch({ seed: 7, link: { seed: 3, latencyMs: 150, jitterMs: 40, loss: 0.02 }, hooks: seat })
  match.advance(6_000)
  assert.ok(match.drain())
  expectHealthy(match, { rollback: true })
  for (const s of [0, 1]) {
    assert.deepEqual(sims[s]().cars.map((car) => car.name), ['Ryan', 'Zoë the Quic'], `seat ${s}`)
  }
  match.dispose()
})
