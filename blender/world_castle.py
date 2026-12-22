# Bonestomp world v7: the player's toy castle (replaces the treasure hoard) with an authored damage model.
# Run: /home/user/bpyenv/bin/python blender/world_castle.py  -> assets/blender/world_castle.glb
# then: python3 tools/glb2js.py assets/blender/world_castle.glb
# Same conventions as world_props.py: each prop is an Empty, children are single-colour clay pieces.
# Material names: 'glow*' = emissive (lit window), 'gloss*' = glossy toy plastic (roof tiles, flag, finials),
# 'cloth*' = flag cloth (the game flutters those vertices), everything else is matte clay.
#
# Props (Blender: Z up, -Y = front toward the game camera; origin = centre of the castle footprint on the ground):
#   castle_0 .. castle_3   the castle body without roofs/flag for damage states 0 intact, 1 hurt, 2 badly hurt, 3 rubble
#   roof_fl_0, roof_fl_1   front-left tower roof (1 = with a tile hole), origin = roof base centre
#   roof_fr                front-right tower roof (falls off at state 2), origin = roof base centre
#   roof_fr_down           Empty: where/how the fallen front-right roof lies at state 2
#   roof_k                 keep roof, origin = roof base centre
#   flag_0, flag_1, flag_2 flag on the keep roof tip (proud, bent, torn and hanging), origin = pole base
#   flag_3                 broken flag sticking out of the rubble (state 3), origin = pole base
#   brk1_0..2              pieces knocked off at 0 -> 1 (two merlons, a roof tile), origin = their place on the castle
#   brk2_0..4              pieces knocked off at 1 -> 2 (door planks, wall stones)
#   chunk_stone, chunk_tile, chunk_plank   small debris bits (instanced and thrown around by the game)
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from world_lib import *
from world_lib import _xf, _add

reset()
R = random.Random(77)
U = lambda a, b: R.uniform(a, b)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'blender', 'world_castle.glb')

STONE, STONE2, STONE3, BASE = '#e2d7c3', '#c8baa3', '#f0e8d9', '#b5a690'
DARK, CRACK, SCORCH, SOOT = '#3a3038', '#4a3d36', '#7a6d63', '#55493f'
WOOD, WOOD_D, IRON = '#a8642f', '#6b3d1e', '#4a4550'
ROOF, ROOF2, GOLD = '#de6a3a', '#c4552e', '#ffc83d'
FLAG, TEAL = '#ffcd38', '#27a89c'
IVY, IVY2, FLOWER, MOSS, GRASS = '#4c9a3a', '#72c24a', '#ff9ec4', '#7fb446', '#6fae3e'

# ---- layout (Blender coordinates)
FL, FR, KP = (-0.62, -0.32), (0.62, -0.32), (0.0, 0.34)
TR, TH = 0.25, 0.92          # front towers: radius, body height
KR, KH = 0.34, 1.06          # keep
WY, WT, WH = -0.32, 0.17, 0.56   # front wall: centre y, thickness, height
MERL = [-0.43 + 0.143 * i for i in range(7)]   # merlon x positions on the front wall
FRONT = -math.pi / 2         # angle of the front (-Y) on a tower


def cylS(loc, r1, r2, depth, rot=(0, 0, 0), scale=(1, 1, 1), seg=16):
    return ('cyl', _xf(loc, rot, scale), (r1, r2, depth, seg))


def on_cyl(c, r, a, z, out=0.0):
    return (c[0] + (r + out) * math.cos(a), c[1] + (r + out) * math.sin(a), z)


def _mk(name, prims):
    bm = bmesh.new()
    for p in flat(prims): _add(bm, p)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    return o


