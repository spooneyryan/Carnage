# Carnage

Two armed cars, one very large arena, and never quite enough gas. There are
no roads: just open ground, some rocks and concrete to hide behind, and a
narrow, crooked way into the middle of a hill where the best weapons turn up.
First to five wrecks wins, or whoever is ahead when six minutes run out.

Two people play it on one keyboard (split screen), one against the computer,
or two on two machines online. Built on
[GameBase](https://github.com/spooneyryan/GameBase-public), linked from a
clone of it beside this folder.

## Play

It needs Node 22.13 or later, and the .NET 10 SDK for the online server.
GameBase is not on a public package registry: clone it so that it sits at
`../GameBase/GameBase` from this folder, then build its packages once.

```bash
git clone https://github.com/spooneyryan/GameBase-public.git ../GameBase/GameBase
```

```bash
cd ../GameBase/GameBase && npm install && npm run setup:clone
```

Then, back in this folder:

```bash
npm install
```

```bash
npm run dev
```

Open the address Vite prints. The title poster comes first: press Enter, or
click it, for the menu (Esc on the menu goes back to it). On the menu
computer drivers race in the arena box; ◀ ▶ under it pick the arena, the
way to win and how many cars, and the arrow keys or the pointer pick one of:

- **Two players · one keyboard.** The screen splits down the middle, red on
  the left, blue on the right.
- **Against the computer.** You drive red.
- **Host an online game** and **Join an online game**: see below.
- **Garage**: pick your car and its paint (see below).

**2 to 6 cars.** Every car past the players is a computer car: against the
computer it is you and the rest, two players share theirs. In a deathmatch or
Collect it is every car for itself, each in its own colour. In Haul, Capture
the flag and Control the bases the cars split into red and blue teams (you
are red; with an odd number red has the extra car). Teammates' bullets, blasts
and rams pass each other by, and a team's score is its cars' added up. Online
is always one car each.

### The garage

Seven cars, and every one has the same fifteen points spread over five
ratings, 1 to 5: **speed** (top speed and pick-up), **gun** (damage a
second), **armour**, **tank** (how far a full tank goes; a can fills a smaller
share of a big one) and **handling** (grip and steering). Size comes with the
car: a big one is easier to hit and wins the shoving in a crash, a small one
is hard to hit and gets thrown about.

| Car | Speed | Gun | Armour | Tank | Handling | |
|---|---|---|---|---|---|---|
| Buggy | 3 | 3 | 3 | 3 | 3 | the all-rounder |
| Hornet | 5 | 2 | 1 | 2 | 5 | a kart: small, quick, fragile |
| Brute | 1 | 4 | 5 | 4 | 1 | an armoured truck with a **cannon**: slow, heavy shells that shove |
| Interceptor | 5 | 3 | 3 | 1 | 3 | the fastest, on a tiny tank: it lives from can to can |
| Rally | 4 | 2 | 2 | 3 | 4 | grips anything |
| Tanker | 2 | 3 | 4 | 4 | 2 | a fuel truck with a **rapid-fire** gun |
| Striker | 3 | 5 | 2 | 2 | 3 | a **minigun** on wheels |

Player 1's car is theirs in every kind of match, online too; player 2's is
for two players on one keyboard. Computer cars pick at random each match.
The ratings sit in `src/sim/cars.ts`, with what one point is worth.

Under each car is its **paint**: the team's own colour, or one of eight
schemes (Gunmetal, Arctic, Midnight, Toxic, Desert, Flamingo, Lagoon and
Rust). Paint is looks only. A painted car glows its team's colour on the
ground underneath, so red is still red, and computer cars always wear their
team's colour. Online, each player's paint travels in the countdown with
their car, so both screens show the same. The schemes are `PAINTS` in
`src/render/art.ts`.

Five arenas come with the game:

- **The Quarry.** Open dirt, a car park, dunes, and a crooked way into the hill.
- **Frozen Lake.** A sheet of ice, a ring road, and one causeway to the island.
- **The Docks.** Tarmac quays with dock basins to fall into, a container yard,
  and a warehouse with the shrine round the back of an inner wall.
- **Red Canyon.** Rock mesas, dry washes, cracks in the ground, and a slot that
  doubles back into the middle mesa.
- **The Speedway.** A walled oval with gravel at the ends, a pit lane, and the
  shrine in the race control tower in the infield.

The last three are twins of themselves turned half round, so neither car's
side is the better one.

After them in the arena picker are two **generated** arenas, made by the
dice:

- **Generated, mirrored.** The whole arena is its own twin turned half round
  the middle, so both cars have exactly the same layout: the same turns to
  the same things at the same distances, from either start.
- **Generated, free-form.** No mirror, and no promise of a fair side.

While one of them is chosen, a second picker under the arena's steps through
a thousand layouts, each with a number and a name ("417 · Rusty Flats"). The
number is the arena: it brings the same one back next time, and on anybody
else's machine. A generated arena has fields of other ground, mud, oil, pits,
boulders and walls, a road from each start to the middle, a hill, a plaza or
a frozen pond in the middle with the shrine in it, and a jump or two (a
zipper, a ramp, and a pit or a wall to clear). Every part of it can be driven
to: what a car could not reach is filled with rock. It plays every mode,
online too, where the host's arena is sent like any other.

### Wraparound

The switch in the corner of the arena's picture on the menu (**Wraparound:
off / both ways / side to side / top to bottom**; each click is the next)
takes down the wall round the arena. Drive off one edge and you come on at
the opposite one, as fast and facing the same way, and so does everything
else: bullets, missiles, a blast, the crates on your tow line. Side to side,
only the left and right walls come down and the top and bottom stand; top
to bottom, the other way round. Rock that is not part of the outer wall
stays where it is, and is met from the other side too.

