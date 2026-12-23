// WHAT IS KEPT BETWEEN VISITS, for all three pages: the game, the arena
// editor and the workshop. Every key here is Carnage's own and is never
// derived, so a later rename cannot orphan a save.
//
//   arenas       GameBase's document format and shelf (`defineFormat`,
//                `defineLibrary`): saves, a draft, files and share links
//   workshop     car art, sounds and explosions: pictures can be large, so
//                they live in IndexedDB (`createIndexedDbStorage`)
//   preferences  `defineSettings`: what this player likes, never sent
//   rules, keys  plain JSON beside them, read through the normalizers:
//                the rules window's own (Current), the named rulesets,
//                and the key bindings

import { defineFormat, defineLibrary, defineSettings, createIndexedDbStorage, resolveStorage } from '@ccllc/arcade/core'
import type { SpriteAsset } from '@ccllc/arcade/sprite'
import type { SfxDefinition } from '@ccllc/arcade/sfx'
import type { BurstDefinition } from '@ccllc/arcade/burst'
import { BUILTIN_ARENAS, CAMERA_KEYS, GENERATED_LAYOUTS, TRIAL_COURSES, defaultRules, generateArena, normalizeArena, normalizeRules, type ArenaDoc, type Mirror, type Rules } from './sim/index.js'

// -- arenas --------------------------------------------------------------------

export type ArenaFile = ArenaDoc & { format: string; version: number; savedAt: string }

export const arenaFormat = defineFormat<ArenaFile>({
  format: 'carnage.arena',
  version: 1,
  extension: 'carnage-arena',
  // A big arena is a few hundred kilobytes at worst; share links have their own cap.
  maxBytes: 2_000_000,
  sanitize: (raw) => normalizeArena(raw),
})

export const arenaLibrary = defineLibrary<ArenaFile>({
  format: arenaFormat,
  key: 'carnage.arenas.v1',
  draftKey: 'carnage.arena-draft.v1',
  limit: 60,
})

export interface ArenaChoice {
  /** `course:<id>`, `builtin:<id>`, `generated:<mirror>` or `saved:<id>`. */
  key: string
  name: string
  summary: string
  load(): ArenaDoc
}

/**
 * The arenas made by the dice (sim/generate.ts): one turned half round the
 * middle, so both cars have exactly the same arena, and one free-form. Which
 * of the layouts it is comes from the `layout` preference, so the menu's
 * preview, the match and a rematch are all the same arena.
 */
export const GENERATED_ARENAS: ReadonlyArray<{ key: string; mirror: Mirror; name: string; summary: string }> = [
  { key: 'generated:point', mirror: 'point', name: 'Generated, mirrored', summary: 'An arena from the dice, exactly the same from both starts' },
  { key: 'generated:none', mirror: 'none', name: 'Generated, free-form', summary: 'An arena from the dice, with no promise of a fair side' },
]
export const isGenerated = (key: string): boolean => key.startsWith('generated:')
export const chosenLayout = (): number => Math.min(GENERATED_LAYOUTS, Math.max(1, Math.round(preferences.get('layout')) || 1))

/**
 * Every arena a match can be played on: the built-in ones, the generated
 * ones, then the shelf. A time trial has its own courses, which come first
 * for it; it can be run on any arena all the same.
 */
export function arenaChoices(mode?: string): ArenaChoice[] {
  const courses: ArenaChoice[] =
    mode === 'trial' ? TRIAL_COURSES.map((course) => ({ key: `course:${course.id}`, name: course.name, summary: course.summary, load: course.make })) : []
  const out: ArenaChoice[] = courses.concat(
    BUILTIN_ARENAS.map((arena) => ({
      key: `builtin:${arena.id}`,
      name: arena.name,
      summary: arena.summary,
      load: arena.make,
    })),
  )
  for (const made of GENERATED_ARENAS) {
    out.push({ key: made.key, name: made.name, summary: made.summary, load: () => generateArena({ seed: chosenLayout(), mirror: made.mirror }) })
  }
  for (const entry of arenaLibrary.list()) {
    out.push({
      key: `saved:${entry.id}`,
      name: entry.name,
      summary: 'Made in the arena editor',
      load: () => normalizeArena(arenaLibrary.read(entry.id) ?? {}),
    })
  }
  return out
}

/**
 * The arena the editor's Test drive button hands to the game page. One slot,
 * overwritten each time: it is a hand-off between two pages, not a save.
 */
