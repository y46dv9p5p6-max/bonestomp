# Bonestomp world props (claymation meadow graveyard + vegetable garden).
# Run: /home/user/bpyenv/bin/python blender/world_props.py  -> assets/blender/world_props.glb
# Each prop is an Empty (named) whose children are single-colour clay pieces. The game merges each
# prop's pieces into one vertex-coloured geometry at load time (material colour -> vertex colour).
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from world_lib import *

reset()
R = random.Random(7)
U = lambda a, b: R.uniform(a, b)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'blender', 'world_props.glb')

def on_sphere(c, r, theta, phi, out=1.0):
    """point on a sphere surface; theta around Z (0 = -Y front), phi elevation"""
    return (c[0] + r * out * math.cos(phi) * math.sin(theta), c[1] - r * out * math.cos(phi) * math.cos(theta), c[2] + r * out * math.sin(phi))

# ------------------------------------------------------------------ tombstones (face -Y)
LIL, LIL2, LIL3 = '#bcaae6', '#a796d6', '#ddd2fa'
BLU, BLU2 = '#a9b9e0', '#8fa1cf'
MOSS = '#7fcf4a'

def tomb_flowers(p, pts, col):
    for (x, y, z) in pts:
        part(p, col, [sphere((x, y, z), 0.035, (1, 1, 0.8))], voxel=0.008, smooth=2, lump=0, tris=40)
        part(p, '#ffe14a', [sphere((x, y - 0.025, z + 0.01), 0.016)], voxel=0.006, smooth=1, lump=0, tris=16)
        part(p, '#4fb236', [cyl((x, y + 0.005, z / 2), 0.009, 0.009, z, seg=6)], voxel=0.006, smooth=1, lump=0, tris=20)

p = prop('tomb_round')
part(p, LIL, [box((0, 0, 0.32), (0.64, 0.2, 0.64)), cyl((0, 0, 0.64), 0.32, 0.32, 0.2, rot=(math.pi / 2, 0, 0), seg=28)],
     voxel=0.018, smooth=8, lump=0.025, lump_scale=0.22, tris=520, cut_below=-0.02)
part(p, LIL2, [box((0, 0, 0.05), (0.84, 0.34, 0.14))], voxel=0.02, smooth=6, lump=0.02, tris=200, cut_below=-0.02)
part(p, LIL3, [box((0, -0.1, 0.6), (0.3, 0.04, 0.05)), box((0, -0.1, 0.6), (0.05, 0.04, 0.3))], voxel=0.012, smooth=3, lump=0.006, tris=120)
part(p, MOSS, [sphere((-0.18, 0, 0.9), (0.14, 0.11, 0.05)), sphere((-0.05, 0.01, 0.96), (0.1, 0.1, 0.04))], voxel=0.012, smooth=4, lump=0.01, tris=120)

p = prop('tomb_cross')
part(p, BLU, [box((0, 0, 0.52), (0.2, 0.17, 0.98)), box((0, 0, 0.7), (0.66, 0.17, 0.19))], voxel=0.016, smooth=7, lump=0.02, tris=420, cut_below=-0.02)
part(p, BLU2, [sphere((0, 0, 0.0), (0.36, 0.26, 0.14))], voxel=0.02, smooth=5, lump=0.025, tris=160, cut_below=-0.02)
tomb_flowers(p, [(0.24, -0.15, 0.12), (-0.2, -0.17, 0.1)], '#ff86b6')

p = prop('tomb_obelisk')
part(p, '#b3b6ea', [cyl((0, 0, 0.5), 0.17, 0.11, 0.8, rot=(0, 0, math.pi / 4), seg=4), cyl((0, 0, 0.97), 0.13, 0.0, 0.18, rot=(0, 0, math.pi / 4), seg=4)],
     voxel=0.014, smooth=5, lump=0.015, tris=300, cut_below=-0.02)
part(p, '#979ad4', [box((0, 0, 0.08), (0.42, 0.42, 0.16))], voxel=0.018, smooth=5, lump=0.015, tris=160, cut_below=-0.02)
part(p, MOSS, [sphere((0.12, -0.14, 0.17), (0.12, 0.09, 0.05))], voxel=0.012, smooth=3, lump=0.01, tris=60)

