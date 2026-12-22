# Bonestomp v8 vegetation: nicer stylised clay trees and bushes for the meadow, and burned trees,
# charred shrubs, ember rocks and obsidian shards for the experimental lava map.
# Run: /home/user/bpyenv/bin/python blender/world_trees.py  -> assets/blender/world_trees.glb
# then: python3 tools/glb2js.py assets/blender/world_trees.glb
# Same conventions as world_props.py: each prop is an Empty (named), children are single-colour clay
# pieces; the game merges a prop's pieces into one vertex-coloured geometry. Material names starting
# with 'glow' are emissive embers (the game makes them glow, lava map only), 'leaf*' pieces get a soft
# top-light / noise colour variation in the game, everything else is matte clay.
#
# Props (Blender: Z up, -Y = front toward the game camera; origin = trunk foot on the ground):
#   tree_oak, tree_apple     round deciduous trees: trunk with root flare, forked limbs, layered leaf clumps
#   tree_pine                a pine with stacked drooping tiers on a straight trunk
#   tree_birch               slender pale trunk with dark marks, tall airy yellow-green crown
#   bush_leafy, bush_berry, bush_flower   short woody stem + branches carrying clustered leaf balls
#   tree_burnt_a, tree_burnt_b, tree_burnt_pine   charred trunks with bare twisted branches, ember cracks
#   shrub_burnt              dead twiggy shrub on a charred lump, a few coals
#   rock_ember               a cluster of dark basalt rocks with glowing fissures
#   obsidian                 small cluster of black glassy shards (instanced; replaces flowers on the lava map)
#   ash_tuft                 a dry, spiky dead grass tuft (white = tinted per instance)
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from world_lib import *

reset()
R = random.Random(808)
U = lambda a, b: R.uniform(a, b)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'blender', 'world_trees.glb')

BARK, BARK2, BARK_D = '#9a6238', '#83532f', '#6e4428'


def add(a, b, k=1.0):
    return (a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k)


def norm(v):
    l = math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2) or 1
    return (v[0] / l, v[1] / l, v[2] / l)


def limb(a, b, r0, r1, bend=0.0, seg=3, rs=None):
    """a slightly bent tapered branch made of a few capsules"""
    rs = rs or R
    pts = [a]
    for k in range(1, seg):
        t = k / seg
        p = (a[0] + (b[0] - a[0]) * t + rs.uniform(-bend, bend), a[1] + (b[1] - a[1]) * t + rs.uniform(-bend, bend), a[2] + (b[2] - a[2]) * t + rs.uniform(-bend * 0.5, bend * 0.5))
        pts.append(p)
    pts.append(b)
    out = []
    for k in range(seg):
        out += capsule(pts[k], pts[k + 1], r0 + (r1 - r0) * k / seg, r0 + (r1 - r0) * (k + 1) / seg, seg=10)
    return out


def roots(base_r, n, z=0.02, length=0.32, rs=None):
    rs = rs or R
    out = []
    a0 = rs.uniform(0, 6.28)
    for k in range(n):
        a = a0 + k * 6.283 / n + rs.uniform(-0.3, 0.3)
        d = (math.cos(a), math.sin(a))
        out += capsule((d[0] * base_r * 0.35, d[1] * base_r * 0.35, z + 0.2), (d[0] * (base_r + length * 0.6), d[1] * (base_r + length * 0.6), z - 0.03), base_r * 0.5, base_r * 0.26, seg=10)
    return out


def clump(c, r, n, rs=None, flat=0.8, small=(0.45, 0.62)):
    """a leaf clump: one core ball and n smaller balls on its surface (reads as foliage, not a blob)"""
    rs = rs or R
    out = [sphere(c, r * 0.82, (1, 1, flat), seg=18)]
    for k in range(n):
        th, ph = rs.uniform(0, 6.283), rs.uniform(-0.35, 1.25)
        rr = r * rs.uniform(*small)
        p = (c[0] + r * 0.78 * math.cos(ph) * math.cos(th), c[1] + r * 0.78 * math.cos(ph) * math.sin(th), c[2] + r * 0.78 * flat * math.sin(ph))
        out.append(sphere(p, rr, (1, 1, 0.85), seg=14))
    return out


