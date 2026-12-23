# Bonestomp

A cartoon browser game. A giant foot follows your pointer and stomps by itself, and toy skeletons climb out of the graves around your little castle to smash it. Three hits and the castle falls.

Made with [three.js](https://threejs.org/). The toys, the foot and the world props are modelled in Blender, and every sound is synthesised in the browser.

## Play

- **Quickest:** run `npm run build`, then open `dist/Bonestomp.html` straight from disk. It's one self-contained file that works offline.
- **While developing:** run `npm run serve` and open http://localhost:8080. `index.html` loads three.js from a CDN through an import map, so you need to be online.

## How it plays

- Point at the skeletons. The foot stomps on its own.
- Skeletons climb out of graves in a ring around your **castle**, hand over hand. Stomp one while it climbs to whack it back into its grave (three whacks smash it).
- A skeleton that reaches the castle rears back and bashes it. Stomp it during the wind-up to stop it. Every bash costs the castle a life and it visibly breaks; after three it falls, the run is over for good: coins and the whole skill tree are reset and you start from zero at wave 1.
- Fill the **Super Stomp** meter by squashing skeletons, then left-click, right-click or press Space (tap SUPER on a phone) to unleash it.
- Every 3 waves you pick one of 3 **perk cards** for the rest of the run.
- When your foot is worn out (energy at zero), spend your coins in the **skill tree**, then carry on at the same wave. Running out of energy never hurts the castle: only skeletons that reach it do. The castle has 3 lives, shown as three small bars next to the energy bar.
- Every 5 waves you survive, you get an **upgrade break**: the skill tree opens mid-run, then you carry on with full energy and one castle life repaired.
- Random events every 25 to 40 seconds: lightning storms, meteor showers, blood moon, blizzards, coin rain, gifts, shrines and more. New: **lava geysers** (lure skeletons onto the glowing rings, keep your foot off them), **Bounty** (stomp the marked skeleton in time for big coins) and **Combo challenge** (reach a target combo within 15 seconds).
- Wave modifiers change some waves, e.g. SWARM, GIANTS, and the new SPLIT SECOND, HEATWAVE, BUDDY SYSTEM and WANTED (a bounty every few seconds).
- **Winter storm** (the Freeze bubble and the Blizzard event): a blizzard front sweeps across the map and freezes everything it passes: snowy ground and trees, the lava sea turns to ice, the lava fall freezes, skeletons get stuck in ice blocks. A few seconds later a second storm sweeps back the other way and thaws it all.
- **Conga line** (random event from wave 3): a skeleton in a party hat dances toward the castle with a line of bonelings behind it. Stomp the leader and the line scatters; squash every dancer for a big coin bonus.
- **Thunder stomps** bubble: for 7 seconds every stomp also arcs lightning to the two nearest skeletons.
- **Footprints**: every stomp leaves a soft print in the ground's own colour that fades after a few seconds. The print matches the foot's gear: bare toes, a sock, a sandal sole, sneaker tread, a lug-soled boot, or the golden boot with a star in its heel.
- **Seal a grave**: stomp an empty grave 3 times quickly and a stone lid with crossed chains and a glowing rune slams onto it. No skeleton climbs out of it for 15 seconds (at most 2 graves sealed at once).
- **Trophies** (18) are long-term goals that are never lost, not even when the castle falls; each pays a one-time coin bonus. They're shown above the skill tree, next to the **Skeleton book**, which lists every enemy you've met and how to beat it.
- Only about 1 in 10 stomps cracks fresh ground, but once a spot has cracked, every stomp on it widens the crack until it bursts open.
- **Pause** with Esc, P or the ❚❚ button; the game also pauses by itself when you switch tabs or windows.
- Castle defences: the **Archer tower** shoots the nearest skeleton (every arrow counts as a stomp), the **Catapult** lobs a boulder into the biggest crowd every 10 seconds.
- Most upgrades have 3 ranks; bars show your progress per upgrade and per category. **Bone crusher** makes every stomp do more damage to skeletons.
- Two maps: the experimental **lava** map and the **meadow** (button in the top bar).

### The skeleton crew

Wave 1 has only plain skeletons, and waves 2 to 5 each add one new kind. From wave 6 two new kinds join every wave, and the mix changes from wave to wave: plain skeletons and bonelings always come, plus that wave's new kinds and a rotating set of older ones.

| Enemy | From wave | How to beat it |
|---|---|---|
| Skeleton | 1 | Three stomps: the first knocks it back and knocks off an arm (cracked, crooked skull), the second knocks it flat, the third smashes it. Stomping one while it climbs out pops it straight out of its grave (that counts as the first hit). Bone crusher upgrade: fewer stomps. Some are big elites (one extra stomp) |
| Boneling | 2 | Tiny and comes in packs; one stomp each |
| Barrel Roller | 3 | Rolls in fast; the first stomp smashes the barrel |
| Half-Bones | 4 | One stomp snaps it in two: the legs run on and the top half crawls; squash both |
| Bone Knight | 5 | The first stomp knocks off its helmet and shield |
| Archer | 6 | Shoots arrows at your foot; keep moving |
| Stilt Bones | 6 | Tall and fast on stilts; the first stomp knocks the stilts away and it crashes down |
| Balloon Bones | 7 | Floats on 3 balloons; each stomp pops one |
| Bone Hound | 7 | Fast and zig-zags |
| Magma Bones | 8 | Glows hot on a rhythm; stomping it hot burns your foot (energy). Smash it once it has cooled to dark rock: it leaves a lava puddle that burns other skeletons walking through |
| Ghost Bones | 8 | Fades in and out; while it's see-through your foot goes right through, so stomp when it's solid |
| Pogo Bones | 9 | Only hittable when it touches the ground |
| Bomb skeleton | 9 | Blows up everything nearby when stomped |
| Shieldbeard | 10 | Its shield blocks two stomps |
| Trickster Bones | 10 | The first stomp splits it into three; only one is real, the fakes pop for nothing |
| Bone Buddies | 11 | Come in pairs on a purple tether; squash one and the other revives it after 2.5 s, unless you get both (pair bonus) |
| Shadow Bones | 11 | Dodges with a cartwheel |
| Big Bones | 12 | Takes four stomps, and bonelings burst out of the heap |
| Bone Tower | 12 | Three stacked skeletons; each stomp knocks one off |
| Digger | 13 | Can't be hit while tunnelling |
| War Drummer | 13 | Makes nearby skeletons faster |
| Cannoneer | 14 | Lobs cannonballs at your foot; leave the red ring |
| Bone Priest | 14 | Raises bonelings from the ground |
| Frost Bones | 15 | Freezes everything around it when stomped; then shatter them |
| Skull Mage | 15 | Teleports forward; stomp it while it's charging |
| Bone Rider | 16 | The first stomp knocks the rider off the hound |
| Golden skeleton | random | Three stomps; showers you with coins |
| Bone Brute, Skeleton King, Magma Titan | bosses on waves 8, 16 and 24 (and every 8th wave after): the Titan can only be hurt while it has cooled, and makes lava geysers erupt when it heats up |

## Project layout

| Path | What's in it |
|---|---|
| `index.html` | The page: HUD, title screen, skill tree, banners, CSS |
| `src/main.js` | Game loop, waves, juice (hitstop, screen shake, punch), power-ups, Super Stomp, perks |
| `src/enemies.js` | Enemy types, AI, stomp hits, loot stealing, arrows and explosions |
| `src/models/` | Procedural toy models: skeleton variants, hound, bosses, foot |
| `src/world.js`, `src/post.js` | The floating island, props, day/night, sky shader, post-processing |
| `src/sfx.js` | Synthesised sound effects and music |
| `src/tree.js` | Skill tree nodes, prices and stats |
| `src/bubble.js` | 3D pop bubbles for power-ups |
| `src/icons.js`, `src/icons3d.js` | Icons: Blender-rendered 3D icons (`blender/icons3d.py`, packed by `tools/icons3d_pack.py`) with SVG fallbacks |
| `blender/` | Python scripts that build the Blender models |
| `assets/` | Generated models (`.glb` plus `.glb.js` base64 modules), HDRI and textures; see `assets/CREDITS.md` |
| `tools/` | Build script, tests and preview pages |

## Working with Blender

Each script in `blender/` builds a model from scratch and writes a `.glb` to `assets/blender/`. Run one with Blender in the background:

```bash
blender --background --python blender/world_hoard.py
```

Then turn the `.glb` into the module the game imports (that keeps the single-file build working offline):

```bash
python3 tools/glb2js.py assets/blender/world_hoard.glb
```

The scripts were written for Blender 5.0. They also run with the `bpy` Python module.

## Tests

```bash
npm install
```

```bash
npx playwright install chromium
```

```bash
npm test
```

- `npm test` runs `tools/logic4.js`, which drives the real game in headless Chromium and checks 42 mechanics: every enemy type, stealing loot, Super Stomp, perk cards, events and power-ups.
- `npm run test:sfx` renders every sound and checks for clipping, silence and broken values.
- `tools/gshot.js` takes in-game screenshots: `node tools/gshot.js out.png 1100 760 "__game.startRun()" 2500`.

## Credits

Third-party assets (CC0 models, HDRI and textures, and the Fredoka font under the SIL Open Font License) are listed in `assets/CREDITS.md`.
