// THE PAGE: menus, the match loop, and the wiring between them.
//
// Four ways a match runs, one simulation under all of them:
//
//   attract  two computer drivers behind the menu, so the arena is alive
//   local    two players, one keyboard, the screen split down the middle
//   cpu      one player against the computer driver (src/bot.ts)
//   online   GameBase's co-op session (src/net/session.ts): the session
//            owns the clock and steps the simulation itself
//
// The first three step the simulation from GameBase's fixed-step loop. All
// four draw from its render pass.

import { createLoop } from '@ccllc/arcade/core'
import { createDisplay, createFrameCap, createPadNav, createPresentation } from '@ccllc/arcade/platform'
import type { CoopLobby } from '@ccllc/coop'
import { createBot, type Bot } from './bot.js'
import { buildGarage, chosenModel, chosenPaint, matchModels } from './garage.js'
import { createHands, keyName, padSeats, type Hands } from './controls.js'
import { createViewHud, type ViewHud } from './hud.js'
import { LIVERY_NAMES, PICKUP_LABELS, drawPickupIcon } from './render/art.js'
import { VIEW_MODES, VIEW_NAMES, createRenderer, normalizeView, type View, type ViewMode } from './render/renderer.js'
import type { Scene3d } from './render/three/scene.js'
import { NEON, neon, normalizeSkin, setSkin, skinId } from './render/skin.js'
import { cameraOf, cameraRules, clampCamera, describeCamera, dragCamera, flyCamera, type FixedCamera } from './render/camera.js'
import { createSession, type OnlineSession } from './net/session.js'
import {
  GAME_MODES,
  MAX_CARS,
  MIN_CARS,
  PICKUP_KINDS,
  TPS,
  GENERATED_LAYOUTS,
  generatedName,
  modeInfo,
  normalizeMode,
  scoreOf,
  sideCount,
  sideScore,
  teamOf,
  teamPlay,
  trialClock,
  trialNeeds,
  trialTicks,
  buildMatch,
  cleanName,
  defaultRules,
  drainEvents,
  normalizeSetup,
  restore,
  snapshot,
  step,
  type Input,
  type MatchSetup,
  type Rules,
  type State,
} from './sim/index.js'
import { ACTIONS, ACTION_LABELS, CURRENT_RULES, DEFAULT_RULES, GENERATED_ARENAS, arenaChoices, chosenLayout, isGenerated, loadBindings, loadRules, loadRulesets, loadWorkshop, preferences, readTestArena, rulesFor, saveRules, saveTrialBest, savedChoice, trialBest, trialKey, type KeySet, type Workshop } from './store.js'
import { buildControlsTab, buildDisplayTab } from './ui/settings.js'
import { buildRulesWindow } from './ui/rules.js'
import { celebrate } from './ui/celebrate.js'

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const found = document.getElementById(id)
  if (!found) throw new Error(`Carnage: the page has no #${id}`)
  return found as T
}

const canvas = $<HTMLCanvasElement>('game')
const display = createDisplay(canvas, { mode: 'native', dprCap: 2 })
const ctx = display.context
const renderer = createRenderer()
const presentation = createPresentation()
presentation.bindButton($('fullscreen'))

// -- the 3D views ---------------------------------------------------------------------
//
// The match can be seen from above, from behind the car or from its driver's
// seat: V in a match, the button on the pause screen, or Settings, Display.
// The 3D scene is three.js, a big library, so it is fetched the first time a
// 3D view is asked for and not before; until it arrives the match carries on
// from above.

const canvas3d = $<HTMLCanvasElement>('game3d')
let scene3d: Scene3d | null = null
let loading3d = false

function sizeScene(): void {
  const v = display.viewport
  scene3d?.resize(v.width, v.height, v.dpr)
}

function load3d(): void {
  if (scene3d || loading3d) return
  loading3d = true
  import('./render/three/scene.js')
    .then(({ createScene3d }) => {
      scene3d = createScene3d(canvas3d)
      sizeScene()
      renderer.use3d(scene3d)
    })
    .catch((error) => {
      console.error(error)
      preferences.set('view', 'top')
      toast('This browser could not start the 3D view: staying with the view from above.', 5000)
    })
    .finally(() => {
      loading3d = false
    })
}

const chosenView = (): ViewMode => normalizeView(preferences.get('view'))

function showView(): void {
  const view = chosenView()
  $('view-cycle').textContent = `View: ${VIEW_NAMES[view]}`
  if (view !== 'top') load3d()
}

function cycleView(): void {
  const next = VIEW_MODES[(VIEW_MODES.indexOf(chosenView()) + 1) % VIEW_MODES.length]!
  preferences.set('view', next)
  showView()
  toast(`View: ${VIEW_NAMES[next]}${next !== 'top' && !scene3d ? ' (loading…)' : ''}`, 1400)
}
$('view-cycle').addEventListener('click', cycleView)

/** Once a visit, a match that starts from above says there are other ways to see it. */
let viewHinted = false
function hintView(): void {
  if (viewHinted || chosenView() !== 'top') return
  viewHinted = true
  toast('V changes the view: top-down, chase camera, cockpit, fixed camera', 3600)
}

type Mode = 'attract' | 'local' | 'cpu' | 'online'
let mode: Mode = 'attract'
let state: State | null = null
let hands: Hands[] = []
let bots: Bot[] = []
let huds: ViewHud[] = []
let views: View[] = []
let paused = false
let muted = false
let overAt = -1
/**
 * The end of a match is not a freeze: the match plays on behind the
 * results, a copy of it with every car in the computer's hands and nothing
 * left to win (`afterglow`), first in slow motion. `ended` is the match as it
 * finished, which the results and the HUDs read.
 */
let afterglow: State | null = null
let ended: State | null = null
let glowBots: Bot[] = []
/** Updates since the afterglow began, and how far it is through its next tick. */
let glowAge = 0
let glowPart = 0
let stopConfetti: () => void = () => {}
let session: OnlineSession | null = null
/** The workshop as saved: the host sends its car 1 with an online match. */
let workshop: Workshop | null = null
let lastSetup: MatchSetup | null = null
/** An arena sent from the editor to try out (`?test`), or null for a normal visit. */
const testArena = new URLSearchParams(location.search).has('test') ? readTestArena() : null

// -- screens ----------------------------------------------------------------------

const screens = ['title', 'menu', 'lobby', 'garage', 'rules', 'settings', 'help', 'pause', 'results'] as const
type Screen = (typeof screens)[number]

function show(screen: Screen | null): void {
  for (const id of screens) $(id).hidden = id !== screen
  // The title and the menu are paper cards on a backdrop (menu.css keys off this).
  document.body.dataset.screen = screen ?? 'play'
  if (screen === 'title') {
    $('title').classList.remove('leaving')
    $('title-card').focus({ preventScroll: true })
  } else if (screen === 'menu') {
    focusChoice(activeChoice)
  }
  // The corner button would sit on the kill count; F11 still works in play.
  $('fullscreen').hidden = screen === null
  if (screen === null) canvas.focus({ preventScroll: true })
}

let toastTimer = 0
function toast(text: string, ms = 2600): void {
  const box = $('toast')
  box.textContent = text
  box.hidden = false
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (box.hidden = true), ms)
}

// -- the arena list ----------------------------------------------------------------

const arenaSelect = $<HTMLSelectElement>('arena-select')
/** A time trial keeps its own choice of course, apart from the arena the other modes are played on. */
const onTrial = (): boolean => $<HTMLSelectElement>('mode-select').value === 'trial'
const arenaPreference = (): 'arena' | 'course' => (onTrial() ? 'course' : 'arena')
function fillArenas(): void {
  arenaSelect.replaceChildren()
  const choices = arenaChoices($<HTMLSelectElement>('mode-select').value)
  for (const choice of choices) {
    const option = document.createElement('option')
    option.value = choice.key
    option.textContent = choice.key.startsWith('saved:') ? `${choice.name} (yours)` : choice.name
    arenaSelect.append(option)
  }
  const wanted = preferences.get(arenaPreference())
  arenaSelect.value = choices.some((c) => c.key === wanted) ? wanted : choices[0]!.key
  relabel(arenaSelect, false)
  showLayoutPicker()
}
arenaSelect.addEventListener('change', () => {
  preferences.set(arenaPreference(), arenaSelect.value)
  relabel(arenaSelect, true)
  showLayoutPicker()
  wipeArena()
  showModeSummary()
  startAttract()
})