def leaves(p, col, prims, tris, name='leaf', voxel=0.032, lump=0.03):
    return part(p, col, prims, voxel=voxel, smooth=3, lump=lump, lump_scale=0.16, tris=tris, matname=name + col[1:])


# ------------------------------------------------------------------ round deciduous trees
def oak(name, s, seed, apples=False, greens=('#3f8f34', '#56a63c', '#74bd48')):
    rs = random.Random(seed)
    p = prop(name)
    top = (rs.uniform(-0.04, 0.04), rs.uniform(-0.04, 0.04), 0.82 * s)
    wood = capsule((0, 0, -0.1), top, 0.2 * s, 0.14 * s, seg=14) + roots(0.2 * s, 5, rs=rs) + [sphere((0, 0, 0.02), (0.26 * s, 0.26 * s, 0.1 * s))]
    # forked limbs
    ends = []
    a0 = rs.uniform(0, 6.28)
    nl = 4
    for k in range(nl):
        a = a0 + k * 6.283 / nl + rs.uniform(-0.35, 0.35)
        reach = rs.uniform(0.48, 0.62) * s
        e = (top[0] + math.cos(a) * reach, top[1] + math.sin(a) * reach, top[2] + rs.uniform(0.45, 0.65) * s)
        wood += limb(top, e, 0.11 * s, 0.055 * s, bend=0.05 * s, rs=rs)
        ends.append(e)
        # a twig off each limb
        m = add(top, (e[0] - top[0], e[1] - top[1], e[2] - top[2]), 0.55)
        tw = (m[0] + math.cos(a + 1.2) * 0.25 * s, m[1] + math.sin(a + 1.2) * 0.25 * s, m[2] + 0.28 * s)
        wood += limb(m, tw, 0.05 * s, 0.028 * s, bend=0.02 * s, seg=2, rs=rs)
    lead = (top[0] + rs.uniform(-0.05, 0.05), top[1] + rs.uniform(-0.05, 0.05), top[2] + 0.85 * s)
    wood += limb(top, lead, 0.12 * s, 0.06 * s, bend=0.04 * s, rs=rs)
    part(p, BARK, wood, voxel=0.024 * s, smooth=4, lump=0.02, lump_scale=0.12, tris=700, cut_below=-0.02)
    # bark texture: a few darker vertical strips pressed into the trunk
    strips = []
    for k in range(6):
        a = k * 1.05 + rs.uniform(-0.2, 0.2)
        z0 = rs.uniform(0.08, 0.3) * s
        strips += capsule((math.cos(a) * 0.17 * s, math.sin(a) * 0.17 * s, z0), (math.cos(a) * 0.14 * s, math.sin(a) * 0.14 * s, z0 + rs.uniform(0.25, 0.45) * s), 0.022 * s, 0.016 * s, seg=6)
    part(p, BARK_D, strips, voxel=0.014 * s, smooth=2, lump=0.006, tris=220)
    # leaf clumps: lower ring (dark), limb ends (mid), crown top (light)
    low, mid, hi = [], [], []
    for e in ends:
        mid += clump((e[0], e[1], e[2] + 0.12 * s), rs.uniform(0.36, 0.42) * s, 7, rs)
    for k in range(4):
        a = a0 + (k + 0.5) * 6.283 / 4
        c = (top[0] + math.cos(a) * 0.5 * s, top[1] + math.sin(a) * 0.5 * s, top[2] + 0.42 * s)
        low += clump(c, rs.uniform(0.3, 0.36) * s, 6, rs, flat=0.7)
    hi += clump((lead[0], lead[1], lead[2] + 0.1 * s), 0.42 * s, 8, rs)
    for k in range(3):
        a = a0 + k * 2.09 + 0.6
        hi += clump((lead[0] + math.cos(a) * 0.36 * s, lead[1] + math.sin(a) * 0.36 * s, lead[2] - 0.12 * s), 0.3 * s, 6, rs)
    leaves(p, greens[0], low, 560)
    leaves(p, greens[1], mid, 900)
    leaves(p, greens[2], hi, 720)
    if apples:
        pts = []
        for k in range(10):
            c = rs.choice(ends + [lead])
            th, ph = rs.uniform(0, 6.28), rs.uniform(-0.6, 0.5)
            r = 0.5 * s
            pts.append(sphere((c[0] + r * math.cos(ph) * math.cos(th), c[1] + r * math.cos(ph) * math.sin(th), c[2] + 0.12 * s + r * math.sin(ph)), 0.07 * s))
        part(p, '#e8443a', pts, voxel=0.012, smooth=2, lump=0.004, tris=220)
    return p