It works on every arena, built-in, generated and your own, in every mode
and in all three views. The nearest way to something may be across an edge:
the arrows, the minimap and the computer cars all go by the short way. It is
one of the rules (**Rules**, under Match), so it is remembered, and
online everyone plays by the host's.

### Ways to win

Pick a mode beside the arena. Wrecking the other car matters in all of them:
a wrecked car drops what it carries and sits out the respawn wait. When the
clock runs out the higher score wins, and a tie plays on to the next point.
Every mode's numbers are in **Rules**.

- **Deathmatch.** First to five kills.
- **Collect.** Gold tokens turn up on their own spots (or, on an arena
  without any, on the weapon and gas spots). First to ten wins. A wrecked
  car spills half of what it holds where it died, for either car to take.
- **Haul it home.** Drive over a crate to hitch it on a tow line, up to three
  in a chain, each one slowing the car a little. Drag them into your own base
  (the ring in your colour) to score; first to six. Shooting a line, or a
  blast near it, cuts that crate and everything behind it loose.
- **Capture the flag.** Take their flag to your base while yours is at home;
  first to three. Carrying it slows you. Forty damage or a wreck drops it;
  touching your own dropped flag sends it home, and it goes home on its own
  after fifteen seconds.
- **Control the bases.** Park on a pad for three seconds to turn it your
  colour (the other car's goes grey first). Every pad you hold scores a
  point a second; first to 150. Two cars on one pad hold it as it is.
- **Time trial.** A short course against the clock, with no shooting in it
  and no gas to run out of. See below.

### Time trials

Pick **Time trial** and the arena picker lists the courses first: **The
Slalom** (six walls to weave through, a gate in every gap), **The Leap** (two
jumps, over a pit and over a wall), **The Crate Run** (two crates to tow
home) and **The Ice Sweep** (eight tokens round a frozen pond). A course asks
for some of three things, and a car is home when it has done them all:

- **gates**, driven through in order: the next one is bright and numbered,
  and the last is the finish;
- **crates**, hitched and towed to the base marked HOME;
- **tokens**, driven over.

Every car starts on the same spot with the same course to itself: its own
crates, its own tokens. The other cars are ghosts, seen and driven through.
Set the cars to **Just you** and the first choice on the menu becomes **Solo
run**; with more, the rest are computer drivers; **Two players** share the
screen; online it is the two of you. The fastest car home wins, and the
others get fifteen seconds after it. Two minutes is the limit (**Rules**,
Time trial).

The time runs from GO, to the hundredth. Your best on each course, by the
rules it was driven under, is kept on this machine and shown on the menu
and at the finish. **R** starts the run again at once, in the middle of one
or after it. A car that goes down a pit is back on the last gate it passed
within a second, and the clock does not stop for it.

Any arena can be run as a trial. One made for a fight has no course on it,
so the trial there is two crates to bring home.

The HUD says what to do next, and an arrow at the edge of the screen points
at it with how far it is.

### Driving

Each car is 68 pixels long and an arena is thousands of pixels across (the
Quarry is 6400 by 4400), so the camera follows your car and leans ahead of
it. An arrow at the edge of the screen points at the other car and says how
far away it is; the minimap in the corner shows the whole arena.

The ground matters: tarmac grips, grass and sand drag, ice slides, mud bogs
you down, an oil spill spins you round, and a pit wrecks you. Rock and
concrete are solid.

**Gas.** The tank empties while you hold the throttle, and slowly while you
idle. At a quarter of a tank you are warned, and an arrow points to the
nearest can. Empty, the car runs on fumes for eight seconds of throttle: the
engine coughs, backfires and cuts out, weaker as the fumes run down, and then
it dies and you can only coast and steer. Gas cans turn up all over the
arena; drive over one to top up. A wrecked car comes back three seconds later
with a part-full tank.

### Weapons

Every car has a machine gun that fires straight ahead, for ever. Everything
else is a pickup that turns up on the arena's weapon spots, and now and then
anywhere at all:

| Pickup | |
|---|---|
| Spread shot | the gun fires five ways, for twelve seconds |
| Reverse shot | the gun fires forwards and backwards, for twelve seconds |
| Flamethrower | the gun becomes a short cone of fire, for twelve seconds; whatever it touches burns on for a second and a half |
| Oil slick | three slicks to drop behind you; a car that drives into one spins |
| Bomb | two bombs to drop behind you; each goes off when the other car comes near, or after four seconds |
| Mines | three mines to drop behind you; each arms after a second and waits, for ever, until the other car drives over it |
| Missile | two missiles that steer themselves at the other car |
| Nitro | three bursts of speed |
| EMP | one pulse that kills the engine of the other car, if it is within reach, for a second and a half |
| Shield | nothing hurts you for five seconds, and it puts out a fire |
| Repair | mends 40 armour |
| Gas | 45% of a tank |

Oil, bombs, mines, missiles, nitro and the EMP are the **special**: one kind at a time, used
with its own key. Picking up the same kind again adds charges; a different
kind replaces it. A pickup you have no use for (gas with a full tank) stays
where it is for the other car.

**Shrines** are the rich spots, at the end of the narrow way into the hill.
They hold missiles, bombs, the spread shot, the flamethrower and shields more often than anywhere else,
and fill again after they are emptied.

Ramming hurts too, both ways, in proportion to how hard you hit. Two cars
rubbing along each other grind, metal on metal, and throw sparks, louder and
thicker the faster they slide past; it is only noise and light, and costs
neither car anything.

**Drift hits.** Throw the car into a slide (the handbrake, turning, at
speed) and swing its tail into the other car, and that is an attack of its
own: it takes up to 50 armour off them and nothing off you. How much depends
on two things. The first is when in the drift you connect: a drift lasts a
quarter to half a second, and the best moment is from about a sixth to a
third of a second in. Before that the swing is still building, and after it
the hit fades. The second is how fast you were going into the drift.
Sparks fly off your tail while the moment is right, and the hit says
**PERFECT DRIFT** when you caught it there. A drift hits once; a car knocked
sideways by a crash is not drifting. The number is in **Rules**,
Weapons, "Drift hit"; 0 turns it off and a slide in is only a ram
again. The computer drivers throw one now and then when they are close
beside you.

**Explosive barrels** stand about every arena, red drums with a hazard flame
on the lid. Shoot one (three machine-gun rounds, or a single cannon shell)
and it goes up, hurting every car within 170 pixels: 50 at the middle,
falling to nothing at the edge. Ram one hard, burn it with the flamethrower
or catch it in another blast and it catches, burns for a moment, and goes up
too, so a row of barrels goes off one after another. Whoever sets a barrel
off owns its blast: they get the kill, and like any blast of their own it
hurts them at half. A barrel stands like rock until then (nudge one and you
bounce off), and comes back 25 seconds after it blows. Every number is in
**Rules**, Barrels. The computer drivers steer round them, and
shoot one when you are parked beside it.

### Zippers and ramps

A **zipper** is a pad of yellow chevrons. Drive over it and it throws the
car the way they point, and the engine pulls harder for a second or so
after. **Lift off the accelerator as you cross it** and it is worth a good
half more: a bigger kick and a longer burn ("PERFECT ZIP!"). It works from
any side, so one met sideways shoves you sideways. The kick is in **Rules**,
Cars.

A **ramp** throws a car into the air, if it is driven up the way its arrow
points and fast enough to matter: the faster, the higher and further. In the
air a car goes over rock, concrete, pits, oil, mines, barrels, bullets and
the cars on the ground, and cannot steer, brake or be shot. A jump that is
too low meets the wall's face as usual. Come down on top of rock and the car
skids across it and drops off the far side. A good jump clears a wall a few
tiles past the ramp, or a pit five tiles wide; a zipper before the ramp is
how to get one.

### Keys

| | One player | Left car | Right car |
|---|---|---|---|
| throttle | ↑ or W | W | ↑ |
| brake, reverse | ↓ or S | S | ↓ |
| steer | ← → or A D | A D | ← → |
| fire the gun | Space or J | F | / or Numpad 0 |
| use the special | Left Shift or K | G | . or Numpad . |
| handbrake | Left Ctrl or L | Left Shift | Right Shift |

Any of them can be changed under **Settings, Controls**. A gamepad works too:
the right trigger (or A) drives, the left trigger brakes, the left stick or
the d-pad steers, X or the right bumper fires, Y or the left bumper uses the
special, and B is the handbrake. Start pauses, and View changes the view.

The first pad picked up is player 1 (red) and the next player 2, and each
keeps its player from match to match, through being unplugged and back. A
message says which player a pad is when it connects.

The pad works the screens as well: the d-pad or left stick moves, A presses,
B goes back, and left and right change a slider or the ◀ ▶ pickers.

| Key | Does |
|---|---|
| Esc | pause |
| M | mute |
| F2 | frame rate counter (remembered) |
| F3 | network stats, online |
| F11, or the corner button | full screen |
| V | change the view: top-down, chase camera, cockpit, fixed camera (remembered) |
| R | in a time trial on this machine: start the run again |
| − and = (or the mouse wheel) | zoom the view out and in, during a match |
| 0 | put the view back on the car, at the Display zoom |
| Tab, held | see the whole arena |
| drag the view | look round; it drifts back to the car a moment after letting go |

The zoom keys, V and Tab give way to any key bound to driving under **Settings,
Controls**, and the zoom lasts until the match ends.

### Four ways to see it

The same match can be watched from above, as a flat map, or in 3D: from a
**chase camera** behind your car, from the **cockpit**, or from a **fixed
camera** that stands still and watches the arena. V steps through
them in a match, as does the View button on a gamepad, the button on the
pause screen, and **Settings, Display**. Nothing about the match changes with
the view: it is the same simulation drawn another way, so each player online
picks their own, and in split screen both halves follow the one choice.

In 3D the rocks stand up as hills, concrete as blocks and pits as holes, the
minimap shows which way you face, and an arrow at the edge of the view points
at each car you cannot see. Drag to look round the car, and zoom moves the
chase camera in and out. Holding Tab still shows the whole arena from above.
The 3D views need WebGL 2 and load their part of the game the first time they
are used; **Shadows in the 3D views** under Display turns the shadows off on a
machine that struggles with them.

The **fixed camera** follows nobody, so two players on one screen share its
one picture instead of half each (a time trial keeps its halves: each driver
has gates of their own to see). A tick marks every car, and yours is named.
− and = lengthen and shorten its lens.

Where it stands is yours to choose, and is **saved with the rules**.
**Rules**, Fixed camera, **Place it in the arena** puts you in the arena the
menu has chosen, looking through the camera, with the computer's cars at it:

| Key | Does |
| --- | --- |
| W A S D | move over the arena, level, whichever way the camera is tilted |
| E, Q | up, down |
| ← → | turn |
| ↑ ↓ | tilt up, down |
| Z, X | a longer lens, a wider one (the mouse wheel too) |
| Shift, held | faster |
| a drag | look round |
| R | back to the game's own place |
| Enter | keep it there |
| Esc | leave it where it was |

Kept, it is the Current rules' camera; save the rules under a name and that
ruleset has it. Its six numbers are in the window too, for a nudge. The
place is measured from the middle of the arena in shares of its longer side,
so it is the same view on an arena of any size. Online, the host's camera is
everybody's fixed camera, like the rest of the host's rules; whether to look
through it is still each player's own choice.

### Two skins

The game has two looks, picked under **Settings, Display, Skin**:

- **Classic**: the dusty arena, as it has always been.
- **Neon grid**: the same arena at night, drawn in light. The ground is a
  dark grid and each kind keeps its own colour of line (cyan road, green
  grass, amber sand, pale ice, purple mud, a pit edged in red), rock and
  concrete are dark blocks with lit edges, and the cars are black hulls
  outlined in their side's colour that leave a ribbon of light behind them.
  Guns fire bolts of light, pickups are icons in hexagons, a barrel is a
  reactor cell and a crate a data cube, explosions run from white through
  cyan to magenta, and every sound has a synth counterpart, down to the
  engines, which whine like electric motors. The menus, the HUD and both 3D
  views change with it.

A skin changes nothing about the match: every kind of ground, car, weapon
and pickup is the same thing doing the same job, so each player online picks
their own, and it can be changed in the middle of a match. Art, sounds and
effects you made in the workshop are yours in either skin, and a paint job
from the garage keeps its colours.

### Rules and rulesets

**Rules**, on the menu between Workshop and Settings, is a window of its
own: nearly every number the game plays by, from the wrecks to win, the
time limit and armour to how fast the tank empties, the cars' top speed (up
to 3×; the extra pays off on tarmac, since grass and dirt hold every car back), how often gas and weapons
turn up, and each weapon's damage, charges and duration, and where the fixed
camera stands. A rule that differs
from the game's own has a dot by it. Online, the host's rules are the ones
played.