// -- which generated arena ----------------------------------------------------------
//
// A generated arena is one of a thousand layouts, by number: the picker
// under the arena's steps through them, and is there only while a generated
// arena is the one chosen. The number is kept, so a layout worth playing
// again is still there next time, and can be read out to somebody else.

const layoutSelect = $<HTMLSelectElement>('layout-select')
for (let n = 1; n <= GENERATED_LAYOUTS; n += 1) {
  const option = document.createElement('option')
  option.value = String(n)
  option.textContent = `${n} · ${generatedName(n)}`
  layoutSelect.append(option)
}
layoutSelect.value = String(chosenLayout())
function showLayoutPicker(): void {
  $('layout-picker').hidden = !isGenerated(arenaSelect.value)
  relabel(layoutSelect, false)
}
layoutSelect.addEventListener('change', () => {
  preferences.set('layout', Number(layoutSelect.value) || 1)
  relabel(layoutSelect, true)
  wipeArena()
  showModeSummary()
  startAttract()
})

// -- the ruleset ------------------------------------------------------------------
//
// Which rules a match here is played by: Current (what the rules window
// holds), Default (the game's own) or one saved under a name.

const rulesetSelect = $<HTMLSelectElement>('ruleset-select')
function fillRulesets(): void {
  const keep = preferences.get('ruleset')
  rulesetSelect.replaceChildren()
  const add = (value: string, text: string) => {
    const option = document.createElement('option')
    option.value = value
    option.textContent = text
    rulesetSelect.append(option)
  }
  add(CURRENT_RULES, 'Rules: Current')
  add(DEFAULT_RULES, 'Rules: Default')
  for (const set of loadRulesets()) add(savedChoice(set.name), `Rules: ${set.name}`)
  // A saved ruleset since deleted falls back to Current.
  const found = [...rulesetSelect.options].find((option) => option.value.toLowerCase() === keep.toLowerCase())
  rulesetSelect.value = found ? found.value : CURRENT_RULES
  if (rulesetSelect.value !== keep) preferences.set('ruleset', rulesetSelect.value)
  relabel(rulesetSelect, false)
}
/** The rules the next match here is played by. */
const matchRules = (): Rules => rulesFor(rulesetSelect.value || CURRENT_RULES)
/** Put the picker on `value`, sliding the label if it moved. */
function chooseRuleset(value: string): void {
  if (rulesetSelect.value === value) return
  rulesetSelect.value = value
  preferences.set('ruleset', value)
  relabel(rulesetSelect, true)
}
fillRulesets()
rulesetSelect.addEventListener('change', () => {
  preferences.set('ruleset', rulesetSelect.value)
  relabel(rulesetSelect, true)
  showWrap()
  showModeSummary()
  startAttract()
})
/** The rules window changed something since it was opened: the match behind the menu starts again on the way back. */
let rulesTouched = false

// -- the mode ---------------------------------------------------------------------

const modeSelect = $<HTMLSelectElement>('mode-select')
for (const info of GAME_MODES) {
  const option = document.createElement('option')
  option.value = info.id
  option.textContent = info.name
  modeSelect.append(option)
}
modeSelect.value = normalizeMode(preferences.get('mode'))
const showModeSummary = () => {
  const chosen = normalizeMode(modeSelect.value)
  // Read off the page: the car picker is filled in below this, and this runs first.
  const n = Number($<HTMLSelectElement>('cars-select').value) || MIN_CARS
  // Alone against the computer is a run on your own.
  const solo = chosen === 'trial' && n === 1
  const cpu = document.querySelector('[data-go="cpu"] .choice-text')
  if (cpu) cpu.textContent = solo ? 'Solo run' : 'VS computer'
  if (chosen === 'trial') {
    // The best there has been on this course, by these rules.
    const choice = arenaChoices('trial').find((c) => c.key === arenaSelect.value)
    const best = choice ? trialBest(trialKey(choice.load(), matchRules())) : -1
    const who = solo ? ' Just you and the clock.' : n > 2 ? ` ${n} cars, each with the course to itself.` : ''
    $('mode-summary').textContent = `${modeInfo(chosen).summary}${who}${best >= 0 ? ` Your best here: ${trialClock(best)}.` : ''}`
    return
  }
  // A generated arena says which kind it is: the mirrored one is the point of it.
  const made = GENERATED_ARENAS.find((entry) => entry.key === arenaSelect.value)
  // With more than two cars, say who is with whom.
  const sides = n <= 2 ? '' : teamPlay(chosen) ? ` ${n} cars in two teams: ${Math.ceil(n / 2)} red, ${Math.floor(n / 2)} blue.` : ` ${n} cars, every one for itself.`
  $('mode-summary').textContent = modeInfo(chosen).summary + sides + (made ? ` ${made.summary}.` : '') + wrapSummary(matchRules().wrap)
}

// -- wraparound -----------------------------------------------------------------------

function wrapSummary(value: number): string {
  if (value === 1) return ' Wraparound: off one edge is on at the opposite one.'
  if (value === 2) return ' Wraparound: off the left edge is on at the right, and the other way.'
  if (value === 3) return ' Wraparound: off the top edge is on at the bottom, and the other way.'
  return ''
}
//
// One of the rules (the Rules window), with a switch of its own in the corner
// of the arena's picture, since it changes the arena more than any number.
// The switch shows the chosen ruleset's; a click changes Current, starting
// from the chosen ruleset, and puts the ruleset picker on Current.

// Each click is the next of its four values: off, both ways, side to side, top to bottom.

const WRAP_CHIP = ['Wraparound: off', 'Wraparound: both ways', 'Wraparound: side to side', 'Wraparound: top to bottom']
const wrapToggle = $<HTMLButtonElement>('wrap-toggle')
function showWrap(): void {
  const value = matchRules().wrap
  wrapToggle.textContent = WRAP_CHIP[value] ?? WRAP_CHIP[0]!
  wrapToggle.setAttribute('aria-pressed', String(value > 0))
}
showWrap()
wrapToggle.addEventListener('click', () => {
  const rules = matchRules()
  saveRules({ ...rules, wrap: (rules.wrap + 1) % WRAP_CHIP.length })
  chooseRuleset(CURRENT_RULES)
  showWrap()
  wipeArena()
  showModeSummary()
  startAttract()
})
showModeSummary()
modeSelect.addEventListener('change', () => {
  preferences.set('mode', modeSelect.value)
  relabel(modeSelect, true)
  // A time trial has its own courses, and can be run by one car.
  fillArenas()
  fillCars()
  showModeSummary()
  startAttract()
})

// -- how many cars ------------------------------------------------------------------
//
// Every car past the players is a computer driver: against the computer it
// is you and the rest, two players share theirs, and the arena box behind
// the menu shows that many computer cars at it.

const carsSelect = $<HTMLSelectElement>('cars-select')
/** Two cars at least, but for a time trial, which one car can run alone. */
function fillCars(): void {
  const least = onTrial() ? 1 : MIN_CARS
  carsSelect.replaceChildren()
  for (let n = least; n <= MAX_CARS; n += 1) {
    const option = document.createElement('option')
    option.value = String(n)
    option.textContent = n === 1 ? 'Just you' : `${n} cars`
    carsSelect.append(option)
  }
  carsSelect.value = String(Math.min(MAX_CARS, Math.max(least, Math.round(preferences.get('cars')))))
  relabel(carsSelect, false)
}
fillCars()
const chosenCars = (): number => Number(carsSelect.value) || MIN_CARS
showModeSummary()
carsSelect.addEventListener('change', () => {
  preferences.set('cars', chosenCars())
  relabel(carsSelect, true)
  showModeSummary()
  startAttract()
})

// -- the pickers ------------------------------------------------------------------
//
// The menu's ◀ label ▶ bars stand in for the two selects, which stay in the
// page (hidden) and keep doing the work: an arrow steps a select and fires
// its change event.

let pickerStep = 1