oak('tree_oak', 1.0, 11)
oak('tree_apple', 0.95, 23, apples=True, greens=('#448f36', '#5aaa3e', '#7cc24c'))

# ------------------------------------------------------------------ pine with stacked tiers
def pine(name, s, seed, cols=('#2e6e45', '#3d8550', '#4f9a58')):
    rs = random.Random(seed)
    p = prop(name)
    H = 2.65 * s
    part(p, BARK2, capsule((0, 0, -0.1), (0, 0, H * 0.9), 0.15 * s, 0.05 * s, seg=12) + roots(0.15 * s, 4, rs=rs) + [sphere((0, 0, 0.02), (0.2 * s, 0.2 * s, 0.08 * s))],
         voxel=0.022 * s, smooth=4, lump=0.015, lump_scale=0.12, tris=500, cut_below=-0.02)
    tiers = 5
    groups = [[], [], []]
    for t in range(tiers):
        u = t / (tiers - 1)
        z = (0.55 + u * 1.75) * s
        rad = (0.82 - 0.6 * u) * s
        hgt = (0.62 - 0.18 * u) * s
        tier = [cyl((0, 0, z + hgt * 0.5), rad * 0.55, 0.05 * s, hgt, seg=18)]
        # drooping scalloped rim: lobes hanging down around the skirt
        nlob = int(11 - 4 * u)
        a0 = rs.uniform(0, 6.28)
        for k in range(nlob):
            a = a0 + k * 6.283 / nlob
            tip = (math.cos(a) * rad, math.sin(a) * rad, z - 0.05 * s)
            tier += capsule((math.cos(a) * rad * 0.5, math.sin(a) * rad * 0.5, z + hgt * 0.45), tip, 0.1 * s, 0.12 * s, seg=10)
            tier.append(sphere(tip, (0.15 * s, 0.15 * s, 0.09 * s), seg=12))
        groups[t % 2 if t < tiers - 1 else 2] += tier
    groups[2].append(sphere((0, 0, H + 0.02 * s), 0.08 * s))
    part(p, cols[0], groups[0], voxel=0.03 * s, smooth=4, lump=0.025, lump_scale=0.18, tris=700, matname='leafpine0')
    part(p, cols[1], groups[1], voxel=0.03 * s, smooth=4, lump=0.025, lump_scale=0.18, tris=560, matname='leafpine1')
    part(p, cols[2], groups[2], voxel=0.026 * s, smooth=4, lump=0.02, lump_scale=0.18, tris=260, matname='leafpine2')
    # a few pine cones
    part(p, '#8a5a36', [sphere((math.cos(a) * 0.4 * s, math.sin(a) * 0.4 * s, (0.62 + k * 0.35) * s), (0.04 * s, 0.04 * s, 0.065 * s)) for k, a in enumerate([0.4, 2.6, 4.4, 1.5])],
         voxel=0.01, smooth=2, lump=0.004, tris=120)
    return p


pine('tree_pine', 1.0, 31)