p = prop('tomb_cracked')
part(p, '#aea2d2', [box((0, 0, 0.24), (0.66, 0.21, 0.5))], voxel=0.018, smooth=7, lump=0.025, tris=300, cut_below=-0.02)
part(p, '#aea2d2', [box((0, 0, 0.64), (0.66, 0.21, 0.2)), cyl((0, 0, 0.74), 0.33, 0.33, 0.21, rot=(math.pi / 2, 0, 0), seg=28)],
     voxel=0.018, smooth=7, lump=0.025, tris=320, seed=11, matname='c_aea2d2')
# tilt the broken top piece
top = p.children[-1]
top.matrix_parent_inverse.identity()
top.rotation_euler = (0, math.radians(-13), 0); top.location = (0.05, 0, 0.03)
part(p, '#8f84b8', [box((0, 0, 0.04), (0.82, 0.32, 0.12))], voxel=0.02, smooth=5, lump=0.02, tris=180, cut_below=-0.02)
tomb_flowers(p, [(-0.3, -0.18, 0.1)], '#ffd23f')

p = prop('tomb_heart')
part(p, '#c3b2ec', [box((0, 0, 0.27), (0.9, 0.22, 0.54)), sphere((0, 0, 0.52), (0.45, 0.11, 0.26))], voxel=0.018, smooth=8, lump=0.025, lump_scale=0.22, tris=480, cut_below=-0.02)
part(p, '#a796d6', [box((0, 0, 0.04), (1.04, 0.34, 0.12))], voxel=0.02, smooth=6, lump=0.02, tris=200, cut_below=-0.02)
part(p, '#ff8fb8', [sphere((-0.055, -0.115, 0.5), (0.075, 0.03, 0.07)), sphere((0.055, -0.115, 0.5), (0.075, 0.03, 0.07)),
                    box((0, -0.115, 0.455), (0.1, 0.03, 0.1), rot=(0, math.pi / 4, 0))], voxel=0.008, smooth=3, lump=0, tris=140)
tomb_flowers(p, [(0.36, -0.2, 0.1), (0.25, -0.22, 0.08)], '#ffffff')

# dirt mound in front of the stone (where enemies climb out)
p = prop('mound')
part(p, '#b97447', [sphere((0, 0, -0.02), (0.44, 0.32, 0.13)), sphere((0.16, 0.06, 0.0), (0.22, 0.18, 0.1)), sphere((-0.18, -0.05, 0.0), (0.2, 0.18, 0.09))],
     voxel=0.02, smooth=6, lump=0.03, lump_scale=0.12, tris=260, cut_below=-0.015)
part(p, '#cf8f5c', [sphere((U(-0.25, 0.25), U(-0.2, 0.15), 0.08), U(0.035, 0.05)) for _ in range(6)], voxel=0.01, smooth=2, lump=0.008, tris=150)

# ------------------------------------------------------------------ trees and bushes
TRUNK, TRUNK2 = '#b0703f', '#9a5f35'
p = prop('tree_lolly')
part(p, TRUNK, capsule((0, 0, -0.1), (0.05, 0.03, 0.9), 0.2, 0.13) + capsule((0.05, 0.03, 0.9), (-0.02, 0, 1.5), 0.13, 0.1) +
     [sphere((0, 0, 0), (0.3, 0.3, 0.12))], voxel=0.03, smooth=5, lump=0.03, tris=260, cut_below=-0.02)
canopy = [((0, 0, 1.85), 0.82), ((0.55, 0.05, 1.6), 0.55), ((-0.5, -0.05, 1.62), 0.58), ((0.12, -0.12, 2.38), 0.55), ((-0.2, 0.2, 2.2), 0.5)]
part(p, '#5dbb3c', [sphere(c, r, seg=24) for c, r in canopy], voxel=0.04, smooth=6, lump=0.05, lump_scale=0.35, tris=900)
part(p, '#ff5a4f', [sphere(on_sphere(canopy[i][0], canopy[i][1], th, ph, 0.97), 0.075) for i, th, ph in
                    [(0, -0.5, 0.1), (0, 0.4, -0.25), (1, 0.6, 0.0), (2, -0.6, -0.1), (3, 0.2, 0.3), (0, 0.0, 0.45), (2, -1.4, 0.2)]],
     voxel=0.012, smooth=3, lump=0.005, tris=260)