function relabel(select: HTMLSelectElement, slide: boolean): void {
  const label = $(select.id.replace('-select', '-label'))
  label.textContent = select.selectedOptions[0]?.textContent ?? ''
  if (!slide) return
  label.classList.remove('slide-next', 'slide-prev')
  void label.offsetWidth
  label.classList.add(pickerStep < 0 ? 'slide-prev' : 'slide-next')
}

/** Paper wipes across the arena box while the new arena loads behind it. */
function wipeArena(): void {
  const box = $('arena-window')
  box.dataset.dir = pickerStep < 0 ? 'prev' : 'next'
  box.classList.remove('swap')
  void box.offsetWidth
  box.classList.add('swap')
}

function stepPicker(select: HTMLSelectElement, step: number): void {
  const count = select.options.length
  if (count < 2) return
  pickerStep = step
  select.selectedIndex = (select.selectedIndex + step + count) % count
  select.dispatchEvent(new Event('change'))
}

for (const picker of document.querySelectorAll<HTMLElement>('.picker')) {
  const select = $<HTMLSelectElement>(picker.dataset.for!)
  for (const arrow of picker.querySelectorAll<HTMLButtonElement>('[data-step]')) {
    arrow.addEventListener('click', () => stepPicker(select, Number(arrow.dataset.step)))
  }
  picker.addEventListener('keydown', (event) => {
    if (event.code !== 'ArrowLeft' && event.code !== 'ArrowRight') return
    event.preventDefault()
    stepPicker(select, event.code === 'ArrowLeft' ? -1 : 1)
  })
}

// -- the four ways to play ----------------------------------------------------------
//
// One of them is always lit, as in an arcade menu: the pointer and the
// keyboard move the same light, and Enter takes the lit one.

const choices = [...document.querySelectorAll<HTMLButtonElement>('.choice')]
let activeChoice = 0

function lightChoice(index: number): void {
  activeChoice = (index + choices.length) % choices.length
  choices.forEach((choice, i) => choice.classList.toggle('is-active', i === activeChoice))
}

function focusChoice(index: number): void {
  lightChoice(index)
  choices[activeChoice]!.focus({ preventScroll: true })
}

choices.forEach((choice, i) => {
  choice.addEventListener('pointerenter', () => focusChoice(i))
  choice.addEventListener('focus', () => lightChoice(i))
})
lightChoice(0)

// -- the title -------------------------------------------------------------------------

const TITLE_SEEN = 'carnage.title-seen'
const calm = window.matchMedia('(prefers-reduced-motion: reduce)')

/** Once a visit: the title comes back with Esc from the menu, not on every return. */
function titleSeen(): boolean {
  try {
    return sessionStorage.getItem(TITLE_SEEN) === '1'
  } catch {
    return false
  }
}

let leavingTitle = false
function leaveTitle(): void {
  if (leavingTitle || $('title').hidden) return
  leavingTitle = true
  try {
    sessionStorage.setItem(TITLE_SEEN, '1')
  } catch {
    // Private windows may refuse; the title just shows again next time.
  }
  // The first key press is what lets a browser make sound at all.
  void renderer.sounds.resume().then(() => {
    if (muted) return
    renderer.sounds.setVolume(preferences.get('volume'))
    renderer.sounds.play('crash', 0.9)
  })
  $('title').classList.add('leaving')
  window.setTimeout(() => {
    leavingTitle = false
    show('menu')
  }, calm.matches ? 120 : 430)
}
$('title-card').addEventListener('click', leaveTitle)

/** Sparks off the bumpers where the two cars meet: presentation only, so Math.random is fine. */
for (let i = 0; i < 16; i += 1) {
  const spark = document.createElement('span')
  spark.className = 'spark'
  const up = Math.random() < 0.8
  const angle = up ? -175 + Math.random() * 170 : -10 + Math.random() * 30
  spark.style.setProperty('--angle', `${angle.toFixed(0)}deg`)
  spark.style.setProperty('--len', (8 + Math.random() * 16).toFixed(1))
  spark.style.setProperty('--reach', (30 + Math.random() * 90).toFixed(0))
  spark.style.setProperty('--dur', `${(500 + Math.random() * 700).toFixed(0)}ms`)
  spark.style.setProperty('--delay', `${(600 + Math.random() * 1400).toFixed(0)}ms`)
  $('impact').append(spark)
}

// -- the arena box -----------------------------------------------------------------------
//
// While the menu is up the computer cars race in the box on the menu card,
// the whole arena in view, instead of across the screen behind it.

const previewCanvas = $<HTMLCanvasElement>('arena-preview')
const previewCtx = previewCanvas.getContext('2d')!
const previewSize = { w: 0, h: 0, dpr: 1 }
new ResizeObserver((entries) => {
  const box = entries[0]!.contentRect
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  previewSize.w = box.width
  previewSize.h = box.height
  previewSize.dpr = dpr
  previewCanvas.width = Math.max(1, Math.round(box.width * dpr))
  previewCanvas.height = Math.max(1, Math.round(box.height * dpr))
}).observe(previewCanvas)

function drawPreview(current: State, alpha: number, dt: number): void {
  const { w, h, dpr } = previewSize
  if (w < 2 || h < 2) return
  previewCtx.setTransform(dpr, 0, 0, dpr, 0, 0)
  renderer.draw(previewCtx, current, alpha, [{ seat: 0, x: 0, y: 0, w, h }], dt, {
    // A zoom this big always loses to the overview's fit: the whole arena.
    zoom: 50,
    shake: false,
    minimap: false,
    // The attract match makes no sound; this only keeps the master volume where it was.
    volume: muted ? 0 : preferences.get('volume'),
    overview: true,
    engine: 0,
  })
}

function chosenSetup(least = 1): MatchSetup {
  const all = arenaChoices(modeSelect.value)
  const choice = all.find((c) => c.key === arenaSelect.value) ?? all[0]!
  // Two players on one screen are two cars, whatever the picker says.
  const cars = Math.max(least, chosenCars())
  // Every car at random here; beginLocal puts the players in the cars they picked.
  return normalizeSetup({ arena: choice.load(), mode: modeSelect.value, rules: matchRules(), cars, models: matchModels(0, cars) })
}

// -- views and HUDs --------------------------------------------------------------------

const divider = $('divider')

function layoutViews(): void {
  const w = display.viewport.width
  const h = display.viewport.height
  if (mode === 'local') {
    const half = Math.floor((w - 4) / 2)
    views = [
      { seat: 0, x: 0, y: 0, w: half, h },
      { seat: 1, x: w - half, y: 0, w: half, h },
    ]
    divider.hidden = false
    divider.style.left = `${half}px`
  } else {
    const seat = mode === 'online' && session ? session.seat : 0
    views = [{ seat, x: 0, y: 0, w, h }]
    $('divider').hidden = true
  }
  for (let i = 0; i < huds.length; i += 1) {
    const view = views[i]
    if (view) huds[i]!.place(view.x, view.y, view.w, view.h)
  }
}
display.subscribe(() => {
  layoutViews()
  sizeScene()
})

/**
 * The skin the page wears (render/skin.ts): the preference, taken up here
 * at the start and looked at every frame, so Settings has only to set it.
 * The art, the ground, the sounds and the 3D scene each see the change for
 * themselves; what is done here is the page's own colours and the HUDs.
 */
function syncSkin(): void {
  const wanted = normalizeSkin(preferences.get('skin'))
  if (skinId() === wanted && document.body.dataset.skin === wanted) return
  setSkin(wanted)
  document.body.dataset.skin = wanted
  if (huds.length > 0) mountHuds(huds.length)
}

function mountHuds(count: number): void {
  for (const hud of huds) hud.destroy()
  huds = []
  for (let i = 0; i < count; i += 1) huds.push(createViewHud($('huds'), i))
  layoutViews()
}

// -- starting and stopping matches --------------------------------------------------------

function dropHands(): void {
  for (const h of hands) h.destroy()
  hands = []
  bots = []
}