The × at the top, Done at the bottom, or Escape closes it.

What the window holds is **Current**. Save it under a name and it is a
**ruleset**; load one (or the game's own) back into the window, or delete
one, from the bar at the top. On the menu, the picker under the mode says
which rules the next match is played by: **Current**, **Default** (the
game's own, whatever the window holds) or any saved ruleset. Changing a rule
in the window, or clicking the wraparound switch, puts the picker on Current.

### When a match ends

It does not stop. The winning moment plays on in slow motion, and then the
result slams down over the arena, with the winner's colour in rays behind
it, a flash and confetti, while the match carries on behind it with every
car in the computer's hands and nothing left to win. That is only on your
screen: the result is the match as it finished, and a rematch starts clean.

### Settings

**Controls**: click a key to change it. **Display**:
the skin (Classic or Neon grid), volume, the engine sound's level (or off), the view (top-down, chase camera, cockpit or fixed camera) and its shadows, camera zoom, screen shake, the minimap, a frame rate cap (60, 90 or
120 a second) and your name online. All of it is kept in the browser.

## Make it your own

### The arena editor

**Arena editor** on the menu. Paint the ground a tile at a time (a tile is
40 pixels) with a brush, lines, rectangles, ellipses and a fill, in any of the
ten kinds of ground including rock, concrete and pits. Place the two cars'
starts (drag to aim them), the weapon spots, the gas spots and the shrines,
and the spots the other ways to win use: tokens, crates, the red and blue
bases, and control pads. **Barrels** (K) go anywhere, with a ring for
their blast. **Zippers** (Z) and **ramps** (J) are placed with a click and
aimed with a drag, in fifteen-degree steps. **Trial gates** (O) make an arena
a time-trial course: they are driven through in the order they are laid, each
wears its number, and the last is the finish. Crate and token spots on a
course are part of it too, and Test drive on an arena with gates runs it as a
trial, alone. An arena without them still plays every mode, with
stand-ins (tokens on the weapon and gas spots, bases at the starts, pads at
the shrines and the middle).
A mirror (left to right, top to bottom, four ways or turned half round) gives
everything a twin, for a fair arena. **Generate an arena** fills the board
with a whole new one from the dice, the size it is now and twinned by
whichever mirror is on (none, and it is free-form): a start to repaint, one
undo step, and another press is another arena. Undo and redo; resize up to
300 by 300 tiles. **The game's look** (or V) shows the ground as the game paints it,
shadows, bevels and texture, instead of a flat colour a tile.

The checks down the right say what would go wrong before you drive it: a car
starting on rock, the two cars walled off from each other, a shrine nobody
can reach, more patches of ground than the cars can feel, bases that overlap
or sit unevenly far from their cars, an even number of pads. Click one to see
where. **Test drive** drops you straight into a match on it against the
computer, and Esc then **Back to the editor** brings you back where you were.

**Save** keeps an arena in this browser by name (up to 60), and it appears in
the menu's arena list. **Open** lists them to open, rename, copy and delete
(with undo). **Download** and **Import** move one between browsers as a file;
**Copy share link** puts the whole arena in a link. Start from blank or from
any built-in arena. Unsaved work survives a closed tab.

### The workshop

**Workshop** on the menu, for how the game looks and sounds:

- **Cars.** Art for car 1 and car 2, drawn nose to the right, in GameBase's
  sprite editors: pixel art, or a full-resolution picture (start by painting
  over the built-in buggy), or import a png, jpg, gif or webp. Painted art
  covers whichever car that side drives, stretched to its length.
- **Pickups.** An icon for each pickup.
- **Sounds.** Every sound in the game, in GameBase's sound designer.
- **Explosions.** The four explosions, in GameBase's explosion designer.

All of it is kept in this browser. Online, the one thing that travels is the
host's car 1: it goes with the match, so the player who joins sees the red
car as the host drew it (art over 200 KB is left out, with a warning, and
they see the buggy). Everything else, the blue car included, each player
sees from their own workshop. **Download all** and
**Import** move a workshop between browsers.

## Play online

Online play needs the relay, a small .NET server that pairs two players and
passes their inputs back and forth. It never runs the game: each browser runs
the whole simulation and only the keys pressed cross the wire, so the two
machines agree because they compute the same thing. A guess about the other
player's keys that turns out wrong is rewound and replayed invisibly
(rollback).

**On one machine, to try it**, two browser windows side by side:

```bash
npm run build
```

```bash
npm run serve
```

Open <http://localhost:2276> twice. In one choose **Host an online game**, in
the other **Join an online game**. The joiner plays on the host's arena by the
host's rules. (`npm run dev` works too while the relay is running: Vite passes
the WebSocket through to it.)