p = prop('tree_cloud')
part(p, TRUNK2, capsule((0, 0, -0.1), (0, 0, 1.0), 0.22, 0.15) + capsule((0, 0, 0.95), (0.35, 0, 1.45), 0.1, 0.07) + capsule((0, 0, 0.9), (-0.3, 0.05, 1.5), 0.1, 0.07)
     + [sphere((0, 0, 0), (0.32, 0.32, 0.12))], voxel=0.03, smooth=5, lump=0.03, tris=300, cut_below=-0.02)
cl = [((0, 0, 1.7), 0.62), ((0.62, 0.0, 1.55), 0.5), ((-0.62, 0.05, 1.58), 0.52), ((0.3, -0.1, 2.12), 0.5), ((-0.32, 0.1, 2.1), 0.5), ((0.95, 0.1, 1.85), 0.35), ((-0.95, 0, 1.9), 0.36)]
part(p, '#7fd04a', [sphere(c, r, seg=24) for c, r in cl], voxel=0.04, smooth=6, lump=0.05, lump_scale=0.35, tris=900)

p = prop('tree_cone')
part(p, TRUNK, capsule((0, 0, -0.1), (0, 0, 0.7), 0.16, 0.12) + [sphere((0, 0, 0), (0.24, 0.24, 0.1))], voxel=0.025, smooth=4, lump=0.02, tris=160, cut_below=-0.02)
part(p, '#47a83c', [cyl((0, 0, 0.95), 0.72, 0.18, 0.75, seg=20), cyl((0, 0, 1.55), 0.58, 0.12, 0.7, seg=20), cyl((0, 0, 2.1), 0.42, 0.04, 0.65, seg=20), sphere((0, 0, 2.45), 0.09)],
     voxel=0.035, smooth=8, lump=0.035, lump_scale=0.3, tris=700)

def bush(name, blobs, col, flower):
    p = prop(name)
    part(p, col, [sphere(c, r, seg=20) for c, r in blobs], voxel=0.03, smooth=6, lump=0.035, lump_scale=0.25, tris=520, cut_below=-0.02)
    pts = []
    for _ in range(9):
        c, r = R.choice(blobs)
        pts.append(sphere(on_sphere(c, r, U(-1.3, 1.3), U(-0.1, 0.9), 0.98), 0.045, (1, 1, 0.8)))
    if flower: part(p, flower, pts, voxel=0.01, smooth=2, lump=0.004, tris=300)
bush('bush_a', [((0, 0, 0.28), 0.4), ((0.38, 0.05, 0.22), 0.3), ((-0.36, -0.02, 0.22), 0.3), ((0.05, 0.05, 0.55), 0.28)], '#66c043', '#ff9cc8')
bush('bush_b', [((0, 0, 0.22), 0.32), ((0.3, 0.0, 0.18), 0.24), ((-0.1, 0.1, 0.42), 0.22)], '#78cc48', '#fff6e8')

# ------------------------------------------------------------------ fence segment (2.0 long along X)
p = prop('fence')
pk = []
for i, x in enumerate([-0.8, -0.4, 0.0, 0.4, 0.8]):
    h = 0.58 + U(-0.04, 0.04)
    rot = (U(-0.05, 0.05), U(-0.08, 0.08), U(-0.03, 0.03))
    pk.append(box((x, 0, h / 2 - 0.05), (0.15, 0.06, h), rot))
    pk.append(sphere((x + rot[1] * h / 2, 0, h - 0.05), (0.075, 0.03, 0.075)))
