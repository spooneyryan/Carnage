// THE ONLINE MATCH: GameBase's lockstep session, with rollback, around the
// simulation.
//
// The session owns the clock while it runs. It steps the simulation through
// the hooks below — on a guess of the other player's input, and again when
// the truth disagrees — so everything here has to be safe to run twice for
// one tick. The simulation is built for that; what it REPORTS is not, and
// that is most of this file: events wait until their tick has `settled`
// (will never be simulated again), and only then reach the renderer, once.
// A bang heard on a guessed tick is then never heard twice, nor at all when
// the correction says it did not happen. (GameBase docs/INTEGRATION.md,
// "Sounds and effects wait for `settled`".)
//
// Scores and who won are read from the state, never from events, so the
// backlog rule below can drop a bang but never a fact.

import { createCoop, createSettledEvents, type CoopLobby, type CoopSession, type DesyncReport } from '@ccllc/coop'
import { coopUrl, mintSeed } from '@ccllc/coop/determinism'
import type { SpriteAsset } from '@ccllc/arcade/sprite'
import type { Renderer, View } from '../render/renderer.js'
import { artReceived, artToSend } from './carArt.js'
import {
  RULES_VERSION,
  TPS,
  buildMatch,
  cleanName,
  describeSetup,
  drainEvents,
  fingerprint,
  isFinished,
  modelBits,
  paintBits,
  nameBits,
  normalizeSetup,
  restore,
  snapshot,
  step,
  type GameEvent,
  type Input,
  type MatchSetup,
  type Snap,
  type State,
} from '../sim/index.js'

export type StatusKind = 'info' | 'error' | 'mismatch'
export type EndReason = 'peer-gone' | 'no-connection' | 'left'

export interface SessionEvents {
  status(text: string, kind: StatusKind): void
  lobbies(joinable: readonly CoopLobby[], others: number): void
  /** A match was built, the first or a rematch; `sim` is already it. */
  match(seat: number): void
  ended(reason: EndReason): void
  desync(tick: number, detail: string, report: DesyncReport): void
  paused(paused: boolean): void
  interrupted(interrupted: boolean, ms: number): void
}

export interface SessionOptions {
  renderer: Renderer
  localInput(): Input
  /** This player's name, spelled into the first ticks of each match (see sim/input.ts). */
  name(): string
  /** This player's car model, sent the tick after the name. */
  model(): number
  /** And their paint job, the tick after that. */
  paint(): number
  /** The host's own car art (car 1), sent to the joiner with the match; null for the buggy. */
  carArt(): SpriteAsset | null
  views(seat: number): View[]
  on: SessionEvents
}

export interface OnlineSession {
  readonly coop: CoopSession
  readonly sim: State | null
  readonly setup: MatchSetup | null
  readonly seat: number
  readonly running: boolean
  readonly alpha: number
  readonly paused: boolean
  /** Hosts a match; says whether the car art had to be left out for its size. */
  host(options: { name: string; setup: MatchSetup; private: boolean }): { artLeftOut: boolean }
  list(): void
  join(id: string): void
  joinByCode(code: string): void
  cancel(): void
  rematch(): void
  leave(): void
  setPaused(paused: boolean): void
  frame(now: number): void
  dispose(): void
}

export function createSession(options: SessionOptions): OnlineSession {
  const { renderer, on } = options
  let sim: State | null = null
  let setup: MatchSetup | null = null
  let seat = 0
  let inMatch = false
  /** Events by tick until settled; after a hidden tab, only the last half second of them plays. */
  const heard = createSettledEvents<GameEvent>({ tps: TPS })

  const live = (): State => {
    if (!sim) throw new Error('Carnage: the session stepped before a match was built.')
    return sim
  }

  const coop = createCoop<Input>({
    // Relative to the page, so the game also works under a virtual directory.
    url: coopUrl('ws/mp'),
    // Two builds pair only if this matches exactly; RULES_VERSION moves whenever the simulation does.
    token: `carnage-r${RULES_VERSION}`,
    tps: TPS,
    hooks: {
      localInput: (tick) => options.localInput() + nameBits(cleanName(options.name()), tick) + modelBits(options.model(), tick) + paintBits(options.paint(), tick),
      start: (ctx) => {
        seat = ctx.seat
        // Online is one car a machine, whatever the host's menu says.
        // Each machine sends its own car in the countdown; until then, both are buggies.
        setup = { ...normalizeSetup(ctx.payload), cars: 2, models: [], paints: [] }
        sim = buildMatch(ctx.seed, setup)
        heard.clear()
        renderer.reset(sim)
        // The joiner draws the host's car as the host drew it; the host has nothing of the joiner's.
        renderer.useOnlineArt(seat === 1 ? [artReceived(ctx.payload)] : [])
        const opening = drainEvents(sim)
        heard.file(-1, opening)
        inMatch = true
        on.match(seat)
      },
      step: (inputs) => {
        const state = live()
        step(state, inputs)
        renderer.capture(state)
        heard.file(state.tick - 1, drainEvents(state))
      },
      isFinished: () => sim !== null && isFinished(sim),
      snapshot: () => snapshot(live()),
      restore: (snap) => {
        const state = live()
        restore(state, snap as Snap)
        heard.undo(state.tick)
      },
      fingerprint: () => fingerprint(live()),
    },
    on: {
      status: (text, kind) => on.status(text, kind),
      lobbies: (list) => {
        const joinable = list.filter((lobby) => lobby.joinable)
        on.lobbies(joinable, list.length - joinable.length)
      },
      ended: (reason) => {
        inMatch = false
        renderer.useOnlineArt([])
        heard.clear()
        on.ended(reason)
      },
      desync: (tick, detail, report) => on.desync(tick, String(detail), report),
      paused: (paused) => on.paused(paused),
      interrupted: (interrupted, ms) => on.interrupted(interrupted, ms),
    },
  })

  function playSettled(now: number): void {
    const state = sim
    if (!state) return
    const views = options.views(seat)
    heard.drain(coop.settled, (events) => renderer.handleEvents(events, state, views), now)
  }

  return {
    coop,
    get sim() { return sim },
    get setup() { return setup },
    get seat() { return seat },
    get running() { return coop.running },
    get alpha() { return coop.alpha },
    get paused() { return coop.paused },
    host({ name, setup: chosen, private: isPrivate }) {
      const { art, tooBig } = artToSend(options.carArt())
      coop.host({ name, levelName: describeSetup(chosen), payload: art ? { ...chosen, cars: 2, art } : { ...chosen, cars: 2 }, seed: mintSeed(), private: isPrivate })
      return { artLeftOut: tooBig }
    },
    list: () => coop.list(),
    join: (id) => coop.join(id),
    joinByCode: (code) => coop.joinByCode(code),
    cancel() {
      if (coop.hostedLobbyId) coop.cancel()
      else coop.leave()
    },
    rematch: () => coop.rematch(),
    leave: () => coop.leave(),
    setPaused: (paused) => coop.setPaused(paused),
    frame(now) {
      if (!coop.running) return
      coop.pump(now)
      if (inMatch) playSettled(now)
    },
    dispose() {
      coop.dispose()
      heard.clear()
      sim = null
      setup = null
    },
  }
}