**On your home network**, the same with the server listening beyond this
machine:

```bash
npm run serve:lan
```

The other player opens `http://<this machine's address>:2276`. Windows asks
once whether to let the server through the firewall; allow it on private
networks.

**Over the internet**, the relay has to run somewhere both players can reach.
The game finds the relay beside the page it was served from, so whoever hosts
the page hosts the relay too.

A **private** game stays out of the public list and gives a four-letter code
to read out; the other player types it into **Join**.

Both players type a **name** (up to twelve characters) on the Host or Join
screen. It shows over their car, in the score and on the results for the other
player. The relay only carries the host's name, so each game spells its own
name into the first ticks of the countdown, a letter a tick in the input,
and the match keeps what arrives: both machines always agree on it.

## Where it is published

**Play it at <https://carnage.azurewebsites.net/>.** The source is at
<https://github.com/spooneyryan/Carnage>.

An Azure App Service, `carnage` in `max12charact_group`, on the
`max12charact-servplan` B1 plan the other .NET games share: Linux,
`DOTNETCORE|10.0`, HTTPS only, WebSockets and Always On switched on (the
relay keeps matches in memory, so an app that unloads when idle would drop
them), started with `dotnet Host.dll`. `/health/relay` shows the relay's
counters, and its log is on (`az webapp log tail -g max12charact_group -n
carnage`).

