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

import { createCoop, type CoopLobby, type CoopSession, type DesyncReport } from '@ccllc/coop'
import { coopUrl, mintSeed } from '@ccllc/coop/determinism'
import type { Renderer, View } from '../render/renderer.js'
import {
  RULES_VERSION,
  TPS,
  buildMatch,
  describeSetup,
  drainEvents,
  fingerprint,
  isFinished,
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
  host(options: { name: string; setup: MatchSetup; private: boolean }): void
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

/** A frame this long after the last means the tab was hidden: play only the last half second of what settled. */
const BACKLOG_GAP_MS = 250
const BACKLOG_TICKS = Math.round(TPS / 2)

export function createSession(options: SessionOptions): OnlineSession {
  const { renderer, on } = options
  let sim: State | null = null
  let setup: MatchSetup | null = null
  let seat = 0
  let inMatch = false
  const heard = new Map<number, GameEvent[]>()
  const due: number[] = []
  let lastFrame = -1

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
      localInput: () => options.localInput(),
      start: (ctx) => {
        seat = ctx.seat
        setup = normalizeSetup(ctx.payload)
        sim = buildMatch(ctx.seed, setup)
        heard.clear()
        lastFrame = -1
        renderer.reset(sim)
        const opening = drainEvents(sim)
        if (opening.length > 0) heard.set(-1, opening)
        inMatch = true
        on.match(seat)
      },
      step: (inputs) => {
        const state = live()
        step(state, inputs)
        renderer.capture(state)
        const events = drainEvents(state)
        if (events.length > 0) heard.set(state.tick - 1, events)
      },
      isFinished: () => sim !== null && isFinished(sim),
      snapshot: () => snapshot(live()),
      restore: (snap) => {
        const state = live()
        restore(state, snap as Snap)
        for (const tick of heard.keys()) if (tick >= state.tick) heard.delete(tick)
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
        heard.clear()
        on.ended(reason)
      },
      desync: (tick, detail, report) => on.desync(tick, String(detail), report),
      paused: (paused) => on.paused(paused),
      interrupted: (interrupted, ms) => on.interrupted(interrupted, ms),
    },
  })

  function playSettled(now: number): void {
    const backlog = lastFrame >= 0 && now - lastFrame > BACKLOG_GAP_MS
    lastFrame = now
    const state = sim
    if (!state || heard.size === 0) return
    const settled = coop.settled
    due.length = 0
    for (const tick of heard.keys()) if (tick <= settled) due.push(tick)
    if (due.length === 0) return
    due.sort((a, b) => a - b)
    const oldest = backlog ? settled - BACKLOG_TICKS : -Infinity
    const views = options.views(seat)
    for (const tick of due) {
      const events = heard.get(tick)
      heard.delete(tick)
      if (!events || tick < oldest) continue
      renderer.handleEvents(events, state, views)
    }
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
      coop.host({ name, levelName: describeSetup(chosen), payload: chosen, seed: mintSeed(), private: isPrivate })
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