part(p, '#fff3dc', pk, voxel=0.016, smooth=5, lump=0.012, lump_scale=0.15, tris=520, cut_below=-0.02)
part(p, '#f1d6ae', [box((0, 0.055, 0.17), (2.02, 0.05, 0.075), (0.0, 0.01, 0.0)), box((0, 0.055, 0.42), (2.02, 0.05, 0.075), (0, -0.012, 0))],
     voxel=0.016, smooth=4, lump=0.01, tris=220)

# ------------------------------------------------------------------ mushrooms (original: tall cream stems, coral caps, cream freckles)
p = prop('mushrooms')
for (x, y, s) in [(0, 0, 1.0), (0.16, 0.08, 0.7), (-0.12, 0.1, 0.55)]:
    h = 0.2 * s
    part(p, '#fff0d8', capsule((x, y, -0.02), (x + 0.01, y, h), 0.05 * s, 0.04 * s), voxel=0.008, smooth=3, lump=0.004, tris=80, cut_below=-0.02)
    cap = ((x + 0.01, y, h + 0.02 * s), (0.15 * s, 0.15 * s, 0.09 * s))
    part(p, '#f24b3f', [sphere(cap[0], cap[1])], voxel=0.008, smooth=4, lump=0.006, tris=140)
    dots = []
    for k in range(5):
        th, ph = U(0, 6.28), U(0.3, 1.1)
        c, r = cap
        dots.append(sphere((c[0] + r[0] * math.cos(ph) * math.cos(th), c[1] + r[1] * math.cos(ph) * math.sin(th), c[2] + r[2] * math.sin(ph)), 0.022 * s, (1, 1, 0.6)))
    part(p, '#fff4e0', dots, voxel=0.006, smooth=1, lump=0, tris=120)

# ------------------------------------------------------------------ lantern on a post (glass uses the 'glow' material)
p = prop('lantern')
part(p, '#9c6a45', [box((0, 0, 0.42), (0.09, 0.09, 0.9)), sphere((0, 0, 0), (0.14, 0.14, 0.06))], voxel=0.014, smooth=4, lump=0.01, tris=160, cut_below=-0.02)
part(p, '#3d5a7a', [box((0, 0, 0.9), (0.24, 0.24, 0.04)), cyl((0, 0, 1.2), 0.19, 0.03, 0.14, rot=(0, 0, math.pi / 4), seg=4), sphere((0, 0, 1.29), 0.035)] +
     [box((sx * 0.1, sy * 0.1, 1.03), (0.03, 0.03, 0.24)) for sx in (-1, 1) for sy in (-1, 1)], voxel=0.012, smooth=3, lump=0.006, tris=320)
part(p, '#ffd36b', [box((0, 0, 1.03), (0.17, 0.17, 0.22))], voxel=0.012, smooth=3, lump=0, tris=80, matname='glow')

# ------------------------------------------------------------------ garden
p = prop('carrot')
part(p, '#ff8a26', [sphere((0, 0, 0.0), (0.075, 0.075, 0.09)), sphere((0, 0, 0.05), (0.06, 0.06, 0.04))], voxel=0.01, smooth=3, lump=0.006, tris=90, cut_below=-0.03)
lv = []
for k in range(4):
    th = k * 1.6 + U(-0.3, 0.3)
    lv += capsule((0, 0, 0.06), (0.09 * math.sin(th), 0.09 * math.cos(th), 0.24 + U(-0.03, 0.04)), 0.022, 0.03, seg=8)
part(p, '#55bd38', lv, voxel=0.01, smooth=3, lump=0.006, tris=200)

p = prop('cabbage')
part(p, '#d2f08e', [sphere((0, 0, 0.13), (0.15, 0.15, 0.14))], voxel=0.012, smooth=3, lump=0.012, lump_scale=0.06, tris=160)
outer = []
for k in range(6):
    th = k * math.pi / 3 + U(-0.2, 0.2)
    outer.append(sphere((0.13 * math.sin(th), 0.13 * math.cos(th), 0.09), (0.13, 0.05, 0.12), rot=(0.5, 0, -th)))
part(p, '#8fd458', outer, voxel=0.012, smooth=4, lump=0.012, lump_scale=0.08, tris=320, cut_below=-0.02)