const TEST_KEY = 'carnage.arena-test.v1'
export const saveTestArena = (doc: ArenaDoc): void => writeJson(TEST_KEY, doc)
export function readTestArena(): ArenaDoc | null {
  const raw = readJson(TEST_KEY)
  return raw && typeof raw === 'object' ? normalizeArena(raw) : null
}

// -- best times ------------------------------------------------------------------
//
// A time trial's best time on this machine, one per course and set of rules:
// change the course or a rule and it is a different board.

const BEST_KEY = 'carnage.trial-best.v1'

/**
 * What a best time is filed under: the course as painted and the rules it
 * was driven by. Where the fixed camera stands is not one of those: moving
 * it leaves every time where it was.
 */
export function trialKey(arena: ArenaDoc, rules: Rules): string {
  const played = Object.fromEntries(Object.entries(rules).filter(([key]) => !CAMERA_KEYS.includes(key as keyof Rules)))
  const text = JSON.stringify([arena.cols, arena.rows, arena.ground, arena.spawns, arena.spots, played])
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return (hash >>> 0).toString(36)
}

function bestTimes(): Record<string, number> {
  const raw = readJson(BEST_KEY)
  return raw && typeof raw === 'object' ? (raw as Record<string, number>) : {}
}

/** The best time on a course, in ticks, or -1 when it has never been finished. */
export function trialBest(key: string): number {
  const ticks = bestTimes()[key]
  return typeof ticks === 'number' && Number.isFinite(ticks) && ticks > 0 ? ticks : -1
}

/** File a finishing time. True when it is the best there has been. */
export function saveTrialBest(key: string, ticks: number): boolean {
  const best = trialBest(key)
  if (best >= 0 && ticks >= best) return false
  writeJson(BEST_KEY, { ...bestTimes(), [key]: ticks })
  return true
}

// -- preferences ---------------------------------------------------------------

export interface Preferences extends Record<string, unknown> {
  volume: number
  engine: number
  shake: boolean
  fps: boolean
  frameCap: number
  zoom: number
  minimap: boolean
  name: string
  arena: string
  /** The course a time trial was last run on: its own choice, apart from the arena. */
  course: string
  /** Which generated arena: the seed, 1 to GENERATED_LAYOUTS. */
  layout: number
  mode: string
  /** How many cars a match on this machine has: the players, and computer cars for the rest. */
  cars: number
  /** Player 1's car model (see sim/cars.ts): theirs in every kind of match. */
  model: number
  /** Player 2's car model, for two players on one screen. */
  model2: number
  /** Player 1's paint job (see PAINTS in render/art.ts): 0 is their side's colour. */
  paint: number
  /** Player 2's paint job. */
  paint2: number
  /** How a match is looked at: 'top', 'chase' or 'cockpit' (render/renderer.ts, ViewMode). */
  view: string
  /** Real shadows in the 3D views. */
  shadows: boolean
  /** The rules a match here is played by: 'current', 'default', or 'saved:' and a ruleset's name. */
  ruleset: string
  /** The look and sound the game wears: 'classic' or 'neon' (render/skin.ts, SkinId). */
  skin: string
}

export const preferences = defineSettings<Preferences>({
  namespace: 'carnage.preferences',
  version: 1,
  fields: {
    volume: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.05 },
    // The engines' level, a share of the volume: 0 turns them off.
    engine: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.05 },
    shake: { type: 'boolean', default: true },
    fps: { type: 'boolean', default: false },
    // Frames a second at most; a screen shows no more than its own refresh rate.
    frameCap: { type: 'number', default: 120, min: 30, max: 240, step: 1 },
    zoom: { type: 'number', default: 1, min: 0.5, max: 1.6, step: 0.05 },
    minimap: { type: 'boolean', default: true },
    name: { type: 'string', default: 'Driver', maxLength: 24 },
    arena: { type: 'string', default: 'builtin:quarry', maxLength: 80 },
    course: { type: 'string', default: 'course:slalom', maxLength: 80 },
    layout: { type: 'number', default: 1, min: 1, max: GENERATED_LAYOUTS, step: 1 },
    mode: { type: 'string', default: 'deathmatch', maxLength: 20 },
    cars: { type: 'number', default: 2, min: 1, max: 6, step: 1 },
    model: { type: 'number', default: 0, min: 0, max: 6, step: 1 },
    model2: { type: 'number', default: 0, min: 0, max: 6, step: 1 },
    paint: { type: 'number', default: 0, min: 0, max: 8, step: 1 },
    paint2: { type: 'number', default: 0, min: 0, max: 8, step: 1 },
    view: { type: 'string', default: 'top', maxLength: 10 },
    shadows: { type: 'boolean', default: true },
    ruleset: { type: 'string', default: 'current', maxLength: 60 },
    skin: { type: 'string', default: 'classic', maxLength: 12 },
  },
})

