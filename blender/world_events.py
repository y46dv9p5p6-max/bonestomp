# Bonestomp world: event props, garden upgrades and sky decoration (claymation).
# Run: /home/user/bpyenv/bin/python blender/world_events.py  -> assets/blender/world_events.glb
# Same conventions as world_props.py: each prop is an Empty, children are single-colour clay pieces,
# the game merges them into one vertex-coloured geometry. Material named 'glow' = emissive part.
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from world_lib import *

reset()
R = random.Random(21)
U = lambda a, b: R.uniform(a, b)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'blender', 'world_events.glb')

# ------------------------------------------------------------------ treasure chest (hinge at back top: y=+0.21, z=0.36)
WOOD, WOOD2, GOLD = '#c0773f', '#a25f30', '#ffc93a'
p = prop('chest_base')
part(p, WOOD, [box((0, 0, 0.19), (0.72, 0.44, 0.36))], voxel=0.018, smooth=6, lump=0.018, lump_scale=0.2, tris=360, cut_below=-0.02)
part(p, WOOD2, [box((0, 0, 0.36), (0.6, 0.32, 0.03))], voxel=0.014, smooth=2, lump=0.006, tris=80)
part(p, GOLD, [box((x, 0, 0.19), (0.07, 0.47, 0.38)) for x in (-0.25, 0.25)] + [box((0, 0, 0.03), (0.76, 0.48, 0.06))],
     voxel=0.012, smooth=4, lump=0.006, tris=300, cut_below=-0.02)
coins = [sphere((U(-0.22, 0.22), U(-0.1, 0.1), 0.36 + U(0, 0.05)), (0.06, 0.06, 0.02), rot=(U(-0.5, 0.5), U(-0.5, 0.5), 0)) for _ in range(14)]
coins += [sphere((0, 0, 0.35), (0.26, 0.13, 0.05))]
part(p, '#ffd84a', coins, voxel=0.01, smooth=2, lump=0.004, tris=360, matname='glow')
part(p, '#ff5d8f', [sphere((0.12, -0.02, 0.43), 0.045)], voxel=0.008, smooth=2, lump=0, tris=50, matname='glow')

p = prop('chest_lid')
part(p, WOOD, [cyl((0, 0, 0.36), 0.22, 0.22, 0.72, rot=(0, math.pi / 2, 0), seg=24)], voxel=0.018, smooth=6, lump=0.015, lump_scale=0.2, tris=360)
part(p, GOLD, [cyl((x, 0, 0.36), 0.235, 0.235, 0.07, rot=(0, math.pi / 2, 0), seg=24) for x in (-0.25, 0.25)] +
     [box((0, -0.225, 0.4), (0.12, 0.05, 0.14))], voxel=0.012, smooth=3, lump=0.004, tris=320)
part(p, '#5a3a22', [sphere((0, -0.255, 0.39), (0.02, 0.012, 0.03))], voxel=0.006, smooth=1, lump=0, tris=30)
# cut the lid cylinder below its centre (it sits on the base): pieces are pruned in JS? no: do it here
for c in p.children:
    bm = bmesh.new(); bm.from_mesh(c.data)
    kill = [f for f in bm.faces if all(v.co.z < 0.355 for v in f.verts)]
    bmesh.ops.delete(bm, geom=kill, context='FACES')
    bm.to_mesh(c.data); bm.free()

# ------------------------------------------------------------------ little volcano (lava pool + drips = glow)
p = prop('volcano')
part(p, '#b5603c', [cyl((0, 0, 0.42), 0.6, 0.2, 0.86, seg=24), sphere((0, 0, 0.04), (0.66, 0.66, 0.1))] +
     [sphere((0.5 * math.cos(a), 0.5 * math.sin(a), 0.12), (0.2, 0.2, 0.14)) for a in (0.4, 1.9, 3.3, 4.6)],
     voxel=0.025, smooth=5, lump=0.035, lump_scale=0.18, tris=640, cut_below=-0.02)
part(p, '#8e4630', [sphere((0.2 * math.cos(a), 0.2 * math.sin(a), 0.84), (0.1, 0.1, 0.07)) for a in [k * 0.9 for k in range(7)]],
     voxel=0.018, smooth=3, lump=0.015, tris=280)
