# Bonestomp

A cartoon browser game. A giant foot follows your pointer and stomps by itself, and toy skeletons climb out of their graves to steal gold from your treasure pile. Squash them before they run off the edge with it.

Made with [three.js](https://threejs.org/). The toys, the foot and the world props are modelled in Blender, and every sound is synthesised in the browser.

## Play

- **Quickest:** run `npm run build`, then open `dist/Bonestomp.html` straight from disk. It's one self-contained file that works offline.
- **While developing:** run `npm run serve` and open http://localhost:8080. `index.html` loads three.js from a CDN through an import map, so you need to be online.

## How it plays

- Point at the skeletons. The foot stomps on its own.
- Skeletons steal gold from your treasure. Stomp a thief to get the gold back.
- Fill the **Super Stomp** meter by squashing skeletons. When it's full, your next stomp shakes the whole area.
- Every 3 waves you pick one of 3 **perk cards** for the rest of the run.
- When your foot runs out of energy, spend your coins in the **skill tree**, which grows upward and reveals new nodes as you unlock them.

### The skeleton crew

| Enemy | From wave | How to beat it |
|---|---|---|
| Skeleton | 1 | Two stomps: knock it down, then smash it |
| Boneling | 3 | Tiny and comes in packs; one stomp each |
| Bone Knight | 4 | The first stomp knocks off its helmet and shield |
| Archer | 6 | Shoots arrows at your foot; keep moving to dodge them |
| Bone Hound | 7 | Fast and zig-zags; aim ahead of it |
| Bomb skeleton | 9 | Blows up everything nearby when stomped, and bombs go off in chains |
| Big Bones | 10 | Takes four stomps, and bonelings burst out of the heap |
| Digger | 12 | Can't be hit while tunnelling; wait for it to pop up |
| Skull Mage | 14 | Teleports forward; stomp it while it's charging |
| Bone Rider | 16 | The first stomp knocks the rider off the hound |
| Golden skeleton | random | Three stomps; showers you with coins |
| Bone Brute and Skeleton King | bosses, waves 8 and 16 | |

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
| `src/icons.js` | Glossy SVG icons |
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

- `npm test` runs `tools/logic4.js`, which drives the real game in headless Chromium and checks 36 mechanics: every enemy type, stealing loot, Super Stomp, perk cards, events and power-ups.
- `npm run test:sfx` renders every sound and checks for clipping, silence and broken values.
- `tools/gshot.js` takes in-game screenshots: `node tools/gshot.js out.png 1100 760 "__game.startRun()" 2500`.

## Credits

Third-party assets (CC0 models, HDRI and textures, and the Fredoka font under the SIL Open Font License) are listed in `assets/CREDITS.md`.
