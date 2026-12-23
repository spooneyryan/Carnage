# Future ideas

Ideas for Carnage that are wanted but not built. Nothing here is scheduled.
When one is built, move it to "Built" at the end and record what was done.
The numbers stay as they are, gaps and all: they are how the ideas are asked
for ("do items 1, 3 and 5").

A note for whoever builds these: anything that changes how the game plays
lives in `src/sim`. It has to stay deterministic and must bump
`RULES_VERSION` (see `AGENTS.md`, "This game"). Anything that only changes
what one player sees or hears stays outside the simulation and needs no bump.

## Playing

Items 1 to 4 are built: see "Built".

## Online

Item 5 is built: see "Built".

## Making things

8. **Arenas sent with a match.** A saved arena already travels online with the
   host's setup. A list of arenas shared by link could become a browsable
   gallery.

## Ways to win

Items 9 to 13 are built: see "Built".

## Built

Moved out of the list above when they were done.

- **A fixed camera, placed by hand and saved with the rules** (2026-12-23;
  not from the list). A fourth view, after top-down, chase and cockpit: a
  3D camera that stands still. Where it stands is six rules (Rules, Fixed
  camera), so a ruleset keeps its camera and the host's is everybody's
  online; they are measured from the middle of the arena in shares of its
  longer side, so one place suits an arena of any size. "Place it in the
  arena" shows the menu's arena through the camera with the computer's cars
  at it: W A S D, E and Q, the arrows, Z and X, Shift, a drag and the wheel
  fly it, R is the game's own place, Enter keeps it, Esc does not. Two
  players on one screen share the one picture (a time trial keeps its
  halves). The simulation reads none of it, and best times are filed as
  before; `RULES_VERSION` moved to 14 because the rules table grew. Tried
  in a browser: placing, keeping, cancelling, a ruleset saved and loaded
  back, matches against the computer and for two players, the neon skin, a
  wraparound arena and a two-driver time trial. Not done: a gamepad cannot
  fly the camera, the game's own place cuts the near corners of a square or
  tall arena on a narrow screen, and from far off the cars are small (a
  tick marks each).

- **A second skin: Neon grid** (2026-12-23; not from the list). Settings,
  Display, Skin switches the whole game between Classic and a dark,
  neon-lit look: every kind of ground, the seven cars, the guns, the
  thirteen pickups, mines, barrels, crates, flags, zippers and ramps, the
  bullets, missiles, slicks and blasts, all twenty-one sounds and the
  engines, the HUD, the menus and both 3D views each have a neon
  counterpart, and cars leave a ribbon of light. Presentation only: no
  simulation change, each player online picks their own, and it can change
  mid-match. Tried in a browser from above and from the chase camera,
  switching both ways during a match, and on the menu, Settings, garage,
  editor and workshop pages; the sounds are checked by a test to render and
  not be silent, but nobody has listened to them. Not done: the editor's
  flat-colour map and ground swatches keep their own schematic colours (its
  "game's look" does follow the skin).

- **Grinding, and a close button on Rules** (2026-12-22; not from the list).
  Cars rubbing along each other make a metal-on-metal grind (filtered noise
  with a ringing squeal and a judder, pitched by how fast they slide) and
  spray sparks from the contact. It is presentation only: the renderer finds
  the contact in the state it draws, so the simulation and online play are
  unchanged. The Rules window has a × beside its title. Tried in a browser:
  two cars held side by side sliding opposite ways threw up to 138 sparks
  at once and brought the grind up; pulled apart, it stopped.