function beginLocal(next: Mode, setup: MatchSetup, keepHands = false): void {
  leaveOnline()
  // Starting the same match again keeps the hands on the keys: a held accelerator is still held.
  const kept = keepHands && next === mode && hands.length > 0
  if (kept) bots = []
  else dropHands()
  mode = next
  // The players drive what they picked in the garage; the computer keeps its draw, rematches too.
  const players = next === 'local' ? 2 : next === 'cpu' ? 1 : 0
  setup = {
    ...setup,
    models: matchModels(0, setup.cars).map((random, seat) => (seat < players ? chosenModel(seat) : (setup.models[seat] ?? random))),
    // Players wear the paint they picked; computer cars their side's colour.
    paints: Array.from({ length: setup.cars }, (_, seat) => (seat < players ? chosenPaint(seat) : 0)),
  }
  lastSetup = setup
  state = buildMatch((Math.random() * 2 ** 31) | 0, setup)
  renderer.reset(state)
  const bindings = loadBindings()
  if (kept) void 0
  else if (next === 'local') hands = [createHands('left', bindings, 0), createHands('right', bindings, 1)]
  else if (next === 'cpu') hands = [createHands('solo', bindings, 0)]
  // The players take the first seats; the computer drives every one after.
  for (let seat = hands.length; seat < state.cars.length; seat += 1) bots.push(createBot(seat))
  paused = false
  clearEnd()
  timed.clear()
  mountHuds(next === 'attract' ? 0 : next === 'local' ? 2 : 1)
  // The opening count, heard when there is someone to hear it.
  const opening = drainEvents(state)
  if (next !== 'attract') renderer.handleEvents(opening, state, views)
}

function startAttract(): void {
  beginLocal('attract', chosenSetup())
}

function startMatch(kind: 'local' | 'cpu'): void {
  void renderer.sounds.resume()
  beginLocal(kind, chosenSetup(kind === 'local' ? 2 : 1))
  show(null)
  showView()
  if (state?.mode === 'trial' && !boundToDriving('KeyR')) toast('R starts the run again', 3000)
  else hintView()
}

/** The same match again, from the top: Again on the results, and R in a time trial. */
function restart(): void {
  if (!lastSetup || (mode !== 'local' && mode !== 'cpu')) return
  beginLocal(mode, normalizeSetup({ arena: lastSetup.arena, mode: lastSetup.mode, rules: lastSetup.rules, cars: lastSetup.cars }), true)
  show(null)
}

// -- a time trial's times ------------------------------------------------------------------
//
// Every car a person here drives has its finishing time filed against the
// course and the rules, and is told how it did. `timed` is who has been told.

const timed = new Set<number>()
let newBest = false

function mySeats(): number[] {
  if (mode === 'online') return session ? [session.seat] : []
  return mode === 'attract' ? [] : hands.map((_, seat) => seat)
}

function noteTimes(current: State): void {
  if (current.mode !== 'trial') return
  for (const seat of mySeats()) {
    const car = current.cars[seat]
    if (!car || car.finish < 0 || timed.has(seat)) continue
    if (timed.size === 0) newBest = false
    timed.add(seat)
    const ticks = trialTicks(current, car)
    const key = trialKey(current.world.doc, current.rules)
    const before = trialBest(key)
    if (saveTrialBest(key, ticks)) {
      newBest = true
      toast(before >= 0 ? `A new best: ${trialClock(ticks)}, ${trialClock(before - ticks)} quicker` : `${trialClock(ticks)}: a time to beat`, 4000)
    } else {
      toast(`${trialClock(ticks)} · your best is ${trialClock(before)}`, 4000)
    }
  }
}

function quitToMenu(): void {
  if (testArena) {
    location.href = './editor/'
    return
  }
  leaveOnline()
  show('menu')
  fillArenas()
  startAttract()
}

function inputsFor(current: State): Input[] {
  const inputs: Input[] = []
  for (const hand of hands) inputs.push(hand.read())
  for (const bot of bots) inputs.push(bot.input(current))
  return inputs
}

// -- online ------------------------------------------------------------------------------

const lobbyStatus = $('lobby-status')
let localHands: Hands | null = null

function ensureSession(): OnlineSession {
  if (session) return session
  localHands = createHands('solo', loadBindings(), 0)
  session = createSession({
    renderer,
    localInput: () => localHands?.read() ?? 0,
    name: () => preferences.get('name'),
    model: () => chosenModel(0),
    paint: () => chosenPaint(0),
    carArt: () => workshop?.cars[0] ?? null,
    views: () => views,
    on: {
      status: (text, kind) => {
        lobbyStatus.textContent = text
        lobbyStatus.dataset.kind = kind
      },
      lobbies: (list, others) => showLobbies(list, others),
      match: (seat) => {
        dropHands()
        mode = 'online'
        state = session!.sim
        clearEnd()
        paused = false
        mountHuds(1)
        layoutViews()
        show(null)
        showView()
        toast(seat === 0 ? 'You are the red car' : 'You are the blue car')
      },
      ended: (reason) => {
        if (mode !== 'online') return
        const who = (state && session && state.cars[1 - session.seat]?.name) || 'The other player'
        const text = reason === 'peer-gone' ? `${who} has gone.` : reason === 'no-connection' ? 'Lost the connection to the server.' : ''
        quitToMenu()
        if (text) toast(text, 4000)
      },
      desync: (tick) => toast(`The two games disagree at tick ${tick}. Please report this.`, 6000),
      paused: (isPaused) => {
        paused = isPaused
        $('pause-note').textContent = 'Either player can carry on.'
        show(isPaused ? 'pause' : null)
      },
      interrupted: (interrupted) => {
        if (interrupted) toast('Connection dropped: holding your seat…', 30000)
        else toast('Back.')
      },
    },
  })
  return session
}

function leaveOnline(): void {
  if (!session) return
  session.dispose()
  session = null
  localHands?.destroy()
  localHands = null
  if (mode === 'online') {
    mode = 'attract'
    state = null
  }
}

function openLobby(kind: 'host' | 'join'): void {
  void renderer.sounds.resume()
  show('lobby')
  $('lobby-title').textContent = kind === 'host' ? 'Host an online game' : 'Join an online game'
  $('host-pane').hidden = kind !== 'host'
  $('join-pane').hidden = kind !== 'join'
  $('host-code').hidden = true
  lobbyStatus.textContent = ''
  $<HTMLInputElement>('online-name').value = preferences.get('name')
  const setup = chosenSetup()
  $('host-arena').textContent = `${modeInfo(setup.mode).name} on ${setup.arena.name}. The other player plays by your rules (${rulesetSelect.selectedOptions[0]?.textContent ?? 'Rules: Current'}).`
  if (kind === 'join') ensureSession().list()
}

/** The name in the lobby's field, cleaned as a match will carry it, and kept for next time. */
function takeName(): string {
  const name = cleanName($<HTMLInputElement>('online-name').value) || 'Driver'
  preferences.set('name', name)
  return name
}

$('host-go').addEventListener('click', () => {
  const name = takeName()
  const s = ensureSession()
  const { artLeftOut } = s.host({ name, setup: chosenSetup(), private: $<HTMLInputElement>('host-private').checked })
  if (artLeftOut) toast('Your car art is too big to send: the other player will see the buggy.', 4500)
  const poll = window.setInterval(() => {
    if (!session) return window.clearInterval(poll)
    const code = session.coop.hostedCode
    if (code) {
      $('host-code').hidden = false
      $('host-code').textContent = `Code: ${code}`
      window.clearInterval(poll)
    }
    if (mode === 'online') window.clearInterval(poll)
  }, 200)
})
$('join-refresh').addEventListener('click', () => ensureSession().list())
$('join-code-go').addEventListener('click', () => {
  const code = $<HTMLInputElement>('join-code').value.trim().toUpperCase()
  if (code.length !== 4) return
  takeName()
  ensureSession().joinByCode(code)
})

function showLobbies(list: readonly CoopLobby[], others: number): void {
  const ul = $('lobby-list')
  ul.replaceChildren()
  if (list.length === 0) {
    const li = document.createElement('li')
    li.className = 'muted'
    li.textContent = others > 0 ? `No Carnage games open (${others} for other games or versions).` : 'No games open yet. Refresh in a moment, or host one.'
    ul.append(li)
  }
  for (const lobby of list) {
    const li = document.createElement('li')
    const label = document.createElement('span')
    label.textContent = `${lobby.name} · ${lobby.levelName}`
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'primary small'
    button.textContent = 'Join'
    button.addEventListener('click', () => {
      takeName()
      ensureSession().join(lobby.id)
    })
    li.append(label, button)
    ul.append(li)
  }
}