drips = [sphere((0, 0, 0.86), (0.16, 0.16, 0.05))]
for a in (-1.2, -1.9, -0.5, 0.9, 2.4, 3.6):
    for k in range(5):
        r = 0.2 + k * 0.075
        drips.append(sphere((r * math.cos(a), r * math.sin(a), 0.84 - k * 0.15), 0.06 - k * 0.006))
part(p, '#ff7a1a', drips, voxel=0.012, smooth=3, lump=0.006, tris=480, matname='glow')
part(p, '#7fd04a', [sphere((0.62 * math.cos(a), 0.62 * math.sin(a), 0.05), (0.14, 0.14, 0.07)) for a in (0.3, 1.5, 2.9, 4.0, 5.2)],
     voxel=0.02, smooth=4, lump=0.02, tris=240)

# ------------------------------------------------------------------ geyser: ring of rocks (pool is drawn in JS)
p = prop('geyser_base')
part(p, '#b7bde6', [sphere((0.42 * math.cos(a), 0.42 * math.sin(a), 0.03), (0.15, 0.13, 0.12), rot=(0, 0, a)) for a in [k * 0.785 + 0.2 for k in range(8)]],
     voxel=0.02, smooth=4, lump=0.025, lump_scale=0.12, tris=420, cut_below=-0.02)
part(p, '#7fcf4a', [sphere((0.42 * math.cos(a), 0.42 * math.sin(a), 0.13), (0.08, 0.07, 0.03)) for a in (0.2, 2.5, 4.1)], voxel=0.012, smooth=3, lump=0.008, tris=120)

# ------------------------------------------------------------------ bony hand reaching up (palm faces -Y)
p = prop('bone_hand')
B = '#fbf3df'
pr = capsule((0, 0.02, -0.25), (0, 0, 0.2), 0.035, 0.03) + capsule((0.05, 0.02, -0.25), (0.04, 0, 0.19), 0.03, 0.026)
pr += [sphere((0.02, 0, 0.26), (0.085, 0.04, 0.07))]
for i, x in enumerate((-0.045, -0.015, 0.018, 0.05)):
    h = (0.12, 0.15, 0.14, 0.11)[i]
    a = (x * 1.1, -0.01, 0.31); m = (x * 1.25, -0.03, 0.31 + h * 0.55); b = (x * 1.3, -0.07, 0.31 + h)
    pr += capsule(a, m, 0.017, 0.015, seg=8) + capsule(m, b, 0.015, 0.016, seg=8)
pr += capsule((-0.06, 0, 0.25), (-0.11, -0.03, 0.31), 0.017, 0.016, seg=8)
part(p, B, pr, voxel=0.009, smooth=3, lump=0.004, tris=520, cut_below=-0.2)
part(p, '#e5d6b6', [sphere((x * 1.25, -0.03, 0.31 + (0.12, 0.15, 0.14, 0.11)[i] * 0.55), 0.021) for i, x in enumerate((-0.045, -0.015, 0.018, 0.05))],
     voxel=0.007, smooth=1, lump=0, tris=80)

# ------------------------------------------------------------------ lumpy dirt rim (radius ~1, for craters, holes, pits)
p = prop('pit_rim')
lumps = []
n = 22
for k in range(n):
    a = k / n * 2 * math.pi + U(-0.08, 0.08)
    r = 1.0 + U(-0.05, 0.06)
    lumps.append(sphere((r * math.cos(a), r * math.sin(a), 0.0), (U(0.16, 0.22), U(0.14, 0.2), U(0.09, 0.15)), rot=(0, 0, a)))
part(p, '#b97447', lumps, voxel=0.03, smooth=5, lump=0.03, lump_scale=0.15, tris=620, cut_below=-0.02)
part(p, '#8ed14f', [sphere((1.08 * math.cos(a), 1.08 * math.sin(a), 0.07), (0.13, 0.1, 0.05), rot=(0, 0, a)) for a in [k * 0.9 + U(0, 0.4) for k in range(7)]],
     voxel=0.02, smooth=3, lump=0.015, tris=220)
part(p, '#cf8f5c', [sphere((U(0.85, 1.2) * math.cos(a), U(0.85, 1.2) * math.sin(a), 0.1), U(0.04, 0.06)) for a in [U(0, 6.28) for _ in range(9)]],
     voxel=0.012, smooth=2, lump=0.006, tris=200)