const plain = resolveStorage().store

function readJson(key: string): unknown {
  try {
    const text = plain.getItem(key)
    return text ? JSON.parse(text) : null
  } catch {
    return null
  }
}
function writeJson(key: string, value: unknown): void {
  try {
    plain.setItem(key, JSON.stringify(value))
  } catch {
    // Storage that refuses is reported by GameBase's own stores; a lost
    // rules choice is not worth a second warning.
  }
}

/** The rules window's own rules: Current, on the menu's ruleset picker. */
export const loadRules = (): Rules => normalizeRules(readJson('carnage.rules.v1'))
export const saveRules = (rules: Rules): void => writeJson('carnage.rules.v1', normalizeRules(rules))

// -- rulesets ---------------------------------------------------------------------
//
// Rules saved under a name, to pick on the menu. Besides them the picker has
// two that are not saved here: Default (the game's own, `defaultRules`) and
// Current (whatever the rules window holds now, `loadRules`).

export interface Ruleset {
  name: string
  rules: Rules
}

export const RULESET_NAME_LENGTH = 30
const MAX_RULESETS = 60
export const CURRENT_RULES = 'current'
export const DEFAULT_RULES = 'default'
/** The picker's value for a saved ruleset. */
export const savedChoice = (name: string): string => `saved:${name}`