// -- menus -------------------------------------------------------------------------------

document.addEventListener('click', (event) => {
  const target = (event.target as HTMLElement).closest<HTMLElement>('[data-go]')
  if (!target) return
  const go = target.dataset.go
  if (go === 'local' || go === 'cpu') startMatch(go)
  else if (go === 'host' || go === 'join') openLobby(go)
  else if (go === 'garage') {
    buildGarage($('garage-seats'), () => showModeSummary())
    show('garage')
    $('garage-seats').querySelector<HTMLButtonElement>('.picker-arrow.next')?.focus({ preventScroll: true })
  }
  else if (go === 'rules') openRules()
  else if (go === 'settings') {
    buildControlsTab($('tab-controls'))
    buildDisplayTab($('tab-display'))
    show('settings')
  } else if (go === 'help') {
    buildHelp()
    show('help')
  } else if (go === 'menu') {
    if (session && mode !== 'online') session.cancel()
    leaveRules()
    show('menu')
  }
})

/** The rules window, built on what Current holds now; `note` is a line of news for its status. */
function openRules(note = ''): void {
  const built = buildRulesWindow($('rules-sets'), $('rules-body'), {
    changed: () => {
      // The window holds Current: a match by these rules is a match by Current.
      chooseRuleset(CURRENT_RULES)
      rulesTouched = true
      // Wraparound is a rule with a switch on the menu too.
      showWrap()
      showModeSummary()
    },
    listed: () => fillRulesets(),
    place: () => startPlacing(),
  })
  show('rules')
  if (note) built.say(note)
}

// -- placing the fixed camera ---------------------------------------------------------------
//
// The fixed camera (render/camera.ts) stands where the rules put it, and the
// way to put it somewhere is to go and stand there: the Rules window's
// "Place it in the arena" shows the arena on the menu through the camera,
// with the computer's cars at it, and the keys fly it about. Enter keeps
// where it is as Current's camera; a ruleset saved from there keeps it too.

/** The camera being placed, where it is now; null when none is. */
let placing: FixedCamera | null = null
const cameraKeys = new Set<string>()
const FLY_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyZ', 'KeyX', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'ShiftLeft', 'ShiftRight'])
let cameraWords = ''

function startPlacing(): void {
  // The arena the menu has chosen, by the rules the window holds.
  if (rulesTouched || !state || mode !== 'attract') {
    startAttract()
    rulesTouched = false
  }
  if (!state) return
  load3d()
  placing = cameraOf(loadRules(), state.world)
  cameraKeys.clear()
  show(null)
  $('camera-help').hidden = false
  if (!scene3d) toast('Loading the 3D view…', 1800)
}

/** Leave the arena for the rules window again, with the camera kept where it is or left where it was. */
function stopPlacing(keep: boolean): void {
  if (!placing) return
  const kept = keep && state ? cameraRules(placing, state.world) : null
  placing = null
  cameraKeys.clear()
  $('camera-help').hidden = true
  if (kept) {
    saveRules({ ...loadRules(), ...kept })
    // The window holds Current: a match seen from this camera is a match by Current.
    chooseRuleset(CURRENT_RULES)
    rulesTouched = true
  }
  openRules(kept ? 'The camera is placed. Save these rules under a name to keep it with them.' : '')
}

/** Once a frame while a camera is being placed: the held keys move it, and the panel says where it is. */
function flyPlacing(dt: number): void {
  if (!placing || !state) return
  const key = (code: string): number => (cameraKeys.has(code) ? 1 : 0)
  placing = flyCamera(
    placing,
    {
      forward: key('KeyW') - key('KeyS'),
      strafe: key('KeyD') - key('KeyA'),
      rise: key('KeyE') - key('KeyQ'),
      turn: key('ArrowRight') - key('ArrowLeft'),
      tilt: key('ArrowDown') - key('ArrowUp'),
      lens: key('KeyX') - key('KeyZ'),
      fast: cameraKeys.has('ShiftLeft') || cameraKeys.has('ShiftRight'),
    },
    Math.min(0.1, dt),
    state.world,
  )
  const words = describeCamera(cameraRules(placing, state.world))
  if (words !== cameraWords) {
    cameraWords = words
    $('camera-where').textContent = `${words}.`
  }
}

// First in line for the keys, and the last to hear them: while a camera is being placed nothing else on the page
// takes a key but the function keys (full screen, the frame rate).
window.addEventListener(
  'keydown',
  (event) => {
    if (!placing || /^F\d+$/.test(event.code)) return
    event.stopImmediatePropagation()
    event.preventDefault()
    if (event.code === 'Enter' || event.code === 'NumpadEnter') stopPlacing(true)
    else if (event.code === 'Escape') stopPlacing(false)
    else if (event.code === 'KeyR' && state) placing = cameraOf(defaultRules(), state.world)
    else if (FLY_KEYS.has(event.code)) cameraKeys.add(event.code)
  },
  true,
)
window.addEventListener('keyup', (event) => cameraKeys.delete(event.code), true)
window.addEventListener('blur', () => cameraKeys.clear())
$('camera-keep').addEventListener('click', () => stopPlacing(true))
$('camera-cancel').addEventListener('click', () => stopPlacing(false))
$('camera-reset').addEventListener('click', () => {
  if (placing && state) placing = cameraOf(defaultRules(), state.world)
  canvas.focus({ preventScroll: true })
})

/** Back from the rules window: the picker relisted, and the match behind the menu on the rules it now has. */
function leaveRules(): void {
  if ($('rules').hidden) return
  fillRulesets()
  showWrap()
  showModeSummary()
  if (rulesTouched && mode === 'attract') startAttract()
  rulesTouched = false
}

for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
  tab.addEventListener('click', () => {
    for (const other of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
      other.setAttribute('aria-selected', String(other === tab))
      $(`tab-${other.dataset.tab}`).hidden = other !== tab
    }
  })
}

function buildHelp(): void {
  const modes = $('help-modes')
  modes.replaceChildren()
  for (const info of GAME_MODES) {
    const row = document.createElement('div')
    row.className = 'mode-row'
    const name = document.createElement('strong')
    name.textContent = info.name
    const text = document.createElement('p')
    text.textContent = info.summary
    row.append(name, text)
    modes.append(row)
  }
  const legend = $('help-pickups')
  legend.replaceChildren()
  const blurbs: Record<string, string> = {
    gas: 'Fills the tank part way.',
    repair: 'Mends armour.',
    spread: 'Your gun fires five ways, for a while.',
    reverse: 'Your gun fires forwards and backwards, for a while.',
    oil: 'Drop a slick behind you. Anyone who drives into it spins.',
    bomb: 'Drop it behind you; it goes off when the other car comes near, or after four seconds.',
    missile: 'Fire it ahead; it steers itself at the other car.',
    nitro: 'A burst of speed.',
    flame: 'Your gun becomes a flamethrower, for a while: short reach, and whatever it touches burns on.',
    mine: 'Drop them behind you. Each waits, armed, until the other car drives over it.',
    emp: 'A pulse that kills the other car\'s engine for a moment, if it is near enough.',
    shield: 'Nothing hurts you for a few seconds, and it puts out a fire.',
    token: 'Collect mode: one point. A wrecked car spills some of its tokens.',
  }
  for (const kind of PICKUP_KINDS) {
    const row = document.createElement('div')
    row.className = 'legend-row'
    const icon = document.createElement('canvas')
    icon.width = 44
    icon.height = 44
    const g = icon.getContext('2d')!
    g.translate(22, 22)
    g.fillStyle = '#16120f'
    g.beginPath()
    g.arc(0, 0, 20, 0, Math.PI * 2)
    g.fill()
    drawPickupIcon(g, kind)
    const text = document.createElement('p')
    text.innerHTML = `<strong>${PICKUP_LABELS[kind]}</strong> ${blurbs[kind] ?? ''}`
    row.append(icon, text)
    legend.append(row)
  }
  const bindings = loadBindings()
  const keys = $('help-keys')
  keys.replaceChildren()
  const table = document.createElement('table')
  table.className = 'keys'
  const head = document.createElement('tr')
  for (const label of ['', 'One player', 'Left car', 'Right car']) {
    const th = document.createElement('th')
    th.textContent = label
    head.append(th)
  }
  table.append(head)
  for (const action of ACTIONS) {
    const row = document.createElement('tr')
    const th = document.createElement('th')
    th.textContent = ACTION_LABELS[action]
    row.append(th)
    for (const set of ['solo', 'left', 'right'] as KeySet[]) {
      const td = document.createElement('td')
      td.textContent = bindings[set][action].map(keyName).join(' or ') || '—'
      row.append(td)
    }
    table.append(row)
  }
  keys.append(table)
}