# ------------------------------------------------------------------ raised ground shard (green top, clay sides), ~0.24 across
p = prop('shard')
part(p, '#b97447', [box((0, 0, 0.0), (0.24, 0.16, 0.14), rot=(0, 0, 0.3))], voxel=0.016, smooth=2, lump=0.012, lump_scale=0.06, tris=70, cut_below=-0.06)
part(p, '#9ad653', [box((0, 0, 0.075), (0.25, 0.17, 0.035), rot=(0, 0, 0.3))], voxel=0.014, smooth=2, lump=0.006, tris=50)

# ------------------------------------------------------------------ grumpy garden gnome (faces -Y), mallet separate
p = prop('gnome_body')
part(p, '#3d6fd8', [sphere((0, 0, 0.2), (0.17, 0.15, 0.17)), cyl((0, 0, 0.12), 0.17, 0.15, 0.2, seg=16)], voxel=0.016, smooth=5, lump=0.012, tris=380, cut_below=0.0)
part(p, '#5b3a2a', [sphere((x, -0.03, 0.03), (0.07, 0.1, 0.05)) for x in (-0.08, 0.08)] + [box((0, -0.01, 0.2), (0.35, 0.31, 0.04))],
     voxel=0.012, smooth=3, lump=0.006, tris=200, cut_below=0.0)
part(p, '#ffd2b0', [sphere((0, -0.02, 0.43), (0.13, 0.12, 0.12))] + [sphere((x, -0.02, 0.43), (0.03, 0.02, 0.045)) for x in (-0.13, 0.13)],
     voxel=0.012, smooth=4, lump=0.006, tris=300)
part(p, '#ff8f8f', [sphere((0, -0.14, 0.41), (0.05, 0.045, 0.04))], voxel=0.008, smooth=2, lump=0, tris=70)
part(p, '#ffffff', [sphere((0, -0.08, 0.32), (0.12, 0.08, 0.1)), sphere((0, -0.1, 0.24), (0.07, 0.05, 0.08))] +
     [sphere((x, -0.11, 0.37), (0.05, 0.03, 0.03)) for x in (-0.05, 0.05)], voxel=0.012, smooth=4, lump=0.01, tris=300)
part(p, '#2f2a36', [sphere((x, -0.115, 0.46), 0.018) for x in (-0.045, 0.045)], voxel=0.005, smooth=1, lump=0, tris=40)
part(p, '#7a5a48', [box((x, -0.11, 0.495), (0.06, 0.02, 0.018), rot=(0, (-0.45 if x < 0 else 0.45), 0)) for x in (-0.05, 0.05)], voxel=0.006, smooth=1, lump=0, tris=50)
part(p, '#e8353c', [cyl((0, 0.01, 0.62), 0.15, 0.02, 0.36, rot=(-0.25, 0, 0), seg=16), sphere((0, -0.02, 0.5), (0.15, 0.14, 0.04))] +
     [sphere((0, 0.07, 0.8), 0.03)], voxel=0.012, smooth=4, lump=0.01, tris=300)
part(p, '#ffd2b0', [sphere((-0.17, -0.04, 0.24), 0.045), sphere((0.17, -0.06, 0.27), 0.045)], voxel=0.008, smooth=2, lump=0, tris=80)

p = prop('gnome_mallet')     # grip at the origin, mallet points up (+Z), head faces -Y
part(p, '#b0703f', capsule((0, 0, -0.04), (0, 0, 0.3), 0.018, 0.018, seg=8), voxel=0.008, smooth=2, lump=0.004, tris=80)
part(p, '#d0a070', [cyl((0, 0, 0.34), 0.07, 0.07, 0.2, rot=(0, math.pi / 2, 0), seg=14)], voxel=0.012, smooth=3, lump=0.006, tris=160)
part(p, '#ff7a3a', [cyl((x, 0, 0.34), 0.075, 0.075, 0.03, rot=(0, math.pi / 2, 0), seg=14) for x in (-0.08, 0.08)], voxel=0.01, smooth=2, lump=0, tris=120)

# ------------------------------------------------------------------ garden upgrades
p = prop('picket')           # 1.0 long along X, white pickets with pastel tips
pk, tips = [], []
cols = []
for i, x in enumerate([-0.4, -0.2, 0.0, 0.2, 0.4]):
    h = 0.36 + U(-0.03, 0.03); rot = (U(-0.05, 0.05), U(-0.07, 0.07), 0)
    pk.append(box((x, 0, h / 2 - 0.04), (0.11, 0.05, h), rot))
    tips.append(cyl((x + rot[1] * h / 2, 0, h - 0.01), 0.065, 0.0, 0.1, rot=(math.pi / 2, 0, math.pi / 4), seg=4))