# ------------------------------------------------------------------ birch: slender pale trunk, airy crown
def birch(name, s, seed):
    rs = random.Random(seed)
    p = prop(name)
    top = (0.06 * s, 0.0, 1.25 * s)
    wood = capsule((0, 0, -0.1), (0.03 * s, 0, 0.7 * s), 0.13 * s, 0.1 * s, seg=12) + capsule((0.03 * s, 0, 0.7 * s), top, 0.1 * s, 0.07 * s, seg=12)
    wood += capsule(top, (0.02 * s, 0.03 * s, 2.0 * s), 0.07 * s, 0.035 * s, seg=10)
    wood += roots(0.12 * s, 4, length=0.18, rs=rs) + [sphere((0, 0, 0.02), (0.17 * s, 0.17 * s, 0.07 * s))]
    ends = []
    for k in range(5):
        a = k * 1.26 + rs.uniform(-0.3, 0.3)
        z0 = (0.95 + 0.18 * k) * s
        b0 = (0.04 * s, 0, z0)
        e = (math.cos(a) * rs.uniform(0.32, 0.42) * s, math.sin(a) * rs.uniform(0.28, 0.4) * s, z0 + rs.uniform(0.3, 0.45) * s)
        wood += limb(b0, e, 0.045 * s, 0.022 * s, bend=0.03 * s, seg=2, rs=rs)
        ends.append(e)
    part(p, '#efe9dc', wood, voxel=0.018 * s, smooth=4, lump=0.012, lump_scale=0.1, tris=520, cut_below=-0.02)
    marks = []
    for k in range(14):
        a = rs.uniform(0, 6.28)
        z = rs.uniform(0.15, 1.7) * s
        r = (0.12 - 0.045 * z / (1.7 * s)) * s
        marks.append(sphere((math.cos(a) * r, math.sin(a) * r, z), (0.05 * s, 0.05 * s, 0.018 * s), rot=(0, 0, a)))
    part(p, '#3b3530', marks, voxel=0.01, smooth=2, lump=0.003, tris=300)
    lo, hi = [], []
    for e in ends:
        lo += clump((e[0], e[1], e[2] + 0.06 * s), rs.uniform(0.32, 0.37) * s, 7, rs, flat=1.05)
    for k in range(4):
        hi += clump((rs.uniform(-0.2, 0.2) * s, rs.uniform(-0.2, 0.2) * s, (1.75 + 0.2 * k) * s), (0.4 - 0.05 * k) * s, 7, rs, flat=1.05)
    leaves(p, '#7fb43f', lo, 640)
    leaves(p, '#a2c853', hi, 560)
    return p


birch('tree_birch', 1.0, 41)

# ------------------------------------------------------------------ bushes: woody stem + leaf balls
def bush(name, s, seed, green, green2, extra=None):
    rs = random.Random(seed)
    p = prop(name)
    wood = capsule((0, 0, -0.05), (0, 0, 0.16 * s), 0.07 * s, 0.06 * s, seg=10) + [sphere((0, 0, 0.0), (0.1 * s, 0.1 * s, 0.04 * s))]
    balls = []
    n = 5
    a0 = rs.uniform(0, 6.28)
    for k in range(n):
        a = a0 + k * 6.283 / n + rs.uniform(-0.3, 0.3)
        r = rs.uniform(0.3, 0.42) * s
        e = (math.cos(a) * r, math.sin(a) * r * 0.9, rs.uniform(0.32, 0.44) * s)
        wood += limb((0, 0, 0.14 * s), e, 0.04 * s, 0.022 * s, bend=0.02 * s, seg=2, rs=rs)
        balls.append((e, rs.uniform(0.2, 0.25) * s))
    balls.append(((0, 0, 0.58 * s), 0.24 * s))
    balls.append(((rs.uniform(-0.12, 0.12) * s, rs.uniform(-0.1, 0.1) * s, 0.42 * s), 0.22 * s))
    part(p, BARK_D, wood, voxel=0.016 * s, smooth=3, lump=0.01, tris=220, cut_below=-0.02)
    lo, hi = [], []
    for i, (c, r) in enumerate(balls):
        (hi if c[2] > 0.45 * s else lo).extend(clump(c, r, 6, rs, flat=0.88))
    leaves(p, green, lo, 560, voxel=0.024 * s, lump=0.02)
    leaves(p, green2, hi, 440, voxel=0.024 * s, lump=0.02)
    if extra:
        col, rr, cnt = extra
        pts = []
        for k in range(cnt):
            c, r = rs.choice(balls)
            th, ph = rs.uniform(0, 6.28), rs.uniform(-0.2, 1.0)
            pts.append(sphere((c[0] + r * 1.12 * math.cos(ph) * math.cos(th), c[1] + r * 1.12 * math.cos(ph) * math.sin(th), c[2] + r * 1.0 * math.sin(ph)), rr * s, (1, 1, 0.85)))
        part(p, col, pts, voxel=0.009, smooth=2, lump=0.003, tris=260)
    return p


