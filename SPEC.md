# Bonestomp: shared spec for all contributors (version 2: clay cartoon)

A browser game built with three.js **0.170.0** (plain ES modules, no bundler, no minifying).
Every page uses this import map, so import `three` and `three/addons/...` exactly like this:

```html
<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"}}</script>
```

## The game
A tabletop diorama of a bright meadow graveyard. Enemies (toy skeletons, angry toy turtles and
new ones) climb out of graves scattered over the field and march toward a vegetable garden at the
FRONT. A giant foot follows the player's pointer and stomps them. If an enemy crosses the garden
border line, the foot loses stamina. Stomping on a tombstone stubs the toe (hurts). The foot
tires over time, lies down, and the player buys footwear and skills in a skill tree.
**The game must feel incredibly satisfying**: juicy squash and stretch, bouncy pops, crunchy sounds.

## Art direction (important: this replaces the old "realistic" direction)
- **World: cartoony modelling clay (plasticine, "Knete"), like a stop-motion claymation set.**
  Soft, rounded, chunky shapes with slightly lumpy hand-made silhouettes; subtle fingerprint/
  smudge surface texture (a procedural normal map made at runtime on a canvas is ideal); matte
  to satin finish (roughness ~0.55-0.8, maybe a little `sheen`). **Bright, fresh, saturated
  light greens** (around #8ed14f, #a6e05a, #c4ee7a, with darker #5fae3a for depth), warm
  cheerful accents (pink and yellow flowers, orange carrots, red mushrooms), soft lilac/blue-grey
  tombstones. No photo textures, no realistic grass, no muted or brownish palettes.
  Soft, bright lighting with gentle soft shadows. Think a happy kids' claymation, not horror.
- **Enemies: cheap glossy plastic toy figurines**, `MeshPhysicalMaterial` (clearcoat ~0.5-0.8,
  roughness ~0.3-0.45), chunky proportions, slightly sloppy paint. Colours must pop against the
  bright green ground. Angry and funny, never gory or creepy.
- **Foot: a big cartoon foot**, chubby and rounded with friendly proportions, soft skin (clay-like
  but skin-coloured, subtle sheen), cute rounded toes with toenails. Made in Blender. Footwear is
  bought later and is cartoon-styled too.
- Inspired by classic platformer games (mushrooms, turtles, skeletons, coins) but **never copy**
  any existing character, logo or block: no "?" blocks, no Goomba/Koopa/Dry Bones/Toad/Spiny
  look-alikes. Make every design clearly original.

## Blender
Blender 5.0 is installed as a Python module: run scripts with
`/home/user/bpyenv/bin/python your_script.py` (`import bpy`; there is no GUI).
- Keep Blender scripts in `blender/` (e.g. `blender/foot.py`), so models can be rebuilt.
- Export GLB with `bpy.ops.export_scene.gltf(filepath=..., export_format='GLB', export_apply=True)`.
  No Draco compression. **Do not embed image textures** in the GLB: use material base colours
  and/or vertex colours (COLOR_0). Detail textures, if any, are made at runtime on a canvas.
- Put GLBs in `assets/blender/`, then run `python3 tools/glb2js.py assets/blender/x.glb`, which
  writes `x.glb.js` (a base64 ES module). The game can only load models that way (the host's
  security policy blocks fetching data:/blob: URLs and does not serve .glb files).
- Load in JS with `loadGLB(import('../assets/blender/x.glb.js'))` from `src/glb.js` (path relative
  to the importing module). It returns the parsed gltf; usually you swap or tune the materials
  after loading (e.g. apply a shared clay normal map).
- Keep models light: phone-friendly triangle counts, a few MB of GLB at most in total per contributor.
  Origins and scale as below; Blender is Z-up but the glTF exporter converts to Y-up
  (Blender -Y forward becomes glTF +Z).

## Units and coordinates
- Y is up. Ground top is **y = 0**. Field: x from -8 to +8 (16 wide), z from -6 to +6 (12 deep).
  Camera looks from +Z (front, above) toward -Z.
- Graves (spawn points) are scattered over the back two-thirds of the field (z from about -5 to
  +0.5). The **garden border line is at z = +3.6**; between it and the front edge (z = +6) is the garden.
- Every enemy model: origin at its feet on the ground (y = 0), facing **+Z**.
- Sizes: skeleton ≈ 1.3 tall; turtle ≈ 0.8 tall; foot sole ≈ 0.85 wide and 1.3 long at scale 1
  (toes toward -Z, origin at the bottom centre of the sole). The foot hovers about 2.5 above the ground,
  so no enemy may be taller than about 1.9.
- In your own preview pages, light with `RoomEnvironment` + `PMREMGenerator`, a sun with soft shadows,
  and a bright green ground plane so you judge your work in context.

## Files and ownership (only edit your own files)
- `src/world.js`, `blender/world_*.py`, `assets/blender/world_*` : world contributor
- `src/models/foot.js`, `blender/foot*.py`, `assets/blender/foot*` : foot contributor
- `src/models/hopper.js`, `src/models/brute.js`, plus adding `setFlash` to `src/models/skeleton.js` : enemy contributor A
- `src/models/spiky.js`, `src/models/shroom.js`, plus adding `setFlash` to `src/models/turtle.js` : enemy contributor B
- `src/sfx.js` : sound contributor
- `src/main.js`, `src/enemies.js`, `src/tree.js`, `index.html`, `src/glb.js` : the lead
Put preview pages under `tools/` (e.g. `tools/preview-foot.html`).

## Enemy model API (every model module)
`export function build(opts)` returns
`{ root, height, setWalk(phase, amount), setPanic(k), setAngry(k), setHide(k), setCollapsed(k),
setFlail(t|null), setRise(k), setFlash(k), update(dt, t), dispose() }` plus type-specific extras
listed in your task. All `k` are 0..1. Methods that don't apply to a model are harmless no-ops.
`setFlash(k)` tints the whole figure toward bright white (hit flash) and must affect only that one
instance (e.g. per-instance material clones; there are at most ~40 enemies alive).
`export function disposeShared()` frees shared geometry/materials.

## Checking your work
`node tools/shot.js tools/preview-x.html /path/out.png 1100 760 4000` renders a page headlessly
(software WebGL, so it's slow; animation runs at a low frame rate) and prints console errors.
Playwright and Chromium are already installed: never run `playwright install`.
Look at your screenshots yourself (Read the png) and iterate until it looks really good.
Write scratch files to `/tmp/claude-0/s/102691032057/scratchpad/`, not into the project.
Keep draw calls reasonable: this must run smoothly on a phone.

## Version 3 additions
- **Bundling:** the game is also shipped as ONE offline HTML file (esbuild bundles everything, including
  three.js, into a single inline script that must run from `file://`). So: only static `import` or
  `import('literal path')`, no template-string dynamic imports, no fetch/XHR of project files, no workers
  loaded from files, nothing that needs a web server.
- **New enemies:** ghost, bat (`src/models/ghost.js`, `src/models/bat.js`), mole, beetle
  (`src/models/mole.js`, `src/models/beetle.js`). Same model API as before (see above), plus extras per model.
- **Ground mechanic:** stomping one spot again and again stresses the ground: it cracks, then breaks open
  and triggers a random event there (treasure chest, geyser, sinkhole, bone pit, lava fountain, ...).
  The world draws cracks, craters, holes and the event props (see world API in `src/world.js`).
- **Skill tree icons:** `src/icons.js` exports `ICONS` (node id → inline SVG string) and `BRANCH_ICONS`.
- **Sound:** `src/sfx.js` also exports `withPan(p, fn)`: sounds started inside `fn()` are panned to p (-1..1).
- **Ownership v3:** ghost.js + bat.js : enemy contributor A; mole.js + beetle.js : enemy contributor B;
  icons.js : icon contributor; world.js : world contributor; sfx.js : sound contributor;
  main.js, enemies.js, tree.js, ground.js, events.js, post.js, index.html, tools/build.js : the lead.

## Version 4 additions (current round)
Player feedback: "turtles are bad, remove them; way more enemies like the skeleton (bigger skeletons, boss
skeletons); the golden skeleton is cool; new stompable enemies; new and random events, more randomness;
make it a million times more satisfying and CLEAN; remodel the foot completely in Blender; the map is too
bright: keep the colours, but not this bright."
- **Removed:** turtle and spiky (Spikeback) are gone from the game. Do not use them as references for looks.
- **Skeleton family (the star of the game):** normal skeleton, golden skeleton (gold material swap on the normal
  skeleton), Bone Knight, Big Bones, Boneling, Skull Mage (variants of `src/models/skeleton.js`, built with
  `build({ variant })`), Bone Hound (`src/models/dog.js`), Skeleton King boss (`src/models/king.js`).
  They must read as ONE toy line: same off-white glossy bone plastic, same painted sockets, same chunky
  dog-bone limbs, but each with a strong unique silhouette readable from the game camera (distance ~33,
  fov 30, looking down ~45°).
- **New non-skeleton stompables:** Jack Roller pumpkin (`src/models/pumpkin.js`), Gloop slime
  (`src/models/slime.js`), Grabby Hand (`src/models/hand.js`), Mimic chest (`src/models/mimic.js`).
- **Art direction update:** "clean": clear silhouettes, fewer tiny noisy details, readable at a glance.
  The world stays green clay but **less bright**: richer, slightly deeper greens, less glare, calmer
  contrast, so enemies and effects pop. Enemies keep bright toy colours.
- **Size rule:** nothing taller than 1.9 (the foot hovers at ~2.5).
- **Ownership v4:** skeleton.js : skeleton contributor; dog.js + king.js : boss contributor; pumpkin.js +
  slime.js : enemy contributor C; hand.js + mimic.js : enemy contributor D; foot.js + blender/foot* +
  assets/blender/foot* : foot contributor; world.js + blender/world_* + assets/blender/world_* : world
  contributor; sfx.js : sound contributor; icons.js : icon contributor; everything else : the lead.
- **Checking:** to see your model in the real game camera, copy the camera of `tools/preview-enemies5.html`
  `#game` view. Software WebGL is slow; keep previews light.