part(p, '#fff6e6', pk, voxel=0.012, smooth=4, lump=0.008, lump_scale=0.12, tris=320, cut_below=-0.02)
part(p, '#ffb3cf', tips, voxel=0.01, smooth=3, lump=0.004, tris=160)
part(p, '#a8e0ff', [box((0, 0.045, 0.12), (1.02, 0.04, 0.06)), box((0, 0.045, 0.27), (1.02, 0.04, 0.06))], voxel=0.012, smooth=3, lump=0.006, tris=140)

p = prop('hedge')            # thorny bramble strip, 1.0 long along X
bl = [sphere((x, U(-0.04, 0.04), 0.1), (U(0.13, 0.17), 0.13, U(0.12, 0.16))) for x in (-0.42, -0.21, 0.0, 0.21, 0.42)]
part(p, '#3f9a3a', bl, voxel=0.02, smooth=5, lump=0.025, lump_scale=0.15, tris=380, cut_below=-0.02)
th = []
for k in range(16):
    x = U(-0.48, 0.48); a = U(-2.6, 0.4)
    c = (x, 0.14 * math.cos(a) * 0.95, 0.1 + 0.15 * math.sin(a + 1.2) * 0.8)
    d = Vector((0, math.cos(a), math.sin(a + 1.2))).normalized()
    tip = (c[0], c[1] + d.y * 0.09 - 0.02, c[2] + d.z * 0.09)
    th += [cyl(((c[0] + tip[0]) / 2, (c[1] + tip[1]) / 2, (c[2] + tip[2]) / 2), 0.025, 0.0, 0.1, rot=(-math.atan2(d.y, d.z), 0, 0), seg=6)]
part(p, '#f1e6c8', th, voxel=0.008, smooth=1, lump=0, tris=260)
part(p, '#d65cff', [sphere((U(-0.45, 0.45), U(-0.12, 0.0), U(0.14, 0.24)), 0.035) for _ in range(6)], voxel=0.008, smooth=2, lump=0, tris=120)

p = prop('sprinkler')
part(p, '#ffd23a', [cyl((0, 0, 0.1), 0.035, 0.035, 0.22, seg=10), sphere((0, 0, 0.0), (0.12, 0.12, 0.04))], voxel=0.01, smooth=3, lump=0.006, tris=180, cut_below=-0.02)
part(p, '#2fb6d8', [sphere((0, 0, 0.23), (0.07, 0.07, 0.05)), cyl((0, 0, 0.27), 0.025, 0.02, 0.06, seg=10)] + capsule((-0.14, 0, 0.27), (0.14, 0, 0.27), 0.022, seg=8),
     voxel=0.01, smooth=2, lump=0.004, tris=220)

# ------------------------------------------------------------------ sky: clouds, a hot-air balloon, floating islets
def cloud(name, blobs):
    p = prop(name)
    part(p, '#ffffff', [sphere(c, r, seg=20) for c, r in blobs], voxel=0.07, smooth=8, lump=0.06, lump_scale=0.5, tris=520)
    part(p, '#dfe6fb', [sphere((c[0], c[1], c[2] - r * 0.55), (r * 0.9, r * 0.9, r * 0.35)) for c, r in blobs if c[2] < 0.3], voxel=0.07, smooth=6, lump=0.04, lump_scale=0.5, tris=240)
cloud('cloud_a', [((0, 0, 0.3), 0.75), ((0.9, 0.1, 0.1), 0.55), ((-0.85, -0.05, 0.08), 0.58), ((0.35, 0.1, 0.75), 0.5), ((-1.5, 0, -0.05), 0.35), ((1.55, 0, -0.08), 0.32)])
cloud('cloud_b', [((0, 0, 0.2), 0.6), ((0.7, 0, 0.05), 0.42), ((-0.6, 0.05, 0.05), 0.45), ((-0.1, 0, 0.6), 0.4)])
cloud('cloud_c', [((0, 0, 0.1), 0.45), ((0.5, 0, 0.0), 0.32), ((-0.45, 0.05, 0.0), 0.33)])