def cpart(parent, color, prims, cut=None, voxel=0.014, smooth=3, lump=0.008, lump_scale=0.2, tris=600,
          cut_below=None, matname=None, smooth_factor=0.8, seed=None):
    """like world_lib.part, plus an optional boolean cut (fused, then cut, then re-fused so the cut edges stay soft)"""
    o = _mk(parent.name + '_p', prims)
    src = o.data
    r = o.modifiers.new('remesh', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel; r.use_smooth_shade = True
    cutter = None
    if cut:
        cutter = _mk('cutter', cut)
        rc = cutter.modifiers.new('remesh', 'REMESH'); rc.mode = 'VOXEL'; rc.voxel_size = voxel * 0.8
        b = o.modifiers.new('cut', 'BOOLEAN'); b.object = cutter; b.operation = 'DIFFERENCE'; b.solver = 'EXACT'
        r2 = o.modifiers.new('remesh2', 'REMESH'); r2.mode = 'VOXEL'; r2.voxel_size = voxel; r2.use_smooth_shade = True
    if smooth:
        s = o.modifiers.new('smooth', 'SMOOTH'); s.factor = smooth_factor; s.iterations = smooth
    if lump:
        d = o.modifiers.new('lump', 'DISPLACE'); d.texture = lump_tex(lump_scale); d.strength = lump; d.mid_level = 0.5
        e = bpy.data.objects.new('lumpofs', None); bpy.context.collection.objects.link(e)
        rs = random.Random(seed if seed is not None else hash(parent.name + color) & 0xffff)
        e.location = (rs.uniform(-50, 50), rs.uniform(-50, 50), rs.uniform(-50, 50))
        d.texture_coords = 'OBJECT'; d.texture_coords_object = e
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    n = len(o.evaluated_get(dg).data.polygons) * 2
    if tris and n > tris:
        dm = o.modifiers.new('dec', 'DECIMATE'); dm.ratio = max(0.002, tris / n)
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    final = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear(); o.data = final
    bpy.data.meshes.remove(src)
    if cutter: bpy.data.objects.remove(cutter)
    if cut_below is not None:
        bm = bmesh.new(); bm.from_mesh(final)
        kill = [f for f in bm.faces if all(v.co.z < cut_below for v in f.verts)]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        bm.to_mesh(final); bm.free()
    for poly in final.polygons: poly.use_smooth = True
    final.materials.append(mat(color, matname))
    o.parent = parent
    return o


def prop_at(name, loc, rot=(0, 0, 0)):
    p = prop(name); p.location = loc; p.rotation_euler = rot
    return p


def crack_path(pts, w=0.013):
    """chain of thin capsules (a dark clay crack); pts in world coordinates"""
    out = []
    for a, b in zip(pts, pts[1:]): out += capsule(a, b, w, w * 0.8, seg=6)
    return out


def cyl_crack(c, r, a0, z0, n, da, dz, seed):
    rr = random.Random(seed)
    pts, a, z = [], a0, z0
    for k in range(n):
        pts.append(on_cyl(c, r, a, z, -0.004))
        a += da * (0.6 + 0.8 * rr.random()) * (1 if k % 2 == 0 else -0.7)
        z += dz * (0.7 + 0.6 * rr.random())
    return crack_path(pts)


def wall_crack(x0, z0, n, dx, dz, seed, y=WY - WT / 2):
    rr = random.Random(seed)
    pts, x, z = [], x0, z0
    for k in range(n):
        pts.append((x, y + 0.004, z))
        x += dx * (0.5 + rr.random()) * (1 if k % 2 == 0 else -0.6); z += dz * (0.7 + 0.6 * rr.random())
    return crack_path(pts)


# ------------------------------------------------------------------ building blocks
def tower_prims(c, r, h, top=None):
    """tower body with a battered base skirt; top = jagged broken height (None = full)"""
    return [cyl((c[0], c[1], h / 2), r, r, h, seg=28), cyl((c[0], c[1], 0.08), r + 0.05, r + 0.01, 0.16, seg=28)]


def corbel_prims(c, r, h):
    ring = [cyl((c[0], c[1], h - 0.04), r + 0.045, r + 0.045, 0.09, seg=28)]
    den = [box(on_cyl(c, r, a, h - 0.11, 0.015), (0.05, 0.05, 0.06), rot=(0, 0, a + math.pi / 2)) for a in [FRONT + (k - 4) * 0.38 for k in range(9)]]
    return ring, den


def bricks_on_cyl(c, r, n, zr, seed, ar=(-math.pi + 0.25, -0.25)):
    rr = random.Random(seed); out = []
    for k in range(n):
        a = rr.uniform(*ar); z = rr.uniform(*zr)
        out.append(box(on_cyl(c, r, a, z, 0.004), (rr.uniform(0.07, 0.11), 0.03, rr.uniform(0.045, 0.06)), rot=(0, 0, a + math.pi / 2)))
    return out


def window_prims(c, r, a, z, w=0.07, h=0.11):
    """dark arched window (inlay) + stone sill on a tower; returns (dark, frame)"""
    p = on_cyl(c, r, a, z, 0.0)
    rot = (0, 0, a + math.pi / 2)
    dark = [box(p, (w, 0.04, h), rot=rot), cylS(on_cyl(c, r, a, z + h / 2, 0.0), w / 2, w / 2, 0.04, rot=(math.pi / 2, 0, a + math.pi / 2), seg=12)]
    frame = [box(on_cyl(c, r, a, z - h / 2 - 0.015, 0.012), (w + 0.05, 0.05, 0.025), rot=rot)]
    return dark, frame


def ivy_path(pts, seed, n=26, spread=0.05):
    rr = random.Random(seed); leaves = []; flowers = []
    for k in range(n):
        t = k / (n - 1) * (len(pts) - 1); i = min(int(t), len(pts) - 2); f = t - i
        a, b = pts[i], pts[i + 1]
        p = [a[j] + (b[j] - a[j]) * f for j in range(3)]
        p = (p[0] + rr.uniform(-spread, spread), p[1] + rr.uniform(-spread, spread) * 0.4, p[2] + rr.uniform(-spread, spread))
        s = rr.uniform(0.03, 0.05) * (1.2 - 0.5 * k / n)
        leaves.append(sphere(p, (s, s * 0.6, s * 0.85)))
        if rr.random() < 0.18: flowers.append(sphere((p[0], p[1] - 0.025, p[2] + 0.01), 0.014))
    return leaves, flowers


def roof_r(r, h, z):
    """concave 'witch hat' profile: radius of the roof at height z"""
    return r * max(0.0, 1 - z / h) ** 1.35


def roof_prims(r, h, tiers=7):
    out = []
    for k in range(tiers):
        z0, z1 = h * k / tiers, h * (k + 1) / tiers
        out.append(cyl(((0, 0, (z0 + z1) / 2)), roof_r(r, h, z0) + 0.004, max(0.012, roof_r(r, h, z1)), (z1 - z0) + 0.004, seg=28))
    return out


def roof_bands(r, h, zs=(0.2, 0.42, 0.62)):
    out = []
    for f in zs:
        z = h * f
        out.append(cyl((0, 0, z), roof_r(r, h, z) + 0.016, roof_r(r, h, z + 0.035) + 0.004, 0.035, seg=28))
    return out


def jag_cut(c, r, z0, seed, amp=0.1):
    """cutter that removes a tower above a jagged line around height z0 (higher at the back, broken toward the front)"""
    rr = random.Random(seed); out = [cyl((c[0], c[1], z0 + 1.2), r + 0.2, r + 0.2, 2.0, seg=16)]
    for k in range(9):
        a = k / 9 * 2 * math.pi
        z = z0 + rr.uniform(-amp, amp) * 0.8 - 0.05 * math.sin(a)   # dips toward the front (sin(a)<0 is front)
        out.append(box(on_cyl(c, r, a, z, 0.0), (0.2, 0.3, 0.2), rot=(rr.uniform(-0.6, 0.6), rr.uniform(-0.6, 0.6), a)))
    return out


def rubble(c, n, rad, seed, hmax=0.12, col_split=0.6, sz=(0.05, 0.1)):
    rr = random.Random(seed); a, b = [], []
    for k in range(n):
        ang = rr.uniform(0, 2 * math.pi); d = rad * math.sqrt(rr.random())
        x, y = c[0] + math.cos(ang) * d, c[1] + math.sin(ang) * d
        s = rr.uniform(*sz)
        z = max(0.0, hmax * (1 - d / rad)) + s * 0.4
        p = box((x, y, z), (s * rr.uniform(1, 1.5), s, s * rr.uniform(0.7, 1)), rot=(rr.uniform(-0.6, 0.6), rr.uniform(-0.6, 0.6), rr.uniform(0, 3)))
        (a if rr.random() < col_split else b).append(p)
    return a, b


# ------------------------------------------------------------------ the castle body for a damage level
def gate_cut():
    return [box((0, WY, 0.17), (0.3, 0.5, 0.36)), cylS((0, WY, 0.34), 0.15, 0.15, 0.5, rot=(math.pi / 2, 0, 0), seg=20)]


def breach_cut():
    out = []
    for k, (x, z, a) in enumerate([(-0.3, 0.52, 0.5), (-0.36, 0.42, 0.3), (-0.24, 0.4, -0.4), (-0.3, 0.3, 0.1), (-0.42, 0.6, 0.8), (-0.18, 0.56, -0.7)]):
        out.append(box((x, WY, z), (0.16, 0.5, 0.2), rot=(0.2 * k % 0.5, 0, a)))
    return out


def side_walls():
    out = []
    for sx in (-1, 1):
        ax, ay = sx * 0.62, -0.32; bx, by = sx * 0.2, 0.14
        L = math.hypot(bx - ax, by - ay); a = math.atan2(by - ay, bx - ax)
        out.append(box(((ax + bx) / 2, (ay + by) / 2, 0.25), (L, 0.15, 0.5), rot=(0, 0, a)))
    return out, [(sx * 0.62, -0.32, sx * 0.2, 0.14) for sx in (-1, 1)]


def build_body(L):
    p = prop('castle_%d' % L)
    if L == 3: return build_rubble(p)
    # --- stone: towers, keep, walls (one fused piece per big element)
    keep = tower_prims(KP, KR, KH)
    cpart(p, STONE, keep, voxel=0.016, smooth=3, lump=0.01, lump_scale=0.25, tris=900, cut_below=-0.02, seed=1)
    cpart(p, STONE, tower_prims(FL, TR, TH), voxel=0.014, smooth=3, lump=0.009, lump_scale=0.25, tris=700, cut_below=-0.02, seed=2)
    if L < 2:
        cpart(p, STONE, tower_prims(FR, TR, TH), voxel=0.014, smooth=3, lump=0.009, lump_scale=0.25, tris=700, cut_below=-0.02, seed=3)
    else:   # broken off at ~0.62 with a hollow, sooty inside
        cut = jag_cut(FR, TR, 0.7, 9, 0.07) + [cyl((FR[0], FR[1], 0.85), TR - 0.09, TR - 0.09, 0.4, seg=20)]
        cpart(p, STONE, tower_prims(FR, TR, TH), cut=cut, voxel=0.014, smooth=2, lump=0.009, lump_scale=0.25, tris=900, cut_below=-0.02, seed=3)
        cpart(p, SOOT, [cyl((FR[0], FR[1], 0.64), TR - 0.08, TR - 0.08, 0.04, seg=20)], voxel=0.012, smooth=2, lump=0.004, tris=120)
    sw, swl = side_walls()
    merl = [box((x, WY, WH + 0.05), (0.095, WT, 0.11)) for i, x in enumerate(MERL) if not (L >= 1 and i in (1, 5)) and not (L >= 2 and i in (2, 4))]
    for (ax, ay, bx, by) in swl:
        for k in (0.3, 0.62):
            x, y = ax + (bx - ax) * k, ay + (by - ay) * k
            merl.append(box((x, y, 0.55), (0.09, 0.15, 0.1), rot=(0, 0, math.atan2(by - ay, bx - ax))))
    wall = [box((0, WY, WH / 2), (1.24, WT, WH))] + merl
    cut = gate_cut() + (breach_cut() if L >= 2 else [])
    cpart(p, STONE, wall, cut=cut, voxel=0.013, smooth=2, lump=0.008, lump_scale=0.25, tris=1300, cut_below=-0.02, seed=4)
    cpart(p, STONE, sw, voxel=0.014, smooth=2, lump=0.008, lump_scale=0.25, tris=300, cut_below=-0.02, seed=5)
    # courtyard floor (only seen through the gate)
    cpart(p, GRASS, [box((0, -0.05, 0.015), (1.0, 0.5, 0.03))], voxel=0.02, smooth=1, lump=0.004, tris=60)
    # --- trims: corbel rings with little brackets
    rings, dens = [], []
    for c, r, h in ((KP, KR, KH), (FL, TR, TH)) + (((FR, TR, TH),) if L < 2 else ()):
        a, b = corbel_prims(c, r, h); rings += a; dens += b
    cpart(p, STONE3, rings, voxel=0.012, smooth=2, lump=0.005, tris=700, seed=6)
    cpart(p, STONE2, dens, voxel=0.01, smooth=1, lump=0.003, tris=400, seed=7)
    # gate arch stones and a top coping line on the wall
    arch = []
    for k in range(9):
        a = math.pi * k / 8
        arch.append(box((math.cos(a) * 0.165, WY - WT / 2 - 0.006, 0.34 + math.sin(a) * 0.165), (0.055, 0.03, 0.06), rot=(0, -a + math.pi / 2, 0)))
    arch += [box((sx * 0.165, WY - WT / 2 - 0.006, z), (0.06, 0.03, 0.07)) for sx in (-1, 1) for z in (0.05, 0.15, 0.25)]
    if L >= 2: arch = [a for i, a in enumerate(arch) if i not in (6, 7)]
    cpart(p, STONE3, arch, voxel=0.009, smooth=1, lump=0.004, tris=600, seed=8)
    # scattered bricks on towers and wall front
    br = bricks_on_cyl(KP, KR, 12, (0.45, 1.0), 11) + bricks_on_cyl(FL, TR, 9, (0.18, 0.85), 12)
    if L < 2: br += bricks_on_cyl(FR, TR, 9, (0.18, 0.85), 13)
    else: br += bricks_on_cyl(FR, TR, 5, (0.18, 0.5), 13)
    rr = random.Random(14)
    for k in range(14):
        x = rr.uniform(-0.48, 0.48)
        if abs(x) < 0.22: continue
        if L >= 2 and -0.46 < x < -0.14: continue
        br.append(box((x, WY - WT / 2 - 0.004, rr.uniform(0.1, 0.5)), (rr.uniform(0.07, 0.1), 0.025, rr.uniform(0.04, 0.055))))
    cpart(p, STONE2, br, voxel=0.009, smooth=1, lump=0.004, tris=900, seed=15)
    # --- windows: two per front tower, three on the keep (one glows)
    dark, frame, glow = [], [], []
    for c, zs in ((FL, (0.62,)), (FR, (0.62,) if L < 2 else ())):
        for z in zs:
            d, f = window_prims(c, TR, FRONT, z); dark += d; frame += f
    for a in (FRONT - 0.85,):
        d, f = window_prims(KP, KR, a, 0.82); dark += d; frame += f
    d, f = window_prims(KP, KR, FRONT + 0.85, 0.82); dark += d; frame += f
    g, f = window_prims(KP, KR, FRONT, 0.9, w=0.085, h=0.13); frame += f
    glow += g
    for c in [FL, FR][:2 if L < 2 else 1]:
        d, f = window_prims(c, TR, FRONT - 0.95, 0.3, w=0.05, h=0.07); dark += d
    cpart(p, DARK, dark, voxel=0.008, smooth=1, lump=0, tris=500)
    cpart(p, STONE3, frame, voxel=0.008, smooth=1, lump=0.002, tris=300)
    if L < 2:
        cpart(p, '#ffcf63', glow, voxel=0.008, smooth=1, lump=0, tris=120, matname='glow_window')
    else:   # light out: dark, with a sooty mark above it
        cpart(p, DARK, glow, voxel=0.008, smooth=1, lump=0, tris=120)
    mull = [box(on_cyl(KP, KR, FRONT, 0.92, 0.022), (0.012, 0.012, 0.15)), box(on_cyl(KP, KR, FRONT, 0.9, 0.022), (0.09, 0.012, 0.012))]
    cpart(p, WOOD_D, mull, voxel=0.006, smooth=1, lump=0, tris=80)
    # --- gate: wooden door with iron bands (state 2: smashed, one plank left hanging)
    if L < 2:
        planks = [box((x, WY + 0.01, 0.2), (0.085, 0.04, 0.4)) for x in (-0.09, 0.0, 0.09)] + [cylS((0, WY + 0.01, 0.36), 0.135, 0.135, 0.04, rot=(math.pi / 2, 0, 0), seg=20)]
        cpart(p, WOOD, planks, voxel=0.008, smooth=1, lump=0.003, tris=500)
        cpart(p, WOOD_D, [box((x, WY - 0.012, 0.22), (0.008, 0.01, 0.38)) for x in (-0.045, 0.045)], voxel=0.006, smooth=1, lump=0, tris=80)
        cpart(p, IRON, [box((0, WY - 0.016, z), (0.27, 0.014, 0.03)) for z in (0.1, 0.3)] + [sphere((0.06, WY - 0.03, 0.2), 0.016)], voxel=0.006, smooth=1, lump=0, tris=200)
    else:
        cpart(p, WOOD, [box((0.1, WY + 0.0, 0.14), (0.075, 0.04, 0.28), rot=(0, 0.35, 0)), box((-0.1, WY + 0.0, 0.05), (0.08, 0.04, 0.1), rot=(0, -0.2, 0)),
                        box((0.0, WY - 0.02, 0.035), (0.08, 0.04, 0.07), rot=(0, 0.5, 0))], voxel=0.008, smooth=1, lump=0.003, tris=200)
        cpart(p, IRON, [box((0.06, WY - 0.03, 0.1), (0.16, 0.014, 0.03), rot=(0, 0.7, 0))], voxel=0.006, smooth=1, lump=0, tris=60)
        cpart(p, SOOT, [box((0, WY + 0.06, 0.2), (0.28, 0.02, 0.4))], voxel=0.01, smooth=1, lump=0, tris=40)   # dark inside of the gate
    # --- shield emblem over the gate: teal with a golden footprint
    srot = (0, 0, 0) if L < 2 else (0, 0.45, 0)
    sc = (0, WY - WT / 2 - 0.02, 0.48) if L < 2 else (0.03, WY - WT / 2 - 0.02, 0.47)
    sh = [box(sc, (0.13, 0.03, 0.09), rot=srot), cylS((sc[0], sc[1], sc[2] - 0.045), 0.065, 0.0, 0.07, rot=(math.pi, 0, 0), seg=4, scale=(1, 0.45, 1))]
    cpart(p, TEAL, sh, voxel=0.007, smooth=1, lump=0.002, tris=200, matname='gloss_teal')
    ft = [sphere((sc[0], sc[1] - 0.018, sc[2] - 0.02), (0.022, 0.01, 0.032))] + [sphere((sc[0] - 0.024 + 0.016 * k, sc[1] - 0.018, sc[2] + 0.03 - 0.004 * abs(k - 1.3)), 0.009) for k in range(4)]
    cpart(p, GOLD, ft, voxel=0.004, smooth=1, lump=0, tris=120, matname='gloss_gold')
    # --- ivy on the front-left tower and the wall, moss at the feet, grass tufts
    lv, fl = ivy_path([on_cyl(FL, TR, FRONT - 0.5, 0.05, 0.02), on_cyl(FL, TR, FRONT - 0.3, 0.35, 0.02), on_cyl(FL, TR, FRONT - 0.05, 0.6, 0.02), on_cyl(FL, TR, FRONT + 0.3, 0.75, 0.02)], 21, 30)
    lv2, fl2 = ivy_path([(0.5, WY - WT / 2 - 0.01, 0.03), (0.44, WY - WT / 2 - 0.01, 0.28), (0.36, WY - WT / 2 - 0.01, 0.45)], 22, 16, 0.04)
    lv3, fl3 = ivy_path([on_cyl(KP, KR, FRONT + 1.1, 0.4, 0.02), on_cyl(KP, KR, FRONT + 0.9, 0.75, 0.02), on_cyl(KP, KR, FRONT + 0.6, 1.0, 0.02)], 23, 18, 0.05)
    cpart(p, IVY, lv + lv2 + lv3, voxel=0.009, smooth=2, lump=0.006, lump_scale=0.08, tris=900)
    cpart(p, FLOWER, fl + fl2 + fl3, voxel=0.006, smooth=1, lump=0, tris=150)
    moss = [sphere(on_cyl(c, r + 0.05, a, 0.02, 0.0), (0.07, 0.05, 0.035)) for c, r, aa in ((FL, TR, (FRONT - 0.4, FRONT + 0.6)), (FR, TR, (FRONT - 0.2, FRONT + 0.9)), (KP, KR, (FRONT - 1.2,))) for a in aa]
    moss += [sphere((x, WY - WT / 2 - 0.01, 0.02), (0.07, 0.04, 0.035)) for x in (-0.32, 0.26)]
    moss += [sphere(on_cyl(FL, TR, FRONT + 0.2, TH + 0.01, 0.03), (0.05, 0.04, 0.025))]
    cpart(p, MOSS, moss, voxel=0.01, smooth=2, lump=0.008, lump_scale=0.1, tris=300)
    # --- damage: cracks and scorch marks
    cr = []
    if L >= 1:
        cr += wall_crack(-0.5, 0.5, 6, 0.04, -0.07, 31)
        cr += cyl_crack(FR, TR, FRONT + 0.45, 0.85, 6, -0.12, -0.08, 32)
        cr += cyl_crack(KP, KR, FRONT - 0.55, 1.05, 6, 0.1, -0.08, 33)
    if L >= 2:
        cr += wall_crack(0.3, 0.52, 6, 0.04, -0.075, 34)
        cr += cyl_crack(FL, TR, FRONT + 0.35, 0.88, 7, -0.1, -0.09, 35)
        cr += cyl_crack(KP, KR, FRONT + 0.4, 1.08, 7, 0.08, -0.09, 36)
        cr += cyl_crack(FR, TR, FRONT - 0.5, 0.55, 5, 0.12, -0.09, 37)
        cr += wall_crack(-0.12, 0.3, 4, -0.03, -0.07, 38)
    if cr: cpart(p, CRACK, cr, voxel=0.006, smooth=1, lump=0, tris=1200 if L >= 2 else 700)
    sc_ = []
    if L >= 1:
        sc_ += [sphere((0.38, WY - WT / 2 + 0.004, 0.34), (0.11, 0.02, 0.08), rot=(0, 0.3, 0)), sphere(on_cyl(FR, TR, FRONT - 0.3, 0.45, -0.01), (0.1, 0.03, 0.12), rot=(0, 0, FRONT - 0.3 + math.pi / 2))]
    if L >= 2:
        sc_ += [sphere(on_cyl(KP, KR, FRONT, 1.02, -0.012), (0.1, 0.03, 0.07), rot=(0, 0, 0)), sphere((-0.1, WY - WT / 2 + 0.004, 0.45), (0.1, 0.02, 0.1)),
                sphere(on_cyl(FR, TR, FRONT + 0.4, 0.55, -0.01), (0.1, 0.03, 0.1), rot=(0, 0, FRONT + 0.4 + math.pi / 2))]
    if sc_: cpart(p, SCORCH, sc_, voxel=0.01, smooth=2, lump=0.004, tris=300)
    if L >= 2:   # rubble: in front of the breach, at the foot of the broken tower and under the fallen roof
        a1, b1 = rubble((-0.3, -0.55), 11, 0.2, 41, 0.06)
        a2, b2 = rubble((0.7, -0.6), 10, 0.22, 42, 0.05)
        a3, b3 = rubble((0.0, -0.5), 4, 0.1, 43, 0.02, sz=(0.04, 0.06))
        cpart(p, STONE, a1 + a2 + a3, voxel=0.01, smooth=1, lump=0.006, tris=800, cut_below=-0.01)
        cpart(p, STONE2, b1 + b2 + b3, voxel=0.01, smooth=1, lump=0.006, tris=500, cut_below=-0.01)
        cpart(p, ROOF2, [box((0.95, -0.42, 0.02), (0.07, 0.05, 0.02), rot=(0.2, 0.1, 0.7)), box((0.5, -0.78, 0.02), (0.06, 0.05, 0.02), rot=(0.3, 0, 2.1)), box((0.9, -0.85, 0.02), (0.05, 0.05, 0.02), rot=(0.1, 0.3, 1.2))],
              voxel=0.008, smooth=1, lump=0.002, tris=120, matname='gloss_roof_bits')
    return p


def heap_h(x, y):
    d = ((x - 0.05) / 0.95) ** 2 + (y / 0.78) ** 2
    return 0.34 * max(0.0, 1 - d) ** 0.6


def build_rubble(p):
    # a heap of rubble: the stump of the front-left tower, a lower stump of the keep, a leaning piece of the
    # front wall with its merlons, big stones, roof tiles and the tip of a roof, door planks and the shield
    rr = random.Random(51)
    heap = [sphere((0.05, -0.02, 0.0), (0.95, 0.76, 0.3)), sphere((-0.4, 0.2, 0.02), (0.45, 0.42, 0.3)), sphere((0.45, -0.15, 0.0), (0.45, 0.45, 0.25)),
            sphere((0.1, 0.35, 0.05), (0.4, 0.35, 0.28))]
    cpart(p, '#a8997f', heap, voxel=0.025, smooth=3, lump=0.04, lump_scale=0.12, tris=700, cut_below=-0.01, seed=50)
    a, b, c = [], [], []
    for k in range(64):
        ang = rr.uniform(0, 2 * math.pi); d = math.sqrt(rr.random()) * 0.98
        x, y = 0.05 + math.cos(ang) * d * 0.95, math.sin(ang) * d * 0.78
        s = rr.uniform(0.08, 0.17) * (1.15 - 0.45 * d)
        pp = box((x, y, heap_h(x, y) + s * 0.05), (s * rr.uniform(1.1, 1.6), s, s * rr.uniform(0.6, 0.85)), rot=(rr.uniform(-0.6, 0.6), rr.uniform(-0.6, 0.6), rr.uniform(0, 3)))
        u = rr.random(); (a if u < 0.5 else b if u < 0.82 else c).append(pp)
    cpart(p, STONE, a, voxel=0.013, smooth=1, lump=0.008, tris=1300, cut_below=-0.01, seed=52)
    cpart(p, STONE2, b, voxel=0.013, smooth=1, lump=0.008, tris=900, cut_below=-0.01, seed=53)
    cpart(p, STONE3, c, voxel=0.013, smooth=1, lump=0.008, tris=500, cut_below=-0.01, seed=54)
    # tower stumps, jagged, with a shallow sooty hollow
    cpart(p, STONE, tower_prims(FL, TR, TH), cut=jag_cut(FL, TR, 0.58, 61, 0.08) + [cyl((FL[0], FL[1], 0.75), TR - 0.09, TR - 0.09, 0.3, seg=20)],
          voxel=0.014, smooth=2, lump=0.01, tris=700, cut_below=-0.02, seed=62)
    cpart(p, SOOT, [cyl((FL[0], FL[1], 0.6), TR - 0.08, TR - 0.08, 0.04, seg=20)], voxel=0.012, smooth=1, lump=0.004, tris=100)
    cpart(p, STONE, tower_prims(KP, KR, KH), cut=jag_cut(KP, KR, 0.5, 63, 0.08) + [cyl((KP[0], KP[1], 0.67), KR - 0.1, KR - 0.1, 0.3, seg=20)],
          voxel=0.016, smooth=2, lump=0.01, tris=700, cut_below=-0.02, seed=64)
    cpart(p, SOOT, [cyl((KP[0], KP[1], 0.52), KR - 0.09, KR - 0.09, 0.04, seg=20)], voxel=0.012, smooth=1, lump=0.004, tris=100)
    cpart(p, STONE2, bricks_on_cyl(FL, TR, 6, (0.15, 0.45), 65) + bricks_on_cyl(KP, KR, 5, (0.3, 0.42), 69), voxel=0.009, smooth=1, lump=0.004, tris=400)
    cpart(p, CRACK, cyl_crack(FL, TR, FRONT + 0.3, 0.5, 5, -0.1, -0.08, 66) + cyl_crack(KP, KR, FRONT - 0.3, 0.45, 4, 0.1, -0.06, 67), voxel=0.006, smooth=1, lump=0, tris=400)
    lv, fl = ivy_path([on_cyl(FL, TR, FRONT - 0.5, 0.1, 0.02), on_cyl(FL, TR, FRONT - 0.2, 0.3, 0.02), on_cyl(FL, TR, FRONT + 0.1, 0.45, 0.02)], 68, 16)
    cpart(p, IVY, lv, voxel=0.009, smooth=2, lump=0.006, lump_scale=0.08, tris=400)
    cpart(p, FLOWER, fl, voxel=0.006, smooth=1, lump=0, tris=60)
    # a leaning chunk of the front wall with two merlons, half buried at the front right
    rot = (0.45, 0.0, -0.3)
    from mathutils import Euler as _E, Vector as _V
    M = Matrix.LocRotScale(_V((0.3, -0.42, 0.05)), _E(rot), _V((1, 1, 1)))
    wp = [box((0, 0, 0.12), (0.42, 0.15, 0.3)), box((-0.12, 0, 0.32), (0.1, 0.15, 0.11)), box((0.07, 0, 0.32), (0.1, 0.15, 0.11))]
    wp = [(k, M @ m, x) for (k, m, x) in wp]
    cpart(p, STONE, wp, cut=[box((0.25, 0, 0.1), (0.2, 0.3, 0.5), rot=(0, 0.5, 0)) and ('box', M @ _xf((0.26, 0, 0.18), (0, 0.6, 0), (0.16, 0.3, 0.5)), None)],
          voxel=0.012, smooth=2, lump=0.008, tris=500, cut_below=-0.01, seed=70)
    cpart(p, STONE2, [('box', M @ _xf((x, -0.077, z), (0, 0, 0), (0.08, 0.02, 0.045)), None) for x, z in ((-0.12, 0.08), (0.04, 0.18), (-0.02, 0.04))], voxel=0.008, smooth=1, lump=0.003, tris=150)
    cpart(p, CRACK, [(k, M @ m, x) for (k, m, x) in crack_path([(-0.18, -0.078, 0.22), (-0.1, -0.078, 0.15), (-0.13, -0.078, 0.07), (-0.05, -0.078, 0.0)])], voxel=0.006, smooth=1, lump=0, tris=150)
    # roof bits: tiles all over, the tip of a roof, broken planks, the shield, soot
    tiles = []
    for _ in range(14):
        x, y = rr.uniform(-0.8, 0.9), rr.uniform(-0.65, 0.6)
        tiles.append(box((x, y, heap_h(x, y) + 0.01), (0.13, 0.1, 0.03), rot=(rr.uniform(-0.5, 0.5), rr.uniform(-0.5, 0.5), rr.uniform(0, 3))))
    cpart(p, ROOF, tiles, voxel=0.01, smooth=1, lump=0.003, tris=450, matname='gloss_roof_bits')
    tip = [cyl((0, 0, 0.13), roof_r(0.3, 0.35, 0.0), 0.012, 0.3, seg=20)]
    T = Matrix.LocRotScale(_V((0.5, 0.18, 0.2)), _E((1.25, 0.2, 0.9)), _V((1, 1, 1)))
    cpart(p, ROOF, [(k, T @ m, x) for (k, m, x) in tip], voxel=0.011, smooth=2, lump=0.003, tris=300, matname='gloss_roof_bits')
    cpart(p, GOLD, [('sphere', T @ _xf((0, 0, 0.3), (0, 0, 0), (0.035, 0.035, 0.035)), 12)], voxel=0.006, smooth=1, lump=0, tris=60, matname='gloss_gold')
    cpart(p, ROOF2, [('cyl', T @ _xf((0, 0, 0.03), (0, 0, 0)), (0.19, 0.17, 0.03, 20))], voxel=0.008, smooth=1, lump=0, tris=200, matname='gloss_roof_bits2')
    cpart(p, WOOD, [box((-0.2, -0.6, 0.1), (0.08, 0.035, 0.32), rot=(1.2, 0.0, 0.6)), box((0.0, -0.66, 0.06), (0.07, 0.035, 0.26), rot=(1.4, 0.2, -0.5))], voxel=0.008, smooth=1, lump=0.003, tris=200)
    cpart(p, IRON, [box((-0.2, -0.62, 0.1), (0.1, 0.02, 0.03), rot=(1.2, 0.0, 0.6))], voxel=0.006, smooth=1, lump=0, tris=40)
    cpart(p, TEAL, [box((-0.42, -0.45, 0.17), (0.13, 0.09, 0.03), rot=(0.9, 0.2, 0.3))], voxel=0.007, smooth=1, lump=0.002, tris=100, matname='gloss_teal')
    cpart(p, SCORCH, [sphere((-0.15, -0.05, heap_h(-0.15, -0.05)), (0.18, 0.14, 0.04)), sphere((0.3, 0.25, heap_h(0.3, 0.25)), (0.14, 0.12, 0.04))], voxel=0.012, smooth=2, lump=0.006, tris=200)
    return p


# ------------------------------------------------------------------ roofs (origin = roof base centre)
def build_roof(name, r, h, loc, hole=False):
    p = prop_at(name, loc)
    hz = h * 0.36; hr = roof_r(r, h, hz); ha = FRONT + 0.55
    cut = [sphere((math.cos(ha) * hr, math.sin(ha) * hr, hz), 0.085)] if hole else None
    cpart(p, ROOF, roof_prims(r, h), cut=cut, voxel=0.011, smooth=2, lump=0.004, lump_scale=0.2, tris=700, matname='gloss_roof', seed=hash(name) & 0xff)
    bands = roof_bands(r, h)
    cpart(p, ROOF2, bands + [cyl((0, 0, 0.012), r + 0.025, r + 0.02, 0.035, seg=28)], cut=cut, voxel=0.008, smooth=1, lump=0.002, tris=700, matname='gloss_roof2')
    cpart(p, GOLD, [sphere((0, 0, h + 0.03), 0.038), cyl((0, 0, h - 0.01), 0.013, 0.013, 0.07, seg=8)], voxel=0.006, smooth=1, lump=0, tris=120, matname='gloss_gold')
    if hole:
        hp = (math.cos(ha) * (hr - 0.03), math.sin(ha) * (hr - 0.03), hz)
        cpart(p, DARK, [sphere(hp, 0.06)], voxel=0.008, smooth=1, lump=0, tris=100)
        cpart(p, WOOD_D, capsule((hp[0] - 0.06, hp[1] + 0.01, hp[2] - 0.05), (hp[0] + 0.05, hp[1] - 0.02, hp[2] + 0.05), 0.011, seg=6), voxel=0.006, smooth=1, lump=0, tris=60)
        # a loose tile sticking up at the rim of the hole
        cpart(p, ROOF2, [box((hp[0] + 0.07, hp[1] - 0.05, hp[2] + 0.03), (0.06, 0.02, 0.05), rot=(0.6, 0.2, 0.7))], voxel=0.007, smooth=1, lump=0, tris=60, matname='gloss_roof2')
    return p


# ------------------------------------------------------------------ flags (origin = pole base)
def build_flag(name, loc, state):
    p = prop_at(name, loc)
    H = 0.3
    if state == 0:
        pole = capsule((0, 0, 0), (0, 0, H), 0.011)
        cloth = [cylS((0.15, 0, H - 0.07), 0.07, 0.008, 0.28, rot=(0, math.pi / 2, 0), scale=(1, 0.16, 1), seg=4)]
        stripe = [cylS((0.07, -0.002, H - 0.07), 0.05, 0.035, 0.05, rot=(0, math.pi / 2, 0), scale=(1, 0.2, 1), seg=4)]
    elif state == 1:   # bent pole, drooping cloth
        tip = (0.07, 0, H - 0.02)
        pole = capsule((0, 0, 0), (0.0, 0, H * 0.55), 0.011) + capsule((0.0, 0, H * 0.55), tip, 0.011)
        cloth = [cylS((tip[0] + 0.11, 0, tip[2] - 0.12), 0.065, 0.008, 0.26, rot=(0, math.pi / 2 + 0.75, 0), scale=(1, 0.16, 1), seg=4)]
        stripe = [cylS((tip[0] + 0.045, -0.002, tip[2] - 0.05), 0.048, 0.034, 0.05, rot=(0, math.pi / 2 + 0.75, 0), scale=(1, 0.2, 1), seg=4)]
    elif state == 2:   # snapped pole, torn cloth hanging down in two rags
        tip = (0.13, -0.02, H * 0.62)
        pole = capsule((0, 0, 0), (0.0, 0, H * 0.45), 0.011) + capsule((0.0, 0, H * 0.45), tip, 0.011)
        cloth = [cylS((tip[0] + 0.015, tip[1], tip[2] - 0.09), 0.04, 0.008, 0.17, rot=(0, math.pi - 0.15, 0), scale=(1, 0.18, 1), seg=4),
                 cylS((tip[0] - 0.03, tip[1], tip[2] - 0.06), 0.03, 0.006, 0.11, rot=(0, math.pi + 0.25, 0), scale=(1, 0.18, 1), seg=4)]
        stripe = [sphere((tip[0] - 0.005, tip[1] - 0.004, tip[2] - 0.025), (0.035, 0.008, 0.02))]
    else:              # stuck in the rubble at an angle, torn
        tip = (0.18, -0.05, 0.36)
        pole = capsule((0, 0, -0.08), tip, 0.012)
        cloth = [cylS((tip[0] + 0.09, tip[1], tip[2] - 0.06), 0.055, 0.01, 0.18, rot=(0, math.pi / 2 + 0.45, 0), scale=(1, 0.16, 1), seg=4),
                 cylS((tip[0] + 0.05, tip[1], tip[2] - 0.11), 0.03, 0.006, 0.1, rot=(0, math.pi / 2 + 0.9, 0), scale=(1, 0.16, 1), seg=4)]
        stripe = [cylS((tip[0] + 0.03, tip[1] - 0.003, tip[2] - 0.03), 0.04, 0.03, 0.04, rot=(0, math.pi / 2 + 0.45, 0), scale=(1, 0.2, 1), seg=4)]
    cpart(p, WOOD_D, pole, voxel=0.006, smooth=1, lump=0, tris=120)
    cpart(p, FLAG, cloth, voxel=0.006, smooth=2, lump=0.002, tris=300, matname='cloth_flag')
    cpart(p, TEAL, stripe, voxel=0.005, smooth=1, lump=0, tris=120, matname='cloth_teal')
    if state < 3:
        cpart(p, GOLD, [sphere((0, 0, H + 0.01) if state == 0 else (pole[-1][1].translation.x, pole[-1][1].translation.y, pole[-1][1].translation.z), 0.02)], voxel=0.005, smooth=1, lump=0, tris=60, matname='gloss_gold')
    return p


# ------------------------------------------------------------------ build everything
for L in range(4): build_body(L)
ROOF_T = (TR + 0.05, 0.56)
ROOF_K = (KR + 0.06, 0.62)
build_roof('roof_fl_0', ROOF_T[0], ROOF_T[1], (FL[0], FL[1], TH))
build_roof('roof_fl_1', ROOF_T[0], ROOF_T[1], (FL[0], FL[1], TH), hole=True)
build_roof('roof_fr', ROOF_T[0], ROOF_T[1], (FR[0], FR[1], TH))
build_roof('roof_k', ROOF_K[0], ROOF_K[1], (KP[0], KP[1], KH))
# fallen front-right roof: lying on its side in front of the broken tower, tip pointing out to the front right
m = prop_at('roof_fr_down', (0.86, -0.74, 0.17), (math.radians(-12), math.radians(102), math.radians(-35)))
TIP = (KP[0], KP[1], KH + ROOF_K[1] + 0.02)
for s in range(3): build_flag('flag_%d' % s, TIP, s)
build_flag('flag_3', (-0.12, -0.18, heap_h(-0.12, -0.18) - 0.02), 3)
# pieces that break off (origin = where they sit on the castle)
for k, i in enumerate((1, 5)):
    p = prop_at('brk1_%d' % k, (MERL[i], WY, WH + 0.05))
    cpart(p, STONE, [box((0, 0, 0), (0.095, WT, 0.11))], voxel=0.012, smooth=2, lump=0.006, tris=160)
p = prop_at('brk1_2', (FL[0] + 0.12, FL[1] - 0.17, TH + 0.2))
cpart(p, ROOF, [box((0, 0, 0), (0.09, 0.07, 0.025), rot=(0.4, 0, 0.3))], voxel=0.008, smooth=1, lump=0.002, tris=80, matname='gloss_roof')
for k, x in enumerate((-0.09, 0.0, 0.09)):
    p = prop_at('brk2_%d' % k, (x, WY + 0.01, 0.2))
    cpart(p, WOOD, [box((0, 0, 0), (0.085, 0.04, 0.4))], voxel=0.008, smooth=1, lump=0.003, tris=120)
    cpart(p, IRON, [box((0, -0.026, z), (0.085, 0.014, 0.03)) for z in (-0.1, 0.1)], voxel=0.006, smooth=1, lump=0, tris=60)
for k, (x, z) in enumerate(((-0.3, 0.5), (-0.38, 0.6))):
    p = prop_at('brk2_%d' % (3 + k), (x, WY, z))
    cpart(p, STONE, [box((0, 0, 0), (0.11, WT, 0.1)), box((0.0, 0, 0.06), (0.095, WT, 0.06))], voxel=0.012, smooth=2, lump=0.006, tris=160)
# debris bits
p = prop('chunk_stone'); cpart(p, STONE2, [box((0, 0, 0), (0.1, 0.08, 0.07), rot=(0.2, 0.3, 0.1))], voxel=0.012, smooth=2, lump=0.008, lump_scale=0.08, tris=60)
p = prop('chunk_tile'); cpart(p, ROOF, [box((0, 0, 0), (0.09, 0.07, 0.022), rot=(0.1, 0.2, 0))], voxel=0.008, smooth=1, lump=0.002, tris=40)
p = prop('chunk_plank'); cpart(p, WOOD, [box((0, 0, 0), (0.14, 0.035, 0.03))], voxel=0.008, smooth=1, lump=0.002, tris=40)

tri_report()
export(OUT)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