bush('bush_leafy', 1.0, 51, '#4b9a3a', '#66b244')
bush('bush_berry', 0.95, 52, '#3f8a3c', '#529f42', ('#d8323e', 0.05, 22))
bush('bush_flower', 0.9, 53, '#5aa840', '#74bd4c', ('#ff9cc8', 0.06, 20))

# ------------------------------------------------------------------ lava map: burned trees
CHAR, CHAR2, ASH, EMBER = '#2a2321', '#3a302c', '#6a605a', '#ff7a1e'


def gnarl(a, d, length, r0, depth, rs, wood, tips, twist=0.5):
    """recursive twisted bare branch from a along direction d"""
    segs = 3
    p = a
    dd = d
    for k in range(segs):
        dd = norm((dd[0] + rs.uniform(-twist, twist), dd[1] + rs.uniform(-twist, twist), dd[2] + rs.uniform(-0.15, 0.3)))
        q = add(p, dd, length / segs)
        r_a = r0 * (1 - 0.55 * k / segs)
        r_b = r0 * (1 - 0.55 * (k + 1) / segs)
        wood += capsule(p, q, r_a, max(0.012, r_b), seg=8)
        p = q
    tips.append(p)
    if depth > 0:
        nch = 2 if depth > 1 else rs.choice([1, 2])
        for c in range(nch):
            side = norm((dd[0] + rs.uniform(-0.9, 0.9), dd[1] + rs.uniform(-0.9, 0.9), dd[2] + rs.uniform(0.0, 0.5)))
            gnarl(p, side, length * rs.uniform(0.55, 0.7), r0 * 0.5, depth - 1, rs, wood, tips, twist)