p = prop('pumpkin')
ribs = []
for k in range(7):
    th = k * 2 * math.pi / 7
    ribs.append(sphere((0.11 * math.sin(th), 0.11 * math.cos(th), 0.15), (0.13, 0.13, 0.15), rot=(0, 0, -th)))
part(p, '#ff9a2e', ribs, voxel=0.014, smooth=3, lump=0.008, tris=420, cut_below=-0.02)
part(p, '#6b8f38', capsule((0, 0, 0.26), (0.04, 0.02, 0.36), 0.03, 0.022, seg=8), voxel=0.01, smooth=2, lump=0, tris=60)
part(p, '#5cbf3a', [sphere((0.14, -0.06, 0.29), (0.11, 0.07, 0.025), rot=(0.2, 0.3, 0.5))], voxel=0.01, smooth=3, lump=0.004, tris=80)

p = prop('scarecrow')
part(p, '#a26f45', [box((0, 0, 0.6), (0.07, 0.07, 1.24)), box((0, 0.02, 0.98), (0.95, 0.06, 0.06))], voxel=0.016, smooth=3, lump=0.01, tris=160, cut_below=-0.02)
part(p, '#5c8fe6', [box((0, 0, 0.88), (0.34, 0.2, 0.42)), box((0, 0, 0.98), (0.78, 0.14, 0.13))], voxel=0.02, smooth=5, lump=0.02, tris=320)
part(p, '#f6c451', [sphere((sx * 0.43, 0, 0.98), (0.07, 0.05, 0.05)) for sx in (-1, 1)] + [sphere((sx * 0.08, -0.02, 0.64), (0.04, 0.04, 0.07)) for sx in (-1, 1)],
     voxel=0.01, smooth=3, lump=0.006, tris=160)
part(p, '#ff6f7a', [box((0.08, -0.105, 0.82), (0.11, 0.02, 0.1), (0, 0.2, 0))], voxel=0.01, smooth=2, lump=0.003, tris=40)
part(p, '#f3d29a', [sphere((0, 0, 1.28), 0.16)], voxel=0.014, smooth=4, lump=0.01, tris=220)
part(p, '#2f2a36', [sphere((sx * 0.06, -0.145, 1.3), 0.022) for sx in (-1, 1)], voxel=0.006, smooth=1, lump=0, tris=40)
part(p, '#e9a93a', [cyl((0, 0, 1.38), 0.27, 0.27, 0.03, seg=24), cyl((0, 0, 1.47), 0.13, 0.1, 0.16, seg=16)], voxel=0.014, smooth=3, lump=0.008, tris=220)

p = prop('can')
part(p, '#46b4cc', [cyl((0, 0, 0.12), 0.13, 0.12, 0.24, seg=20)] + capsule((0.1, 0, 0.08), (0.3, 0, 0.26), 0.03, 0.022, seg=8) +
     capsule((-0.12, 0, 0.18), (-0.12, 0, 0.28), 0.018) + capsule((-0.12, 0, 0.28), (0.0, 0, 0.32), 0.018) + capsule((0.0, 0, 0.32), (0.06, 0, 0.24), 0.018),
     voxel=0.01, smooth=3, lump=0.006, tris=360, cut_below=-0.02)
part(p, '#2f8fb0', [cyl((0.31, 0, 0.27), 0.045, 0.03, 0.04, rot=(0, -0.9, 0), seg=12)], voxel=0.008, smooth=2, lump=0, tris=60)

p = prop('bed')
part(p, '#8c5434', [box((0, 0, 0.02), (2.9, 1.15, 0.16))], voxel=0.03, smooth=6, lump=0.02, lump_scale=0.2, tris=360, cut_below=-0.02)
part(p, '#a2643c', [capsule((-1.25, y, 0.1), (1.25, y, 0.1), 0.09, seg=10) for y in (-0.33, 0.0, 0.33)], voxel=0.025, smooth=4, lump=0.025, lump_scale=0.15, tris=360)
part(p, '#d9a066', [box((0, -0.62, 0.06), (3.1, 0.12, 0.14)), box((0, 0.62, 0.06), (3.1, 0.12, 0.14)), box((-1.5, 0, 0.06), (0.12, 1.3, 0.14)), box((1.5, 0, 0.06), (0.12, 1.3, 0.14))],
     voxel=0.025, smooth=5, lump=0.015, tris=420, cut_below=-0.02)