- **A Rules window, rulesets, and an end that plays on** (2026-12-22; not
  from the list). The rules left Settings for a window of their own (the
  menu's Rules link, between Workshop and Settings), which always edits
  Current; its top bar saves what it holds under a name, loads Default or a
  saved ruleset back in, and deletes one. A picker under the mode chooses
  the rules the next match is played by: Current, Default or a saved one.
  The end of a match no longer freezes it: a copy plays on behind the
  results, every car the computer's, with no targets and no clock, a second
  and a half in slow motion first; the box slams down with a flash, rays in
  the winner's colour, the title a letter at a time, a shine and confetti
  (none of the motion with reduced motion asked for). Tried in a browser:
  a ruleset saved, picked on the menu and played by (one kill to win), the
  result in red and in blue with the match running on behind at 60 ticks a
  second, Again and Menu, and deleting the ruleset the menu had picked.
  Not done: the online lobby does not show the other player which ruleset
  it is, only the host's name for it.

- **Drift hits** (2026-12-21; not from the list; RULES_VERSION 13). Sliding
  sideways into a car on another side is an attack: up to the `driftDamage`
  rule (50) off them, nothing off the drifter, in place of the ram. It is
  worth the timing (a swing that builds over the first sixth of a second of
  the slide, is full to a third, and fades to a third of full by 0.6 s)
  times the speed the car went into the drift at, full at 65% of the buggy's
  top speed. The speed going in, not the speed at contact, because a
  handbrake drift here sheds two thirds of its speed in half a second and
  would count lateness twice. Measured: a buggy at 610 px/s swung into a
  parked car takes 13 off it early in the swing and 43 at the best moment.
  Sparks off the tail mark the best moment; the hit floats "DRIFT HIT n" or
  "PERFECT DRIFT n". The computer drivers throw one when close beside a car
  they are hunting, about once a three-minute match. Tried in a browser in
  split screen: a drift into the other car took 41 off, credited to the
  drifter, with the words over both views. Not done: no meter on the HUD
  (sparks only), and drifts are short on grass, sand and ice, where the
  car is slower or never grips enough to swing.

- **Wraparound** (2026-12-19; not from the list). A rule, with a switch of
  its own in the menu's arena window: the wall round the arena comes down
  and the arena is a torus, so a car, a bullet, a missile, a blast or a tow
  line that goes off one edge comes on at the opposite one. On every arena
  and in every mode; the top-down view, both 3D views, the minimap, the
  arrows and the computer cars all take the short way.
  Then (2026-12-20): it wraps one way only if asked (side to side, or top
  to bottom, with the other two walls standing); the ground near each edge
  that wraps is on the track again past the opposite one, so a wheel over
  the edge reads what is painted there; and in 3D the shadow map is fitted
  round each view's own car and drawn for each view, so shadows have no
  edge and are right in both halves of a split screen. Tried in a browser:
  split screen at the seams in the top-down and chase views, and an online
  match in two tabs, whose cars were the same to the thousandth of a pixel
  on every tick through a crossing and a crash. Not done: the 3D picture
  ends one arena past an edge, in the haze; and an arena whose wall has
  gaps in it already keeps the rock between them, since only rings (or
  sides) that are solid from end to end are taken down.

- **Generated arenas, mirrored** (2026-12-19; not from the list). An arena
  from a seed (`src/sim/generate.ts`), painted through a mirror: turned half
  round the middle both cars have exactly the same layout. Two entries in
  the arena picker (mirrored, free-form) with a second picker for which of
  999 layouts; a Generate button in the editor that uses whichever mirror is
  on and the board's size. Every part is checked reachable by a car two
  tiles wide. Not done: a choice of size or of theme on the menu (the editor
  has the size), more than the three things in the middle, generated
  time-trial courses with gates, and a preview of the layout before it is
  chosen other than the menu's own arena window.

- **Time trials, zippers and ramps** (2026-12-19; not from the list). A
  sixth mode: a short course against the clock, alone or with every car on
  the same course to itself (its own crates and tokens, the others as
  ghosts), through gates in order, home with crates, over tokens; best
  times kept per course and rules, R to go again. Four courses in
  `src/sim/trials.ts`. Zippers throw a car along their chevrons, harder off
  the gas. Ramps are a patch of GameBase's racing track, which flies the
  car; this game adds what a car in the air is over, and the skid across a
  rock top. All three are spots in the arena format (a zipper and a ramp
  carry an `angle`) with tools in the editor, drawn in all three views.
  Not done: a ghost of your own best run to race, a medal time per course,
  a board of times online, and sound of their own (they borrow the nitro,
  grab, crash and score slots).

- **3D views** (2026-12-19; not from the list). A chase camera and a cockpit
  beside the top-down view, on the same simulation: V in a match, the View
  button on a pad, the pause screen and Settings, Display. `src/render/three/`
  in three.js, loaded the first time it is asked for: the arena as one
  shaded ground plane and a mesh of rocks, blocks and pits (`ground.ts`), the
  seven cars as models built from boxes and extruded outlines (`cars.ts`),
  one shadow map over the arena, and the 2D effects redrawn as billboards and
  decals (`scene.ts`). Left out: the attract match and the menu's preview
  stay top-down, a workshop car is its flat art on a slab, and the two halves
  of a split screen share one choice of view.

- **7, a terrain preview in the editor** (2026-12-13). "The game's look", a
  check box and V: `render/terrain.ts`'s painter, split out as
  `createGroundPainter`, paints the arena into one canvas at up to 16 pixels a
  tile, a few chunks a frame, and again only round tiles a stroke or an undo
  changes.

- **5, car art over the network** (2026-12-13). The host's car 1 rides in the
  payload as `art`, so the joiner sees the red car as the host drew it
  (`src/net/carArt.ts`, `renderer.useOnlineArt`). One way only: a join
  carries nothing but the code, so the blue car on the host's screen is still
  the host's own car 2. Sending the joiner's art back needs a message the
  relay does not have yet.

- **2, more weapons** (2026-12-13; RULES_VERSION 5). Four pickups, each a
  `PickupKind`, a line in the pickup tables, an icon, a sound slot (flame,
  mine, emp) and rules: the **flamethrower** (a gun mod: a 0.4 rad cone to
  `flameRange` round no rock, setting `car.burning`, which bites
  `flameDamage` a second in sixths, credited to `burnBy`), **mines** (a
  special: `state.mines`, armed after a second, set off only by the other car,
  ten on the ground at most), the **EMP** (a special: `car.stalled` ticks of no
  throttle and no nitro for every other car within `empRadius`, shield or not)
  and the **shield** (taken at once: `car.shield`, the respawn guard, for
  `shieldSeconds`, and it puts out a fire). The computer uses all four. The
  ram plate from the list was left out.

- **1, a stronger computer driver** (2026-12-13). `src/bot.ts` leads its shots
  (where the target will be when a bullet gets there, in the shooter's frame,
  since bullets carry its speed), holds fire without a clear line through the
  rock, keeps missiles for a clear line, shoots the crates on the other car's
  tow line, drives at a fleeing car's lead (never into rock), and uses nitro
  to chase a car running with its flag or crates. Against the old driver over
  80 matches, every mode on both arenas: 41 wins, 32 losses, 7 draws; 10–4 in
  deathmatch and 10–6 in haul, about even in collect and flag, with some 60%
  fewer bullets fired. Going after a rich rival in collect was tried and made
  it worse.

- **3, engine sound** (2026-12-13). `src/render/engine.ts`: a voice per car in
  plain Web Audio (GameBase's sfx player only plays one-shots), a sawtooth and
  a square an octave up through a low-pass, with a wobble on the volume. Speed
  sets the pitch, the throttle the brightness and volume; following
  `car.throttle` makes it cough on fumes with the sim, and a dead engine is
  silent. Other cars fade with distance. Settings, Display, Engine sound sets
  its level or turns it off. A looping voice in `@ccllc/arcade/sfx` would let
  other games have one too.

- **4, zoom and pan in a match** (2026-12-13). − and = or the wheel zoom a
  view (0.4× to 2.5× the Display zoom), 0 puts it back, Tab held shows the
  whole arena, a drag pans and the view drifts back to the car 1.5 s after
  letting go. All presentation, through GameBase's view camera; keys bound to
  driving win.
- **6, player names in the match** (2026-12-13). The relay carries only the
  host's name, and only in the lobby, so names could not simply travel with
  the setup: each player spells their own into the input bits above the
  controls, one letter a tick for the first twelve ticks of the countdown,
  and the simulation writes them onto the cars (RULES_VERSION 4). The other
  driver's name shows over their car, in the score line, on the results and
  when they leave. Both the Host and Join screens ask for it. A GameBase
  change letting `join` carry a name would make this simpler, if GameBase
  ever offers one.

- **9 to 13, the ways to win** (2026-12-13). A mode (`src/sim/modes.ts`)
  travels in `MatchSetup`; RULES_VERSION went to 2. Each mode has its own
  rules group, HUD score and goal line, arrow, editor spots and checks, and
  stand-ins on arenas without its spots; both built-in arenas have mirrored
  spots for all of them. The choices made:
  - Collect: a wreck spills half of what the car holds (a rule), tokens turn
    up at a steady rate on their spots, up to eight at once.
  - Haul: a chain of up to three crates, each slowing the car by a tenth.
    Crates take no damage: a shot or a blast cuts the line, and what is cut
    lies loose for either car. The tow line is a position-based rope in the
    sim (`stepCrate`), tested for determinism across snapshot and restore.
  - Flag: carrying slows the car by a tenth and does not stop nitro or the
    guns. Forty damage drops it; first to three.
  - Bases: parking (nearly stopped) to capture; the other side's pad goes
    grey first; two cars on a pad hold it; five pads on both built-in arenas.
  - The computer plays every mode: `objectiveFor` gives it the goal and a
    route-finder (`src/route.ts`, part of item 1) gets it round rock.
