# Bonestomp

A cartoon browser game. A giant foot follows your pointer and stomps by itself, and toy skeletons climb out of the graves around your little castle to smash it. Skeletons that reach the castle chip away its HP; when it runs out, the castle falls.

Made with [three.js](https://threejs.org/). The toys, the foot and the world props are modelled in Blender, and every sound is synthesised in the browser.

## Play

- **Quickest:** run `npm run build`, then open `dist/Bonestomp.html` straight from disk. It's one self-contained file that works offline.
- **While developing:** run `npm run serve` and open http://localhost:8080. `index.html` loads three.js from a CDN through an import map, so you need to be online.

## How it plays

- Point at the skeletons. The foot stomps on its own.
- Skeletons climb out of graves in a ring around your **castle**, hand over hand. Stomp one while it climbs to whack it back into its grave (three whacks smash it).
- A skeleton that reaches the castle rears back and bashes it. Stomp it during the wind-up to stop it (tiny skeletons wind up longest). The castle has an **HP bar** (100 HP, +35 per Stone walls rank): tiny skeletons do about 3 damage, normal ones 6, big ones and bosses much more. The castle shows 6 damage stages (crooked roofs, a roof blown off, smoke, flames, wrecked, ablaze). At 0 HP it falls and the run is over for good: coins and upgrades are gone and you start again at wave 1.
- Fill the **Super Stomp** meter by squashing skeletons, then left-click, right-click or press Space (tap SUPER on a phone) to unleash it.
- Every 3 waves you pick one of 3 **perk cards** for the rest of the run.
- When your foot is worn out (energy at zero), spend your coins in the **skill tree**, then carry on at the same wave. Running out of energy never hurts the castle: only skeletons that reach it do. The castle keeps the HP it has left.
- Every 5 waves you survive, you get an **upgrade break**: the skill tree opens mid-run, then you carry on with full energy. The castle is never repaired: guard its HP.
- Random events every 25 to 40 seconds: lightning storms, meteor showers, blood moon, blizzards, coin rain, gifts, shrines and more. New: **lava geysers** (lure skeletons onto the glowing rings, keep your foot off them), **Bounty** (stomp the marked skeleton in time for big coins) and **Combo challenge** (reach a target combo within 15 seconds).
- Wave modifiers change some waves, e.g. SWARM, GIANTS, and the new SPLIT SECOND, HEATWAVE, BUDDY SYSTEM and WANTED (a bounty every few seconds).
- **Winter storm** (the Freeze bubble and the Blizzard event): a blizzard front sweeps across the map and freezes everything it passes: snowy ground and trees, the lava sea turns to ice, the lava fall freezes, skeletons get stuck in ice blocks. A few seconds later a second storm sweeps back the other way and thaws it all.
- **Conga line** (random event from wave 3): a skeleton in a party hat dances toward the castle with a line of bonelings behind it. Stomp the leader and the line scatters; squash every dancer for a big coin bonus.
- **Thunder stomps** bubble: for 7 seconds every stomp also arcs lightning to the two nearest skeletons.
- **Footprints**: every stomp leaves a soft print in the ground's own colour that fades after a few seconds. The print matches the foot's gear: bare toes, a sock, a sandal sole, sneaker tread, a lug-soled boot, or the golden boot with a star in its heel.
- **Seal a grave**: stomp an empty grave 3 times quickly and a stone lid with crossed chains and a glowing rune slams onto it. No skeleton climbs out of it for 15 seconds (at most 2 graves sealed at once).
- **X-ray outlines**: a skeleton hidden behind the castle shows through it as a white outline, so you always know someone is there.
- **Perk cards** react like real cards: they tilt toward the cursor, swing with the mouse's speed, pop and wiggle when you move onto one, and glow with an outline.
- **Trophies** (18) are long-term goals that are never lost, not even when the castle falls; each pays a one-time coin bonus. They're shown above the skill tree, next to the **Skeleton book**, which lists every enemy you've met and how to beat it.
- Only about 1 in 20 stomps cracks fresh ground, but once a spot has cracked, every stomp on it widens the crack until it bursts open.
- **Pause** with Esc, P or the ❚❚ button; the game also pauses by itself when you switch tabs or windows.
- Castle defences: the **Archer tower** shoots the nearest skeleton (every arrow counts as a stomp), the **Catapult** lobs a boulder into the biggest crowd every 10 seconds.
- Most upgrades have 3 ranks; bars show your progress per upgrade and per category. **Bone crusher** makes every stomp do more damage to skeletons.
- Two maps: the experimental **lava** map and the **meadow** (button in the top bar).
- **The island flips**: every 10 waves (11, 21, 31…) the whole island spins over and lands on the other map, and a **twist** starts: a **meteor shower** (keep out of the red circles; meteors squash skeletons too), a **gale** that pushes skeletons sideways, or **tremors** that throw every skeleton back.
- **Boss Rush** (once you have reached wave 12; button next to "Stomp again"): round after round of boss fights with a few minions, a card pick after each round. Losing here costs nothing.
- **Versus (beta)**: play a friend online. One of you hosts and gets an invite code, the other pastes it and sends a reply code back (any chat works). Stomping earns **Bone Mail**; spend it with keys 1 to 5 to send skeletons over to your friend. Your Super Stomp shakes their ground. The first castle to fall, or foot to give out, loses; nobody's save is touched. The two browsers talk directly (WebRTC), using a public STUN server to find each other; some school or office networks block this.
- The mouse pointer is hidden during a run: the foot is your pointer.
- The **skill tree** has 101 upgrades: every branch grows on above the old top, with counters for the new skeletons, a dust devil, a beacon on the castle, Crystal and Cosmic soles and more.

### The skeleton crew

Wave 1 has only plain skeletons. After that a new kind joins every 2nd wave (waves 2 to 10), then every 3rd wave (up to 25), every 4th (up to 45) and every 5th wave after that. From wave 6 the mix also changes from wave to wave: plain skeletons and bonelings always come, plus the newest kinds and a rotating set of older ones.

| Enemy | From wave | How to beat it |
|---|---|---|
| Skeleton | 1 | Three stomps: the first knocks it back and knocks off an arm (cracked, crooked skull), the second knocks it flat, the third smashes it. Stomping one while it climbs out pops it straight out of its grave (that counts as the first hit). Bone crusher upgrade: fewer stomps. Some are big elites (one extra stomp) |
| Boneling | 2 | Tiny and comes in packs; one stomp each |
| Barrel Roller | 4 | Rolls in fast; the first stomp smashes the barrel |
| Half-Bones | 6 | One stomp snaps it in two: the legs crumble and the top half crawls on; squash it |
| Bone Knight | 8 | The first stomp knocks off its helmet and shield |
| Archer | 10 | Shoots arrows at your foot; keep moving |
| Stilt Bones | 13 | Tall and fast on stilts; the first stomp knocks the stilts away and it crashes down |
| Balloon Bones | 16 | Floats on 3 balloons; each stomp pops one |
| Bone Hound | 19 | Fast and zig-zags |
| Magma Bones | 22 | Glows hot on a rhythm; stomping it hot burns your foot (energy). Smash it once it has cooled to dark rock: it leaves a lava puddle that burns other skeletons walking through |
| Ghost Bones | 25 | Fades in and out; while it's see-through your foot goes right through, so stomp when it's solid |
| Grappler | 28 | Throws a hook at your foot and holds on: your foot drags and loses energy. Shake the mouse left and right fast to throw it off (Spiked sole helps) |
| Umbrella Bones | 30 | Stomps bounce off its open umbrella; stomp when it folds shut |
| Pogo Bones | 33 | Only hittable when it touches the ground |
| Bomb skeleton | 35 | Blows up everything nearby when stomped |
| Rocket Bones | 38 | Lights its rocket pack and blasts straight at the castle: stomp it while it shakes and smokes |
| Shieldbeard | 40 | Its shield blocks two stomps |
| Trickster Bones | 43 | The first stomp splits it into three; only one is real, the fakes pop for nothing |
| Bone Buddies | 45 | Come in pairs on a purple tether; squash one and the other revives it after 2.5 s, unless you get both (pair bonus) |
| Phantom Bones | 48 | Almost invisible; watch its shadow on the ground |
| Shadow Bones | 50 | Dodges with a cartwheel |
| Big Bones | 53 | Takes four stomps, and bonelings burst out of the heap |
| Shrinker | 55 | Aims a ray gun at your foot (purple circle): move away, or your foot shrinks for 5 seconds |
| Bone Tower | 58 | Three stacked skeletons; each stomp knocks one off |
| Digger | 60 | Can't be hit while tunnelling |
| War Drummer | 63 | Makes nearby skeletons faster |
| Lodestone | 65 | Its magnet flips: blue pushes your foot away, red pulls it in; stomp it while it's red |
| Cannoneer | 68 | Lobs cannonballs at your foot; leave the red ring |
| Bone Priest | 70 | Raises bonelings from the ground |
| Frost Bones | 73 | Freezes everything around it when stomped; then shatter them |
| Skull Mage | 75 | Teleports forward; stomp it while it's charging |
| Bone Rider | 78 | The first stomp knocks the rider off the hound |
| Golden skeleton | random | Three stomps; showers you with coins |
| Bone Brute, Skeleton King, Magma Titan | bosses on waves 8, 16 and 24 (and every 8th wave after): the Titan can only be hurt while it has cooled, and makes lava geysers erupt when it heats up |
| Gem skeletons (ruby, emerald, sapphire, amethyst, diamond) | rare, from wave 3 | Crystal skins that take several stomps and pay well; each gem has its own trick (the sapphire freezes skeletons around it, the amethyst splits into shards, the diamond pays a jackpot) |
| Shield Warden, Bell Ringer | mini-bosses on waves 12, 20, 28… | The Warden's tower shield blocks every stomp from the front: get behind it. The Ringer's bell gongs: get your foot out of the gold ring |
| **Skeleton Tyrant** (mega boss) | every 15th wave | A giant with a few minions under a blood moon. It marks the ground under your foot and slams it (get out of the red circles), rains bones, and after a slam its fist lies on the ground: stomp the fist |

Other bosses sometimes come in a random flavour (Giant, Swift, Iron, Gilded or Haunted) with a banner that says what changed.

## Project layout

| Path | What's in it |
|---|---|
| `index.html` | The page: HUD, title screen, skill tree, banners, CSS |
| `src/main.js` | Game loop, waves, juice (hitstop, screen shake, punch), power-ups, Super Stomp, perks |
| `src/enemies.js` | Enemy types, AI, stomp hits, loot stealing, arrows and explosions |
| `src/online.js` | Versus (beta): the direct browser-to-browser connection and the copy-paste codes |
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

- `npm test` runs `tools/logic4.js`, which drives the real game in headless Chromium and checks 65 mechanics: every enemy type, stealing loot, Super Stomp, perk cards, events and power-ups.
- `node tools/online-test.js` opens two pages, connects them through the Versus invite and reply codes and plays a short match.
- `npm run test:sfx` renders every sound and checks for clipping, silence and broken values.
- `tools/gshot.js` takes in-game screenshots: `node tools/gshot.js out.png 1100 760 "__game.startRun()" 2500`.

## Credits

Third-party assets (CC0 models, HDRI and textures, and the Fredoka font under the SIL Open Font License) are listed in `assets/CREDITS.md`.
