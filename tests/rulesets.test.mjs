// Rulesets: rules saved under a name for the menu's picker, beside Default and
// Current. And the afterglow: a finished match copied and played on behind the
// results, which must never finish again or touch the match it came from.
import test from 'node:test'
import assert from 'node:assert/strict'
import { TPS, buildMatch, defaultRules, drainEvents, normalizeSetup, restore, snapshot, step } from '../dist/sim/index.js'
import { createBot } from '../dist/bot.js'
import { CURRENT_RULES, DEFAULT_RULES, cleanRulesetName, deleteRuleset, loadRulesets, reservedRulesetName, rulesFor, saveRules, saveRuleset, savedChoice } from '../dist/store.js'

test('a ruleset is saved under its name, found again, replaced and deleted', () => {
  for (const set of loadRulesets()) deleteRuleset(set.name)
  saveRules({ ...defaultRules(), killsToWin: 9 })
  assert.equal(rulesFor(CURRENT_RULES).killsToWin, 9)
  assert.equal(rulesFor(DEFAULT_RULES).killsToWin, defaultRules().killsToWin)

  assert.equal(saveRuleset('  Big   bombs ', { ...defaultRules(), bombDamage: 150 }), 'Big bombs')
  assert.equal(rulesFor(savedChoice('Big bombs')).bombDamage, 150)
  // Names are matched without regard to case, and saving again replaces.
  assert.equal(saveRuleset('big BOMBS', { ...defaultRules(), bombDamage: 100 }), 'big BOMBS')
  assert.equal(loadRulesets().length, 1)
  assert.equal(rulesFor(savedChoice('Big bombs')).bombDamage, 100)

  saveRuleset('Arcade', { ...defaultRules(), carSpeed: 2 })
  assert.deepEqual(loadRulesets().map((set) => set.name), ['Arcade', 'big BOMBS'])
  deleteRuleset('ARCADE')
  assert.deepEqual(loadRulesets().map((set) => set.name), ['big BOMBS'])
  // A ruleset that is gone reads as Current.
  assert.equal(rulesFor(savedChoice('Arcade')).killsToWin, 9)
  deleteRuleset('big bombs')
})

test('Default and Current are the picker’s own names, and a name is kept short', () => {
  assert.ok(reservedRulesetName('default'))
  assert.ok(reservedRulesetName('CURRENT'))
  assert.equal(saveRuleset('Default', defaultRules()), '')
  assert.equal(saveRuleset('   ', defaultRules()), '')
  assert.equal(cleanRulesetName('x'.repeat(80)).length, 30)
})

test('a saved ruleset is clamped like any rules', () => {
  saveRuleset('Silly', { ...defaultRules(), killsToWin: 9999, wrap: 7 })
  const rules = rulesFor(savedChoice('Silly'))
  assert.equal(rules.killsToWin, 30)
  assert.equal(rules.wrap, 3)
  deleteRuleset('Silly')
})

test('a finished match played on behind the results never finishes again, and leaves the match alone', () => {
  const setup = normalizeSetup({ mode: 'deathmatch', rules: { ...defaultRules(), killsToWin: 1, timeLimit: 1 } })
  const state = buildMatch(11, setup)
  const bots = [createBot(0), createBot(1)]
  for (let t = 0; t < 3 * 60 * TPS && !state.over; t += 1) {
    step(state, [bots[0].input(state), bots[1].input(state)])
    drainEvents(state)
  }
  assert.ok(state.over, 'the match finished')
  const before = JSON.stringify(snapshot(state))

  // As main.ts does it: a copy, its targets and clock taken away, every car the computer's.
  const glow = { ...state }
  restore(glow, snapshot(state))
  Object.assign(glow, { over: false, clock: -1, overtime: false })
  glow.rules = { ...state.rules, killsToWin: 1e9, collectToWin: 1e9, haulToWin: 1e9, flagsToWin: 1e9, baseScore: 1e9, trialLimit: 1e9 }
  const glowBots = glow.cars.map((car) => createBot(car.seat))
  let won = 0
  const startTick = glow.tick
  for (let t = 0; t < 40 * TPS; t += 1) {
    step(glow, glowBots.map((bot) => bot.input(glow)))
    for (const event of drainEvents(glow)) if (event.type === 'won') won += 1
  }
  assert.equal(won, 0)
  assert.equal(glow.over, false)
  assert.equal(glow.tick, startTick + 40 * TPS, 'it kept going')
  assert.equal(JSON.stringify(snapshot(state)), before, 'the finished match is as it was')
  assert.equal(state.rules.killsToWin, 1)
})