def burnt_tree(name, s, seed, kind='a'):
    rs = random.Random(seed)
    p = prop(name)
    wood, tips, glow, ash = [], [], [], []
    if kind == 'pine':
        H = 2.3 * s
        wood += capsule((0, 0, -0.1), (0.04 * s, 0.02 * s, H), 0.15 * s, 0.035 * s, seg=12)
        for k in range(9):
            z = (0.6 + 0.19 * k) * s
            a = k * 2.4 + rs.uniform(-0.3, 0.3)
            L = (0.55 - 0.04 * k) * s
            e = (math.cos(a) * L, math.sin(a) * L, z - rs.uniform(0.05, 0.2) * s)
            wood += limb((0.01 * s, 0, z), e, 0.04 * s, 0.015 * s, bend=0.04 * s, seg=2, rs=rs)
            if k % 2 == 0:
                tips.append(e)
    else:
        lean = (rs.uniform(-0.12, 0.12), rs.uniform(-0.08, 0.08))
        top = (lean[0] * s, lean[1] * s, (1.05 if kind == 'a' else 0.75) * s)
        wood += capsule((0, 0, -0.1), (lean[0] * 0.4 * s, lean[1] * 0.4 * s, 0.5 * s), 0.21 * s, 0.16 * s, seg=12)
        wood += capsule((lean[0] * 0.4 * s, lean[1] * 0.4 * s, 0.5 * s), top, 0.16 * s, 0.11 * s, seg=12)
        n = 3 if kind == 'a' else 2
        a0 = rs.uniform(0, 6.28)
        for k in range(n):
            a = a0 + k * 6.283 / n + rs.uniform(-0.4, 0.4)
            d = norm((math.cos(a), math.sin(a), rs.uniform(0.7, 1.3)))
            gnarl(top, d, rs.uniform(0.6, 0.8) * s, 0.09 * s, 2, rs, wood, tips)
        if kind == 'a':                                    # broken-off jagged top
            wood += [cyl(add(top, (0, 0, 0.18 * s)), 0.1 * s, 0.03 * s, 0.36 * s, seg=5)]
        else:                                              # a snapped stub
            wood += [cyl((0.1 * s, 0.0, 0.62 * s), 0.06 * s, 0.02 * s, 0.2 * s, rot=(0, 1.1, 0.3), seg=5)]
    wood += roots(0.2 * s, 5, length=0.3 * s, rs=rs) + [sphere((0, 0, 0.0), (0.27 * s, 0.27 * s, 0.09 * s))]
    part(p, CHAR, wood, voxel=0.02 * s, smooth=3, lump=0.02, lump_scale=0.1, tris=1000, cut_below=-0.02)
    # charred bark plates (slightly lighter, cracked squares) and grey ash dusting on the top sides
    plates = []
    for k in range(16):
        a = rs.uniform(0, 6.28)
        z = rs.uniform(0.05, 0.85) * s
        r = (0.2 - 0.07 * z / s) * s
        plates.append(box((math.cos(a) * r, math.sin(a) * r, z), (0.09 * s, 0.03 * s, 0.11 * s), rot=(0, 0, a + 1.5708)))
    part(p, CHAR2, plates, voxel=0.012 * s, smooth=1, lump=0.004, tris=400)
    for t in tips[:6]:
        ash.append(sphere(t, 0.03 * s, (1, 1, 0.6)))
    ash.append(sphere((0.12 * s, -0.12 * s, 0.07 * s), (0.12 * s, 0.1 * s, 0.04 * s)))
    part(p, ASH, ash, voxel=0.01, smooth=2, lump=0.004, tris=200)
    # glowing ember cracks in the trunk and at a few branch tips (glow material: the game makes it emissive)
    for k in range(5 if kind != 'pine' else 3):
        a = rs.uniform(-2.6, -0.5)                          # mostly on the side the camera sees
        z = rs.uniform(0.12, 0.7) * s
        r = (0.205 - 0.06 * z / s) * s
        glow += capsule((math.cos(a) * r, math.sin(a) * r, z), (math.cos(a + 0.12) * r, math.sin(a + 0.12) * r, z + rs.uniform(0.08, 0.16) * s), 0.018 * s, 0.012 * s, seg=6)
    for t in tips[1:4]:
        glow.append(sphere(t, 0.028 * s))
    part(p, EMBER, glow, voxel=0.008, smooth=1, lump=0.002, tris=260, matname='glow_ember')
    return p


burnt_tree('tree_burnt_a', 1.0, 61, 'a')
burnt_tree('tree_burnt_b', 1.0, 62, 'b')
burnt_tree('tree_burnt_pine', 1.0, 63, 'pine')

# charred dead shrub with coals
p = prop('shrub_burnt')
rs = random.Random(71)
wood, tips = [sphere((0, 0, 0.0), (0.2, 0.18, 0.08))], []
for k in range(6):
    a = k * 1.05 + rs.uniform(-0.3, 0.3)
    gnarl((0, 0, 0.04), norm((math.cos(a) * 0.8, math.sin(a) * 0.8, 1.0)), rs.uniform(0.32, 0.45), 0.035, 1, rs, wood, tips, twist=0.6)