$('resume').addEventListener('click', () => setPaused(false))
$('quit').addEventListener('click', quitToMenu)
$('results-menu').addEventListener('click', quitToMenu)
$('again').addEventListener('click', () => {
  if (mode === 'online' && session) {
    session.rematch()
    $('results-note').textContent = 'Waiting for the other player…'
    return
  }
  restart()
})
// R, in a time trial on this machine: straight back to the start, in the middle of a run or after one.
window.addEventListener('keydown', (event) => {
  if (event.code !== 'KeyR' || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
  if ((event.target as HTMLElement)?.closest?.('input, select, textarea')) return
  if (!state || state.mode !== 'trial' || (mode !== 'local' && mode !== 'cpu') || boundToDriving('KeyR')) return
  if (!inMatch() && $('results').hidden) return
  restart()
})

function setPaused(next: boolean): void {
  if (mode === 'attract') return
  if (mode === 'online' && session) {
    session.setPaused(next)
    return
  }
  paused = next
  $('pause-note').textContent = mode === 'local' ? 'Either player can carry on.' : ''
  show(next ? 'pause' : null)
}

// -- gamepads ------------------------------------------------------------------------------
//
// Driving by pad is in src/controls.ts; the screens by pad are GameBase's
// `createPadNav`: the d-pad moves, A presses, B goes back, Start pauses.

createPadNav({
  screen: () => {
    for (const id of screens) if (!$(id).hidden) return $(id)
    return null
  },
  ownKeys: (screen) => screen.id === 'title' || screen.id === 'menu',
}).start()

/** 'Xbox 360 Controller (XInput STANDARD GAMEPAD)' is an Xbox 360 Controller. */
const padLabel = (id: string): string => id.replace(/\s*\(.*\)\s*$/, '').trim() || 'Controller'

window.addEventListener('gamepadconnected', (event) => {
  const seat = padSeats.names().indexOf(event.gamepad.id)
  toast(seat >= 0 ? `${padLabel(event.gamepad.id)}: player ${seat + 1}` : `${padLabel(event.gamepad.id)} connected`, 2200)
})
window.addEventListener('gamepaddisconnected', (event) => {
  toast(`${padLabel(event.gamepad.id)} disconnected`, 2200)
})

window.addEventListener('keydown', (event) => {
  if ((event.target as HTMLElement)?.closest?.('input, select, textarea')) return
  if (!$('title').hidden) {
    if (event.code === 'Enter' || event.code === 'NumpadEnter' || event.code === 'Space') {
      event.preventDefault()
      leaveTitle()
    }
    return
  }
  if (!$('menu').hidden) {
    const inPicker = (event.target as HTMLElement)?.closest?.('.picker')
    if (event.code === 'Escape') {
      // Back from a picker or a link is back to the four choices; from them, the title.
      if ((document.activeElement as HTMLElement | null)?.closest?.('#menu') && !document.activeElement?.closest('.choice')) focusChoice(activeChoice)
      else show('title')
      return
    }
    // Up and down walk the four choices; past either end the key is left
    // alone, so a gamepad's d-pad carries on to the links below.
    const onChoice = !inPicker && (event.target === document.body || event.target === canvas || (event.target as HTMLElement)?.closest?.('.choice'))
    const next = activeChoice + (event.code === 'ArrowDown' ? 1 : -1)
    if ((event.code === 'ArrowDown' || event.code === 'ArrowUp') && onChoice && next >= 0 && next < choices.length) {
      event.preventDefault()
      focusChoice(next)
      return
    }
    // Enter with nothing in particular focused takes the lit choice.
    if ((event.code === 'Enter' || event.code === 'NumpadEnter') && (event.target === document.body || event.target === canvas)) {
      event.preventDefault()
      choices[activeChoice]!.click()
      return
    }
  }
  if (event.code === 'Escape') {
    if (mode !== 'attract' && $('results').hidden) setPaused(!paused)
    else if (!$('settings').hidden || !$('rules').hidden || !$('help').hidden || !$('lobby').hidden || !$('garage').hidden) {
      if (session && mode !== 'online') session.cancel()
      leaveRules()
      show('menu')
    }
  } else if (event.code === 'KeyM') {
    muted = !muted
    toast(muted ? 'Sound off' : 'Sound on', 1200)
  } else if (event.code === 'F2') {
    event.preventDefault()
    preferences.set('fps', !preferences.get('fps'))
  } else if (event.code === 'F3') {
    event.preventDefault()
    $('net').hidden = !$('net').hidden
  } else if (event.code === 'F11') {
    event.preventDefault()
    void presentation.toggle()
  }
})

// -- looking round -------------------------------------------------------------------------
//
// In a match: - and = (or the wheel) zoom a view out and in, 0 puts it back,
// Tab held pulls every view back to the whole arena, and a drag pans a view
// away from its car, which drifts back a moment after letting go. Keys a
// player has bound to driving are left alone.

let overviewHeld = false
const inMatch = (): boolean => mode !== 'attract' && state !== null && SCREENS.every((id) => $(id).hidden)
const SCREENS = ['title', 'menu', 'lobby', 'garage', 'rules', 'settings', 'help', 'pause', 'results'] as const

function boundToDriving(code: string): boolean {
  const bindings = loadBindings()
  return (['solo', 'left', 'right'] as KeySet[]).some((set) => ACTIONS.some((action) => bindings[set][action].includes(code)))
}

/** The view under a point on the canvas, or the first. */
function viewAt(x: number, y: number): View | undefined {
  return views.find((v) => x >= v.x && x < v.x + v.w && y >= v.y && y < v.y + v.h) ?? views[0]
}

window.addEventListener('keydown', (event) => {
  if (!inMatch() || (event.target as HTMLElement)?.closest?.('input, select, textarea')) return
  if (boundToDriving(event.code)) return
  const zoom = event.code === 'Minus' || event.code === 'NumpadSubtract' ? -1 : event.code === 'Equal' || event.code === 'NumpadAdd' ? 1 : 0
  if (zoom !== 0) {
    event.preventDefault()
    for (const view of views) renderer.zoomView(view.seat, zoom)
  } else if (event.code === 'Digit0') {
    for (const view of views) renderer.resetView(view.seat)
  } else if (event.code === 'KeyV') {
    cycleView()
  } else if (event.code === 'Tab') {
    event.preventDefault()
    overviewHeld = true
  }
})
window.addEventListener('keyup', (event) => {
  if (event.code === 'Tab') overviewHeld = false
})
window.addEventListener('blur', () => {
  overviewHeld = false
})

canvas.addEventListener('wheel', (event) => {
  if (!inMatch()) return
  event.preventDefault()
  const view = viewAt(event.offsetX, event.offsetY)
  if (view) renderer.zoomView(view.seat, event.deltaY < 0 ? 1 : -1)
}, { passive: false })

let dragging: { seat: number; x: number; y: number; id: number } | null = null
canvas.addEventListener('pointerdown', (event) => {
  if (!inMatch() || event.button !== 0) return
  const view = viewAt(event.offsetX, event.offsetY)
  if (!view) return
  dragging = { seat: view.seat, x: event.clientX, y: event.clientY, id: event.pointerId }
  try {
    canvas.setPointerCapture(event.pointerId)
  } catch {
    // A pointer the browser no longer tracks: the drag still works while it stays over the canvas.
  }
  renderer.holdView(view.seat, true)
})
canvas.addEventListener('pointermove', (event) => {
  if (!dragging || event.pointerId !== dragging.id) return
  renderer.panView(dragging.seat, event.clientX - dragging.x, event.clientY - dragging.y)
  dragging.x = event.clientX
  dragging.y = event.clientY
})
const endDrag = (event: PointerEvent): void => {
  if (!dragging || event.pointerId !== dragging.id) return
  renderer.holdView(dragging.seat, false)
  dragging = null
}
canvas.addEventListener('pointerup', endDrag)
canvas.addEventListener('pointercancel', endDrag)

// A camera being placed is looked round with a drag too, and the wheel is its lens.
let cameraDrag: { x: number; y: number; id: number } | null = null
canvas.addEventListener('pointerdown', (event) => {
  if (!placing || event.button !== 0) return
  cameraDrag = { x: event.clientX, y: event.clientY, id: event.pointerId }
  try {
    canvas.setPointerCapture(event.pointerId)
  } catch {
    // As above: the drag still works while the pointer stays over the canvas.
  }
})
canvas.addEventListener('pointermove', (event) => {
  if (!cameraDrag || event.pointerId !== cameraDrag.id) return
  if (placing && state) placing = dragCamera(placing, event.clientX - cameraDrag.x, event.clientY - cameraDrag.y, display.viewport.height, state.world)
  cameraDrag.x = event.clientX
  cameraDrag.y = event.clientY
})
const endCameraDrag = (event: PointerEvent): void => {
  if (cameraDrag && event.pointerId === cameraDrag.id) cameraDrag = null
}
canvas.addEventListener('pointerup', endCameraDrag)
canvas.addEventListener('pointercancel', endCameraDrag)
canvas.addEventListener('wheel', (event) => {
  if (!placing || !state) return
  event.preventDefault()
  placing = clampCamera({ ...placing, fov: placing.fov + (event.deltaY < 0 ? -2 : 2) }, state.world)
}, { passive: false })

// -- the loop ------------------------------------------------------------------------------

let frames = 0
let fpsSince = performance.now()
/** A gamepad's View button (the small one left of the middle) changes the view, as V does. */
let viewButtonWas = false
function pollViewButton(): void {
  let down = false
  for (const pad of navigator.getGamepads?.() ?? []) if (pad?.buttons[8]?.pressed) down = true
  if (down && !viewButtonWas && inMatch()) cycleView()
  viewButtonWas = down
}
const frameCap = createFrameCap({ cap: () => preferences.get('frameCap') })

createLoop({
  fixedStep: 1 / TPS,
  update() {
    if (afterglow) return stepAfterglow()
    if (mode === 'online' || !state || paused) return
    if (state.over) return
    step(state, inputsFor(state))
    renderer.capture(state)
    const events = drainEvents(state)
    if (mode !== 'attract') renderer.handleEvents(events, state, views)
    else if (state.over) startAttract()
  },
  render(dt, alpha) {
    let current = state
    let blend = alpha
    if (mode === 'online' && session) {
      session.frame(performance.now())
      current = session.sim
      state = current
      blend = session.alpha
    }
    syncSkin()
    display.clear(neon() ? NEON.night : '#120e0b')
    pollViewButton()
    flyPlacing(dt)
    // The 3D canvas shows only while a 3D view is being drawn on it. A camera being placed is looked through, over
    // the match behind the menu; until the 3D scene has arrived that match is seen from above.
    const view: ViewMode = !scene3d ? 'top' : placing ? 'fixed' : mode !== 'attract' && !overviewHeld ? chosenView() : 'top'
    if (canvas3d.hidden !== (view === 'top' || !current)) canvas3d.hidden = view === 'top' || !current
    if (!current) return
    // The fixed camera shows two drivers on one screen the one picture: no line down the middle of it.
    const whole = view === 'fixed' && !current.trial
    if (mode === 'local' && divider.hidden !== whole) divider.hidden = whole
    // A finished attract match starts over; a real one shows its result a moment later.
    if (mode === 'attract' && current.over) {
      startAttract()
      return
    }
    // A real one plays on behind its result: what is drawn from here is the afterglow.
    const real = current
    if (real.over && !afterglow) startAfterglow(real)
    if (afterglow) {
      current = afterglow
      blend = glowPart
    }
    // On the title nothing shows of the match; on the menu it races in the arena box.
    const onTitle = !$('title').hidden
    const onMenu = !$('menu').hidden
    if (mode === 'attract' && (onTitle || onMenu)) {
      if (onMenu) drawPreview(current, blend, dt)
    } else {
    ctx.setTransform(display.viewport.dpr, 0, 0, display.viewport.dpr, 0, 0)
    renderer.draw(ctx, current, blend, views, paused ? 0 : dt * (afterglow ? glowSpeed() : 1), {
      zoom: preferences.get('zoom') * (mode === 'attract' ? 0.8 : 1),
      shake: preferences.get('shake') && !afterglow,
      minimap: preferences.get('minimap') && (mode !== 'attract' || placing !== null),
      volume: muted || mode === 'attract' ? 0 : preferences.get('volume') * (afterglow ? 0.45 : 1),
      overview: overviewHeld && mode !== 'attract',
      engine: preferences.get('engine'),
      view,
      shadows: preferences.get('shadows'),
      camera: placing ?? undefined,
      watching: placing !== null,
    })
    }
    for (let i = 0; i < huds.length; i += 1) {
      const seat = views[i]?.seat ?? i
      huds[i]!.update(real, seat, '', mode === 'online' ? real.cars[1 - seat]?.name ?? '' : '')
    }
    noteTimes(real)

    if (ended && mode !== 'attract') {
      if (overAt < 0) overAt = performance.now()
      if (performance.now() - overAt > 1800 && $('results').hidden) showResults(ended)
    }

    frames += 1
    const now = performance.now()
    if (now - fpsSince > 500) {
      const fps = $('fps')
      fps.hidden = !preferences.get('fps')
      fps.textContent = `${Math.round((frames * 1000) / (now - fpsSince))} fps`
      frames = 0
      fpsSince = now
      const net = $('net')
      if (!net.hidden) {
        const s = session?.coop.stats
        net.textContent = s ? `rtt ${Math.round(s.rtt)} ms · delay ${s.inputDelay} · rollbacks ${s.rollbacks} · checked ${s.checked}` : 'not online'
      }
    }
  },
  // At most the rate chosen under Settings, Display: cars are blended
  // between ticks by alpha, so any rate looks smooth.
  requestFrame: frameCap.request,
  cancelFrame: frameCap.cancel,
}).start()

// -- the afterglow ------------------------------------------------------------------
//
// The finished match, copied and played on for the show behind the results:
// the cars driven by the computer, the targets and the clock taken away so it
// never finishes, slow at first and then at full speed. Only this machine
// sees it; online, the session is left as it finished for the rematch.

/** Slow motion for the first moment of the afterglow, easing back to full speed. */
const GLOW_SLOW = 0.25
const GLOW_SLOW_UPDATES = Math.round(1.5 * TPS)
const GLOW_EASE_UPDATES = Math.round(1.2 * TPS)
const NEVER = 1e9

function glowSpeed(): number {
  if (glowAge < GLOW_SLOW_UPDATES) return GLOW_SLOW
  return Math.min(1, GLOW_SLOW + ((1 - GLOW_SLOW) * (glowAge - GLOW_SLOW_UPDATES)) / GLOW_EASE_UPDATES)
}

function startAfterglow(over: State): void {
  ended = over
  overAt = performance.now()
  // A copy that shares only what a match never changes: the arena and the cars' tunes.
  const glow = { ...over } as State
  restore(glow, snapshot(over))
  glow.over = false
  glow.clock = -1
  glow.overtime = false
  glow.rules = { ...over.rules, killsToWin: NEVER, collectToWin: NEVER, haulToWin: NEVER, flagsToWin: NEVER, baseScore: NEVER, trialLimit: NEVER }
  afterglow = glow
  glowBots = glow.cars.map((car) => createBot(car.seat))
  glowAge = 0
  glowPart = 0
}

function stepAfterglow(): void {
  const glow = afterglow
  if (!glow) return
  glowAge += 1
  glowPart += glowSpeed()
  while (glowPart >= 1) {
    glowPart -= 1
    step(glow, glowBots.map((bot) => bot.input(glow)))
    // A time trial's last car home, say: it plays on all the same.
    if (glow.over) {
      glow.over = false
      glow.winner = -1
    }
    renderer.capture(glow)
    renderer.handleEvents(drainEvents(glow).filter((event) => event.type !== 'won' && event.type !== 'count' && event.type !== 'overtime'), glow, views)
  }
}

/** A new match, or none: no afterglow, no result. */
function clearEnd(): void {
  overAt = -1
  afterglow = null
  ended = null
  glowBots = []
  stopConfetti()
}

/**
 * What each side is called on this screen: a seat in a free-for-all, red and
 * blue in a team mode. Online, the other driver goes by the name they sent;
 * against the computer you are You, and its cars go by their colours.
 */
function sideNames(current: State): string[] {
  const many = current.cars.length > 2
  if (many && teamPlay(current.mode)) return mode === 'cpu' ? ['Your side', 'Their side'] : ['Red', 'Blue']
  if (mode === 'cpu') return current.cars.map((car) => (car.seat === 0 ? 'You' : many ? LIVERY_NAMES[car.seat] ?? 'They' : 'The computer'))
  if (mode === 'online') {
    const mine = session?.seat ?? 0
    return current.cars.map((car) => (car.seat === mine ? 'You' : car.name || 'They'))
  }
  return current.cars.map((car) => LIVERY_NAMES[car.seat] ?? 'They')
}

/** A time trial's results: who was home first, every car's time, and the best there has been here. */
function showTrialResults(current: State): void {
  const names = sideNames(current)
  const alone = current.cars.length === 1
  const winner = current.winner
  const home = current.cars.filter((car) => car.finish >= 0)
  const name = names[winner] ?? ''
  const title = alone
    ? home.length > 0
      ? `Home in ${trialClock(trialTicks(current, current.cars[0]!))}`
      : 'Out of time'
    : winner >= 0
      ? `${name} ${name === 'You' || name === 'They' ? 'win' : 'wins'}!`
      : home.length > 0
        ? 'A dead heat'
        : 'Nobody made it home'
  $('results-title').textContent = title
  $('results-title').className = winner === 0 || (alone && home.length > 0) ? 'red' : winner === 1 ? 'blue' : ''
  // Fastest first; a car that never made it, by how far it got.
  const rows = [...current.cars].sort((x, y) => (x.finish < 0 ? 1 : 0) - (y.finish < 0 ? 1 : 0) || x.finish - y.finish || y.score - x.score)
  $('results-score').textContent = alone
    ? home.length > 0
      ? ''
      : `${current.cars[0]!.score} of ${current.trial ? trialNeeds(current.trial) : 0} done`
    : rows.map((car) => `${names[car.seat]} ${car.finish >= 0 ? trialClock(trialTicks(current, car)) : 'not home'}`).join(' · ')
  const best = trialBest(trialKey(current.world.doc, current.rules))
  const parts: string[] = []
  if (newBest && timed.size > 0) parts.push('A new best!')
  else if (best >= 0) parts.push(`Your best here: ${trialClock(best)}.`)
  if (mode === 'online') parts.push('Again asks the other player for a rematch.')
  else if (!boundToDriving('KeyR')) parts.push('R goes again.')
  $('results-note').textContent = parts.join(' ')
  presentResults(alone ? 'Time trial' : 'Race over', winner >= 0 || (alone && home.length > 0) ? (alone ? 0 : winner) : -1)
}

function showResults(current: State): void {
  if (current.mode === 'trial') return showTrialResults(current)
  const [a, b] = current.cars
  if (!a || !b) return
  const names = sideNames(current)
  const winner = current.winner
  const name = names[winner] ?? ''
  const plural = name === 'You' || name === 'They' || name.endsWith('side')
  $('results-title').textContent = winner < 0 ? 'A draw' : `${name} ${plural ? 'win' : 'wins'}!`
  // Red and blue have their own styles; a free-for-all colour past them shows plain.
  $('results-title').className = winner === 0 ? 'red' : winner === 1 ? 'blue' : ''
  const unit = modeInfo(current.mode).unit.toLowerCase()
  const score = (side: number) => (current.cars.length > 2 ? sideScore(current, side) : scoreOf(current, current.cars[side]!))
  if (current.cars.length > 2 && sideCount(current) > 2) {
    // Every car for itself: the whole table, best first.
    const rows = current.cars.map((car) => ({ name: names[car.seat]!, score: scoreOf(current, car), kills: car.kills }))
    rows.sort((x, y) => y.score - x.score || y.kills - x.kills)
    $('results-score').textContent = rows.map((row) => `${row.name} ${row.score}`).join(' · ') + (current.mode === 'deathmatch' ? '' : ` ${unit}`)
  } else if (current.cars.length > 2) {
    const kills = [0, 0]
    for (const car of current.cars) kills[teamOf(current, car.seat)]! += car.kills
    $('results-score').textContent = `${score(0)} – ${score(1)} ${unit} · ${kills[0]} – ${kills[1]} kills`
  } else {
    $('results-score').textContent = current.mode === 'deathmatch' ? `${a.kills} – ${b.kills}` : `${score(0)} – ${score(1)} ${unit} · ${a.kills} – ${b.kills} kills`
  }
  $('results-note').textContent = mode === 'online' ? 'Again asks the other player for a rematch.' : ''
  presentResults(winner < 0 ? 'Full time' : current.overtime ? 'Sudden death' : 'Match over', winner)
}

/**
 * The results box, brought on with a show: a flash, rays turning behind it,
 * the box slammed down, the title dropped in a letter at a time, and confetti
 * in the winner's colours. `side` is the winner's side, or -1 for none.
 */
function presentResults(kicker: string, side: number): void {
  const screen = $('results')
  screen.dataset.side = side === 0 ? 'red' : side === 1 ? 'blue' : side > 1 ? 'gold' : 'none'
  $('results-kicker').textContent = kicker
  // The title a letter at a time, each dropping in after the one before.
  const title = $('results-title')
  const text = title.textContent ?? ''
  title.replaceChildren()
  let i = 0
  for (const word of text.split(' ')) {
    const span = document.createElement('span')
    span.className = 'word'
    for (const ch of word) {
      const letter = document.createElement('span')
      letter.className = 'ch'
      letter.style.setProperty('--i', String(i))
      letter.textContent = ch
      span.append(letter)
      i += 1
    }
    title.append(span, ' ')
  }
  title.setAttribute('aria-label', text)
  // Every animation from the top, however many results there have been.
  screen.classList.remove('play')
  void screen.offsetWidth
  screen.classList.add('play')
  show('results')
  stopConfetti()
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const css = getComputedStyle(document.documentElement)
    const token = (name: string) => css.getPropertyValue(name).trim()
    const colours =
      side === 0 ? [token('--red'), token('--accent'), token('--ink')]
      : side === 1 ? [token('--blue'), token('--accent'), token('--ink')]
      : side > 1 ? [token('--accent'), token('--red'), token('--blue'), token('--ink')]
      : [token('--muted'), token('--ink')]
    const box = $('results-panel').getBoundingClientRect()
    const canvasBox = $('results-confetti').getBoundingClientRect()
    stopConfetti = celebrate($<HTMLCanvasElement>('results-confetti'), {
      colours: colours.filter(Boolean),
      strength: side >= 0 ? 1 : 0.35,
      from: { x: box.left + box.width / 2 - canvasBox.left, y: box.top + box.height / 2 - canvasBox.top },
    })
  }
  if (!muted) {
    renderer.sounds.play('boom', 0.5)
    renderer.sounds.play('score', 0.9)
  }
}

// -- start ----------------------------------------------------------------------------------

fillArenas()
void loadWorkshop().then((loaded) => {
  workshop = loaded
  renderer.useWorkshop(loaded)
})
if (testArena) {
  // Sent here by the arena editor's Test drive: straight into a match on it.
  $('quit').textContent = 'Back to the editor'
  $('results-menu').textContent = 'Back to the editor'
  void renderer.sounds.resume()
  // An arena with gates in it is a course: test it as one, alone.
  const course = testArena.spots.some((spot) => spot.kind === 'gate')
  beginLocal('cpu', normalizeSetup({ arena: testArena, mode: course ? 'trial' : preferences.get('mode'), rules: matchRules(), cars: course || preferences.get('mode') === 'trial' ? 1 : undefined }))
  show(null)
  showView()
  toast(`Test drive: ${testArena.name}. Esc, then Back to the editor, when you are done.`, 5000)
} else {
  relabel(modeSelect, false)
  startAttract()
  show(titleSeen() ? 'menu' : 'title')
}