p = prop('balloon')
stripes = ['#ff6f7a', '#ffd23a', '#5fc2ff', '#ff6f7a', '#ffd23a', '#5fc2ff']
for k, col in enumerate(stripes):
    a0 = k * math.pi / 3
    part(p, col, [sphere((0.62 * math.cos(a0 + 0.52), 0.62 * math.sin(a0 + 0.52), 1.15), (0.36, 0.36, 0.72), rot=(0, 0, a0 + 0.52))],
         voxel=0.04, smooth=4, lump=0.02, lump_scale=0.4, tris=200, seed=k)
part(p, '#fff3dc', [sphere((0, 0, 1.2), (0.78, 0.78, 0.86)), cyl((0, 0, 0.42), 0.18, 0.5, 0.5, seg=16)], voxel=0.05, smooth=6, lump=0.02, tris=380)
part(p, '#a8693c', [box((0, 0, -0.1), (0.3, 0.3, 0.24))] + [box((sx * 0.13, sy * 0.13, 0.12), (0.025, 0.025, 0.36)) for sx in (-1, 1) for sy in (-1, 1)],
     voxel=0.02, smooth=3, lump=0.01, tris=200)

def islet(name, top_r, depth, tree):
    p = prop(name)
    part(p, '#d9824a', [cyl((0, 0, -depth / 2), top_r, top_r * 0.2, depth, seg=18), sphere((0, 0, -depth), top_r * 0.25)],
         voxel=0.06, smooth=6, lump=0.06, lump_scale=0.3, tris=360)
    part(p, '#f0a866', [cyl((0, 0, -0.12), top_r * 1.02, top_r * 0.9, 0.12, seg=18)], voxel=0.05, smooth=4, lump=0.03, tris=200)
    part(p, '#8ed14f', [sphere((0, 0, 0.0), (top_r * 1.06, top_r * 1.06, 0.12))], voxel=0.05, smooth=5, lump=0.04, lump_scale=0.3, tris=300, cut_below=-0.05)
    if tree:
        part(p, '#b0703f', capsule((0.1, 0, 0.0), (0.1, 0, 0.6), 0.09, 0.06), voxel=0.03, smooth=3, lump=0.02, tris=100)
        part(p, '#5dbb3c', [sphere((0.1, 0, 0.85), 0.36), sphere((0.35, 0, 0.72), 0.25), sphere((-0.12, 0, 0.75), 0.26)], voxel=0.04, smooth=5, lump=0.04, tris=300)
    else:
        part(p, '#ff86b6', [sphere((U(-0.5, 0.5) * top_r, U(-0.5, 0.5) * top_r, 0.1), 0.06) for _ in range(5)], voxel=0.015, smooth=2, lump=0, tris=120)
islet('islet_a', 1.0, 1.4, True)
islet('islet_b', 0.65, 0.9, False)

# ================================================================== v4 event props
# ------------------------------------------------------------------ meteor: chunky clay rock, glowing magma cracks (glow), ~0.6 across
# origin at the rock centre (it tumbles while falling)
p = prop('meteor')
rock = [sphere((0, 0, 0), (0.3, 0.27, 0.26))]
for k in range(7):
    a = k * 0.9 + U(-0.2, 0.2); el = U(-0.6, 0.7)
    rock.append(sphere((0.2 * math.cos(a) * math.cos(el), 0.2 * math.sin(a) * math.cos(el), 0.2 * math.sin(el)), U(0.1, 0.15)))
part(p, '#5b4a5e', rock, voxel=0.018, smooth=3, lump=0.05, lump_scale=0.12, tris=520, seed=3)
part(p, '#7a6576', [sphere((0.24 * math.cos(a), 0.24 * math.sin(a), U(0.05, 0.2)), U(0.06, 0.09)) for a in (0.5, 2.2, 3.9, 5.3)],
     voxel=0.014, smooth=2, lump=0.02, lump_scale=0.1, tris=200, seed=4)
# glowing seams: thin ridges just proud of the surface, plus a hot core blob showing through a gash
seams = []
for k in range(5):
    a = k * 1.25 + U(-0.2, 0.2)
    for j in range(11):
        el = -0.75 + j * 0.15
        r = 0.29 + 0.004 * j
        seams.append(sphere((r * math.cos(a + j * 0.09 + 0.12 * math.sin(j)) * math.cos(el), r * math.sin(a + j * 0.09 + 0.12 * math.sin(j)) * math.cos(el) * 0.92, r * math.sin(el) * 0.88), 0.034 - 0.0015 * abs(j - 5)))