part(p, CHAR, wood, voxel=0.012, smooth=2, lump=0.008, tris=700, cut_below=-0.02)
part(p, '#4a3f3a', [sphere((rs.uniform(-0.22, 0.22), rs.uniform(-0.22, 0.22), 0.02), rs.uniform(0.05, 0.08), (1, 1, 0.6)) for _ in range(5)], voxel=0.012, smooth=2, lump=0.008, tris=200, cut_below=-0.02)
part(p, EMBER, [sphere((rs.uniform(-0.16, 0.16), rs.uniform(-0.2, 0.05), 0.03), rs.uniform(0.03, 0.05), (1, 1, 0.7)) for _ in range(4)] + [sphere(t, 0.018) for t in tips[:4]],
     voxel=0.008, smooth=1, lump=0.002, tris=200, matname='glow_ember')

# basalt rock cluster with glowing fissures
p = prop('rock_ember')
rs = random.Random(72)
rocks = [((0, 0, 0.12), (0.34, 0.28, 0.24)), ((0.32, 0.12, 0.06), (0.2, 0.18, 0.14)), ((-0.28, -0.08, 0.05), (0.18, 0.16, 0.12)), ((0.05, 0.3, 0.05), (0.16, 0.14, 0.1))]
part(p, '#2e2a30', [sphere(c, r, rot=(rs.uniform(-0.3, 0.3), rs.uniform(-0.3, 0.3), rs.uniform(0, 3)), seg=10) for c, r in rocks],
     voxel=0.03, smooth=1, lump=0.05, lump_scale=0.15, tris=600, cut_below=-0.03)
part(p, '#45404a', [sphere((0.02, -0.05, 0.3), (0.2, 0.16, 0.06))], voxel=0.02, smooth=2, lump=0.02, tris=120)
fis = []
for (x0, y0, z0, x1, y1, z1) in [(-0.2, -0.27, 0.06, 0.06, -0.27, 0.26), (0.06, -0.27, 0.26, 0.22, -0.2, 0.18), (0.3, -0.05, 0.03, 0.38, 0.05, 0.12), (-0.3, -0.22, 0.02, -0.22, -0.2, 0.12)]:
    fis += capsule((x0, y0, z0), (x1, y1, z1), 0.022, 0.016, seg=6)
part(p, EMBER, fis, voxel=0.01, smooth=1, lump=0.004, tris=220, matname='glow_ember')

# obsidian shards (black glass, a hint of purple)
p = prop('obsidian')
rs = random.Random(73)
sh = []
for k in range(4):
    a = k * 1.6 + rs.uniform(-0.3, 0.3)
    d = 0.0 if k == 0 else rs.uniform(0.05, 0.09)
    h = rs.uniform(0.1, 0.2) if k else 0.24
    sh.append(cyl((math.cos(a) * d, math.sin(a) * d, h * 0.45), rs.uniform(0.03, 0.045), 0.004, h, rot=(rs.uniform(-0.35, 0.35), rs.uniform(-0.35, 0.35), rs.uniform(0, 3)), seg=5))
part(p, '#2a2234', sh, voxel=0.007, smooth=0, lump=0.002, tris=200, cut_below=-0.02)

# dry ash tuft: thin spiky dead blades (white: tinted per instance)
p = prop('ash_tuft')
rs = random.Random(74)
bl = []
for k in range(7):
    th = k * 0.9 + rs.uniform(-0.2, 0.2)
    lean = rs.uniform(0.04, 0.12)
    h = rs.uniform(0.12, 0.22)
    dx, dy = math.sin(th), -math.cos(th)
    bl += capsule((dx * 0.015, dy * 0.015, -0.02), (dx * lean, dy * lean, h), 0.018, 0.006, seg=6)
part(p, '#ffffff', bl, voxel=0.008, smooth=2, lump=0.002, tris=140, cut_below=-0.01)

tri_report()
export(OUT)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