There is no pipeline, because the build needs the GameBase clone beside this
folder. To publish again, from this folder:

1. `npm run build` and `npm test`.
2. `dotnet publish host -c Release -o <payload folder>`. The build put the
   game in `host/wwwroot`, so it rides along.
3. Zip the *contents* of that folder with forward-slash paths (Linux reads
   the zip): `tar.exe -a -cf payload.zip -C <payload folder> *` with the
   `tar.exe` from `System32`, not GNU tar.
4. `az webapp deploy -g max12charact_group -n carnage --type zip
   --src-path payload.zip --clean true --restart true`.
5. Check <https://carnage.azurewebsites.net/health/relay> answers.

Players on an older tab must reload after a deploy that moves
`RULES_VERSION`, or the two builds will not pair.

## How it is built

| | |
|---|---|
| `src/sim/` | the simulation: arena, cars, fuel, weapons, pickups, wrecks and the clock. Deterministic (no clock, no `Math.random`, no `Math.sin`), so both machines compute the same match from the same seed and inputs. The cars are GameBase's racing rig, driving on the arena turned into a racing track's ground |
| `src/sim/rules.ts` | every setting, with its range and default; the Rules page is built from it |
| `src/sim/arena.ts`, `src/sim/arenas.ts` | the arena format and the five built-in arenas |
| `src/sim/trials.ts` | the time-trial courses, painted from code like the arenas |
| `src/sim/generate.ts`, `src/sim/mirror.ts` | the arena generator (an arena from a seed, twinned by a mirror) and the mirrors it and the editor share |
| `src/bot.ts` | the computer driver |
| `src/render/` | everything you see and hear. Reads the simulation, never changes it |
| `src/render/three/` | the 3D views, in [three.js](https://threejs.org), on GameBase's `@ccllc/arcade/view3d`: the arena stood up into a mesh, the seven cars as models, and the two cameras. Loaded only when a 3D view is first asked for |
| `src/menu.css`, `src/art/` | the title poster and the paper menu, cut from the painting in `art/title-and-menu.webp` |
| `src/net/session.ts` | GameBase's co-op session with rollback |
| `src/editor/` | the arena editor (`editor/index.html`) |
| `src/workshop/` | the workshop (`workshop/index.html`) |
| `src/store.ts` | what is kept between visits: arenas, the workshop, settings, keys |
| `host/` | the relay server, compiled from the GameBase clone |
| `tests/` | the simulation against itself, the editor's arithmetic, the 3D view's mesh and cameras, and two players over simulated bad links |
| `demos/` | the GameBase feature demos this project started with, still runnable |

## Commands

| | |
|---|---|
| `npm run dev` | the game, with hot reload |
| `npm test` | the simulation, editor and two-player network tests |
| `npm run build` | typecheck and build into `host/wwwroot` |
| `npm run serve` | the built game and the relay on <http://localhost:2276> |
| `npm run serve:lan` | the same, reachable from other machines on your network |