seams.append(sphere((0.0, -0.24, 0.05), (0.12, 0.07, 0.1)))
part(p, '#ff5a14', seams, voxel=0.01, smooth=2, lump=0.006, tris=620, matname='glow_meteor')

# ------------------------------------------------------------------ gift box: wrapped present with stars + ribbon + bow, ~0.5 cube (faces -Y)
p = prop('giftbox')
BOXC, LIDC, RIB = '#ff5f8a', '#ff4d7c', '#ffd23a'
part(p, BOXC, [box((0, 0, 0.21), (0.5, 0.5, 0.42))], voxel=0.016, smooth=5, lump=0.01, lump_scale=0.2, tris=300, cut_below=-0.02)
part(p, LIDC, [box((0, 0, 0.45), (0.56, 0.56, 0.1))], voxel=0.014, smooth=4, lump=0.008, tris=220)
part(p, RIB, [box((0, 0, 0.25), (0.11, 0.535, 0.47)), box((0, 0, 0.25), (0.535, 0.11, 0.47)),
              box((0, 0, 0.455), (0.12, 0.595, 0.12)), box((0, 0, 0.455), (0.595, 0.12, 0.12))], voxel=0.012, smooth=3, lump=0.004, tris=360, cut_below=-0.02)
# bow: two loops and two tails on top
bow = [sphere((sx * 0.1, 0, 0.56), (0.11, 0.06, 0.08), rot=(0, sx * 0.5, 0)) for sx in (-1, 1)]
bow += [sphere((0, 0, 0.54), 0.05)]
bow += [sphere((sx * 0.07, -0.13, 0.52), (0.035, 0.07, 0.02), rot=(0.3, 0, sx * 0.6)) for sx in (-1, 1)]
part(p, '#ffe36a', bow, voxel=0.01, smooth=3, lump=0.004, tris=320)
# polka stars on the sides (little puffy 5-point stars pressed into the paper)
stars = []
for (cx, cy, cz, nx, ny) in [(-0.15, -0.255, 0.12, 0, -1), (0.16, -0.255, 0.33, 0, -1), (-0.255, 0.15, 0.13, -1, 0), (-0.255, -0.16, 0.32, -1, 0),
                             (0.255, 0.15, 0.3, 1, 0), (0.255, -0.15, 0.12, 1, 0), (0.15, 0.255, 0.12, 0, 1), (-0.16, 0.255, 0.32, 0, 1)]:
    for k in range(5):
        a = k * 2 * math.pi / 5 + math.pi / 2
        ox, oz = 0.03 * math.cos(a), 0.03 * math.sin(a)
        stars.append(sphere((cx + ox * abs(ny), cy + ox * abs(nx), cz + oz), (0.022, 0.022, 0.022)))
    stars.append(sphere((cx, cy, cz), 0.026))
part(p, '#fff6d8', stars, voxel=0.008, smooth=1, lump=0, tris=420)

# ------------------------------------------------------------------ parachute: striped clay canopy with strings, origin at the box attach point
p = prop('parachute')
canopy = []
for k in range(8):
    a = k * math.pi / 4
    canopy.append(sphere((0.34 * math.cos(a), 0.34 * math.sin(a), 0.86), (0.2, 0.2, 0.11), rot=(0, 0, a)))
part(p, '#fff4e0', [sphere((0, 0, 0.92), (0.46, 0.46, 0.2))] + canopy[::2], voxel=0.03, smooth=5, lump=0.015, tris=300, cut_below=0.76)
part(p, '#5fc2ff', canopy[1::2] + [sphere((0, 0, 1.1), 0.08)], voxel=0.03, smooth=4, lump=0.012, tris=240, cut_below=0.76)
strings = []
for k in range(4):
    a = k * math.pi / 2 + math.pi / 4
    strings += capsule((0.04 * math.cos(a), 0.04 * math.sin(a), 0.02), (0.4 * math.cos(a), 0.4 * math.sin(a), 0.8), 0.008, 0.008, seg=5)
part(p, '#f6efe2', strings, voxel=0.008, smooth=1, lump=0, tris=160)