# ------------------------------------------------------------------ small stuff for instancing (white = tinted per instance)
p = prop('border_pebble')
part(p, '#ffffff', [sphere((0, 0, 0.035), (0.12, 0.1, 0.085), seg=12)], voxel=0.014, smooth=3, lump=0.012, lump_scale=0.06, tris=70, cut_below=-0.02)
p = prop('pebble')
part(p, '#ffffff', [sphere((0, 0, 0), (0.1, 0.08, 0.06), seg=10)], voxel=0.014, smooth=2, lump=0.015, lump_scale=0.05, tris=36, cut_below=-0.03)

def tuft(name, strands, r0, tris):
    p = prop(name)
    pr = []
    for (th, lean, h) in strands:
        dx, dy = math.sin(th), -math.cos(th)
        a = (dx * 0.02, dy * 0.02, -0.02)
        m = (dx * (0.02 + lean * 0.35), dy * (0.02 + lean * 0.35), h * 0.55)
        b = (dx * (0.02 + lean), dy * (0.02 + lean), h)
        pr += capsule(a, m, r0, r0 * 0.85, seg=8) + capsule(m, b, r0 * 0.85, r0 * 0.95, seg=8)
    part(p, '#ffffff', pr, voxel=r0 * 0.4, smooth=4, lump=0.003, lump_scale=0.05, tris=tris, cut_below=-0.01)

tuft('tuft_a', [(0, 0.03, 0.24), (1.3, 0.07, 0.2), (2.5, 0.06, 0.22), (3.8, 0.08, 0.18), (5.1, 0.06, 0.21)], 0.032, 120)
tuft('tuft_b', [(0.4, 0.05, 0.17), (2.4, 0.06, 0.15), (4.4, 0.05, 0.16)], 0.036, 80)
p = prop('tuft_c')
part(p, '#ffffff', [sphere((0, 0, 0.02), (0.075, 0.075, 0.075)), sphere((0.07, 0.03, 0.01), 0.055), sphere((-0.05, 0.05, 0.01), 0.05)], voxel=0.014, smooth=3, lump=0.006, lump_scale=0.05, tris=56, cut_below=-0.01)

def flower(name, petal, centre, kind):
    p = prop(name)
    h = 0.2 if kind == 'daisy' else 0.17
    part(p, '#4fb236', capsule((0, 0, -0.02), (0.01, 0, h), 0.011, 0.009, seg=6) + [sphere((0.04, 0, 0.06), (0.05, 0.02, 0.014), rot=(0, -0.5, 0))],
         voxel=0.006, smooth=2, lump=0, tris=60, cut_below=-0.01)
    if kind == 'daisy':
        pts = [sphere((0.01 + 0.045 * math.cos(k * 1.0472), 0.045 * math.sin(k * 1.0472), h), (0.035, 0.035, 0.013), rot=(0, 0, k * 1.0472)) for k in range(6)]
        part(p, petal, pts, voxel=0.007, smooth=2, lump=0, tris=120)
        part(p, centre, [sphere((0.01, 0, h + 0.012), (0.026, 0.026, 0.018))], voxel=0.006, smooth=1, lump=0, tris=36)
    else:
        part(p, petal, [sphere((0.01, 0, h + 0.03), (0.045, 0.045, 0.05))] + [sphere((0.01 + 0.03 * math.cos(k * 2.09), 0.03 * math.sin(k * 2.09), h + 0.065), 0.025) for k in range(3)],
             voxel=0.007, smooth=2, lump=0, tris=110)
flower('flower_daisy', '#ffffff', '#ffd23a', 'daisy')
flower('flower_tulip', '#ff7fb0', None, 'tulip')
flower('flower_sun', '#ffd83a', '#ff9a2e', 'daisy')

tri_report()
export(OUT)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
