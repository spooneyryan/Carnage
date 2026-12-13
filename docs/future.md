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

1. **A stronger computer driver.** `src/bot.ts` finds gas and weapons and
   shoots, but in a long bot-against-bot match it scores rarely and often runs
   dry. It could plan a route around rock (the arena is a grid; a path search
   over passable tiles is cheap), lead its shots, and save its missiles for
   when it has a clear line.
2. **More weapons.** Ideas: a flamethrower (short cone, burns over time), mines
   that stay until driven over, a ram plate, a shield pickup, an EMP that
   stalls the other car's engine for a second. Each is a `PickupKind`, a line
   in the pickup tables in `sim.ts`, an icon in `render/art.ts`, a sound slot
   and a rules entry.
3. **Engine sound.** A continuous engine note that follows each car's speed
   and throttle. GameBase's sfx module plays one-shots; this would need a
   looping voice.
4. **Zoom and pan in a match.** The camera is fixed to the zoom chosen under
   Display. A key or the wheel to pull back for a look round, as Burrow Brawl
   has.

## Online

5. **Car art over the network.** The workshop's cars are local: the other
   player sees their own. The host's car art could travel in the payload
   (`src/sim/setup.ts`), with a size limit, so each player sees the other's
   car as its owner drew it.
6. **Player names in the match.** Names are asked for when hosting, but the
   HUD and results say "You" and "They". They could travel with the setup.

## Making things

7. **A terrain preview in the editor.** The editor draws each tile in a flat
   colour; the game paints textured ground (`render/terrain.ts`). A toggle to
   see the arena as the game draws it.
8. **Arenas sent with a match.** A saved arena already travels online with the
   host's setup. A list of arenas shared by link could become a browsable
   gallery.

## Built

Moved out of the list above when they were done.