/** A name as a ruleset is kept under: trimmed, single-spaced, at most RULESET_NAME_LENGTH. */
export function cleanRulesetName(name: string): string {
  return name.replace(/\s+/g, ' ').trim().slice(0, RULESET_NAME_LENGTH).trim()
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()
/** Default and Current are the picker's own: a saved ruleset cannot take either name. */
export const reservedRulesetName = (name: string): boolean => sameName(name, 'Default') || sameName(name, 'Current')

/** The saved rulesets, by name, each rule clamped; a broken entry or a second of one name is dropped. */
export function loadRulesets(): Ruleset[] {
  const raw = readJson('carnage.rulesets.v1')
  const out: Ruleset[] = []
  if (!Array.isArray(raw)) return out
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const name = cleanRulesetName(String((entry as { name?: unknown }).name ?? ''))
    if (!name || reservedRulesetName(name) || out.some((set) => sameName(set.name, name))) continue
    out.push({ name, rules: normalizeRules((entry as { rules?: unknown }).rules) })
    if (out.length >= MAX_RULESETS) break
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/** Save `rules` under `name`, over a ruleset of that name if there is one. Returns the name it went under, or '' for none. */
export function saveRuleset(name: string, rules: Rules): string {
  const clean = cleanRulesetName(name)
  if (!clean || reservedRulesetName(clean)) return ''
  const sets = loadRulesets().filter((set) => !sameName(set.name, clean))
  if (sets.length >= MAX_RULESETS) return ''
  sets.push({ name: clean, rules: normalizeRules(rules) })
  writeJson('carnage.rulesets.v1', sets)
  return clean
}

export function deleteRuleset(name: string): void {
  writeJson('carnage.rulesets.v1', loadRulesets().filter((set) => !sameName(set.name, name)))
}

/** The rules a picker value stands for. A saved ruleset that is gone reads as Current. */
export function rulesFor(choice: string): Rules {
  if (choice === DEFAULT_RULES) return defaultRules()
  if (choice.startsWith('saved:')) {
    const name = choice.slice('saved:'.length)
    const set = loadRulesets().find((entry) => sameName(entry.name, name))
    if (set) return set.rules
  }
  return loadRules()
}

// -- key bindings ----------------------------------------------------------------

export const ACTIONS = ['gas', 'brake', 'left', 'right', 'fire', 'special', 'handbrake'] as const
export type Action = (typeof ACTIONS)[number]
export const ACTION_LABELS: Record<Action, string> = {
  gas: 'Accelerate',
  brake: 'Brake / reverse',
  left: 'Steer left',
  right: 'Steer right',
  fire: 'Fire gun',
  special: 'Use special',
  handbrake: 'Handbrake',
}

/** Which keys play which seat. `solo` is one player at the keyboard, online or against the computer. */
export type KeySet = 'solo' | 'left' | 'right'
export type Bindings = Record<KeySet, Record<Action, string[]>>

export const DEFAULT_BINDINGS: Bindings = {
  solo: {
    gas: ['ArrowUp', 'KeyW'],
    brake: ['ArrowDown', 'KeyS'],
    left: ['ArrowLeft', 'KeyA'],
    right: ['ArrowRight', 'KeyD'],
    fire: ['Space', 'KeyJ'],
    special: ['ShiftLeft', 'KeyK'],
    handbrake: ['ControlLeft', 'KeyL'],
  },
  left: {
    gas: ['KeyW'],
    brake: ['KeyS'],
    left: ['KeyA'],
    right: ['KeyD'],
    fire: ['KeyF'],
    special: ['KeyG'],
    handbrake: ['ShiftLeft'],
  },
  right: {
    gas: ['ArrowUp'],
    brake: ['ArrowDown'],
    left: ['ArrowLeft'],
    right: ['ArrowRight'],
    fire: ['Slash', 'Numpad0'],
    special: ['Period', 'NumpadDecimal'],
    handbrake: ['ShiftRight'],
  },
}

export function loadBindings(): Bindings {
  const raw = readJson('carnage.keys.v1') as Partial<Record<KeySet, Partial<Record<Action, unknown>>>> | null
  const out = structuredClone(DEFAULT_BINDINGS)
  if (!raw || typeof raw !== 'object') return out
  for (const set of Object.keys(out) as KeySet[]) {
    for (const action of ACTIONS) {
      const keys = raw[set]?.[action]
      if (Array.isArray(keys)) out[set][action] = keys.filter((key): key is string => typeof key === 'string').slice(0, 3)
    }
  }
  return out
}
export const saveBindings = (bindings: Bindings): void => writeJson('carnage.keys.v1', bindings)

// -- the workshop: car art, sounds, explosions ------------------------------------

export const SOUND_SLOTS = ['gun', 'spread', 'missile', 'bomb', 'oil', 'nitro', 'boom', 'wreck', 'hit', 'pickup', 'gas', 'lowfuel', 'empty', 'cough', 'flame', 'mine', 'emp', 'crash', 'count', 'score', 'grab'] as const
export type SoundSlot = (typeof SOUND_SLOTS)[number]
export const BURST_SLOTS = ['small', 'big', 'car', 'spark'] as const
export type BurstSlot = (typeof BURST_SLOTS)[number]

export interface Workshop {
  /** Art for car 1 and car 2; null draws the built-in buggy. */
  cars: [SpriteAsset | null, SpriteAsset | null]
  /** Pickup art by kind; missing kinds draw the built-in icons. */
  pickups: Record<string, SpriteAsset>
  sounds: Partial<Record<SoundSlot, SfxDefinition>>
  bursts: Partial<Record<BurstSlot, BurstDefinition>>
}

const WORKSHOP_KEY = 'carnage.workshop.v1'
const workshopStorage = createIndexedDbStorage({ database: 'carnage', store: 'workshop' })

export function emptyWorkshop(): Workshop {
  return { cars: [null, null], pickups: {}, sounds: {}, bursts: {} }
}

function readWorkshop(): Workshop {
  try {
    const text = workshopStorage.getItem(WORKSHOP_KEY)
    const raw = text ? (JSON.parse(text) as Partial<Workshop>) : null
    if (!raw || typeof raw !== 'object') return emptyWorkshop()
    return {
      cars: [raw.cars?.[0] ?? null, raw.cars?.[1] ?? null],
      pickups: raw.pickups && typeof raw.pickups === 'object' ? raw.pickups : {},
      sounds: raw.sounds && typeof raw.sounds === 'object' ? raw.sounds : {},
      bursts: raw.bursts && typeof raw.bursts === 'object' ? raw.bursts : {},
    }
  } catch {
    return emptyWorkshop()
  }
}

/** The workshop as saved. IndexedDB needs a moment, so this waits for it. */
export async function loadWorkshop(): Promise<Workshop> {
  await workshopStorage.ready
  return readWorkshop()
}

export async function saveWorkshop(workshop: Workshop): Promise<boolean> {
  try {
    workshopStorage.setItem(WORKSHOP_KEY, JSON.stringify(workshop))
    await workshopStorage.flush?.()
    return true
  } catch {
    return false
  }
}

export const workshopPersistent = (): boolean => workshopStorage.persistent