# ------------------------------------------------------------------ bone shrine: little altar, bones, candles (flames = glow); skull is separate
p = prop('shrine')
ST, ST2 = '#9d92c6', '#857ab2'
part(p, ST2, [box((0, 0, 0.06), (0.86, 0.6, 0.12))], voxel=0.02, smooth=5, lump=0.02, lump_scale=0.2, tris=220, cut_below=-0.02)
part(p, ST, [box((0, 0, 0.27), (0.6, 0.42, 0.34)), box((0, 0, 0.47), (0.7, 0.5, 0.08))], voxel=0.018, smooth=6, lump=0.02, lump_scale=0.2, tris=420, cut_below=-0.02)
BONE = '#f6ecd4'
def dogbone(a, b, r=0.022, k=0.032):
    out = capsule(a, b, r, r, seg=8)
    av, bv = Vector(a), Vector(b)
    d = (bv - av).normalized(); side = d.cross(Vector((0, 1, 0))).normalized() * k * 0.6
    for c in (av, bv):
        out += [sphere(c + side, k), sphere(c - side, k)]
    return out
# crossed bones on the front face, bone arch posts at the back corners
cb = dogbone((-0.17, -0.225, 0.17), (0.17, -0.225, 0.37)) + dogbone((0.17, -0.225, 0.17), (-0.17, -0.225, 0.37))
part(p, BONE, cb, voxel=0.009, smooth=2, lump=0.004, tris=360)
posts = dogbone((-0.3, 0.17, 0.52), (-0.3, 0.17, 0.95), r=0.03, k=0.042) + dogbone((0.3, 0.17, 0.52), (0.3, 0.17, 0.95), r=0.03, k=0.042)
posts += dogbone((-0.36, 0.17, 1.0), (0.36, 0.17, 1.0), r=0.03, k=0.045)
part(p, BONE, posts, voxel=0.011, smooth=2, lump=0.005, tris=520, seed=9)
# candles (cream wax with drips) and their flames
CAN = [(-0.25, -0.13, 0.08), (0.26, -0.12, 0.11), (-0.2, 0.08, 0.13), (0.22, 0.06, 0.06)]
wax, wick, flame = [], [], []
for (x, y, h) in CAN:
    wax += [cyl((x, y, 0.51 + h / 2), 0.035, 0.035, h, seg=12), sphere((x + 0.02, y - 0.02, 0.51 + h * 0.6), (0.018, 0.018, 0.03))]
    wick += [cyl((x, y, 0.51 + h + 0.012), 0.006, 0.006, 0.025, seg=5)]
    flame += [sphere((x, y, 0.51 + h + 0.05), (0.028, 0.028, 0.045)), cyl((x, y, 0.51 + h + 0.09), 0.02, 0.0, 0.05, seg=8)]
part(p, '#fff1cf', wax, voxel=0.008, smooth=2, lump=0.003, tris=300)
part(p, '#3a2a2a', wick, voxel=0.005, smooth=0, lump=0, tris=40)
part(p, '#ffa82a', flame, voxel=0.006, smooth=2, lump=0, tris=200, matname='glow_flame')
part(p, '#7fbf4a', [sphere((x, y, 0.13), (0.1, 0.08, 0.05)) for (x, y) in ((-0.38, -0.24), (0.4, 0.2), (0.36, -0.26))], voxel=0.012, smooth=3, lump=0.01, tris=120)

p = prop('shrine_skull')     # origin at the bottom of the jaw; eye sockets are separate (glow)
part(p, BONE, [sphere((0, 0, 0.13), (0.13, 0.12, 0.12)), box((0, -0.03, 0.035), (0.15, 0.13, 0.07))], voxel=0.01, smooth=5, lump=0.005, tris=420)
part(p, '#7affd0', [sphere((sx * 0.05, -0.105, 0.135), (0.036, 0.026, 0.042)) for sx in (-1, 1)], voxel=0.006, smooth=2, lump=0, tris=100, matname='glow_eyes')
part(p, '#3a2440', [cyl((0, -0.118, 0.08), 0.017, 0.0, 0.03, rot=(math.pi, 0, 0), seg=3)], voxel=0.006, smooth=1, lump=0, tris=30)
part(p, '#cfc2a2', [box((x, -0.095, 0.025), (0.02, 0.02, 0.025)) for x in (-0.045, -0.015, 0.015, 0.045)], voxel=0.006, smooth=1, lump=0, tris=80)

tri_report()
export(OUT)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
