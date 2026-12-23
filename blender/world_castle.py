# Bonestomp world v8: the player's toy castle (a square fortress on a rocky plinth: four round corner towers,
# a tall keep with corner turrets, a gatehouse with portcullis and drawbridge, blue roofs and banners)
# with an authored damage model.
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
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'blender', 'world_castle.glb')

STONE, STONE2, STONE3 = '#ded6c7', '#c3b9a7', '#efe9dd'
ROCK, ROCK2, PAVE = '#6e645b', '#585049', '#cdc4b3'
DARK, CRACK, SCORCH, SOOT = '#2f2a33', '#4a3d36', '#5e534c', '#4d433b'
WOOD, WOOD_D, IRON = '#9a5a2c', '#5f361b', '#46434e'
ROOF, ROOF2, GOLD = '#d93a2b', '#ac2a20', '#ffc83d'
FLAG, BANNER = '#ffcd38', '#c9302a'
GLOW, FIRE = '#ffcf63', '#ff9a2a'

# ---- layout (Blender coordinates, -Y = front). Z0 = top of the rocky plinth.
Z0 = 0.16
FL, FR, BL, BR = (-0.62, -0.58), (0.62, -0.58), (-0.62, 0.62), (0.62, 0.62)
KP = (0.0, 0.08)                   # keep centre (square)
TR, TH = 0.22, Z0 + 0.95           # corner towers: radius, absolute top height
KS, KH = 0.27, Z0 + 1.22           # keep half size, absolute top height
WY, WT, WH = -0.58, 0.13, Z0 + 0.44   # front wall centre y, thickness, absolute top
MERL = [-0.32 + 0.128 * i for i in range(6)]   # merlon x positions on the front wall (gatehouse in the middle)
FRONT = -math.pi / 2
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
def seg_box(ax, ay, bx, by, z0, z1, t):
    L = math.hypot(bx - ax, by - ay); a = math.atan2(by - ay, bx - ax)
    return box(((ax + bx) / 2, (ay + by) / 2, (z0 + z1) / 2), (L, t, z1 - z0), rot=(0, 0, a))


def merlons(ax, ay, bx, by, z, n, t, skip=()):
    a = math.atan2(by - ay, bx - ax); out = []
    for i in range(n):
        if i in skip: continue
        f = (i + 0.5) / n
        out.append(box((ax + (bx - ax) * f, ay + (by - ay) * f, z + 0.05), (0.075, t, 0.1), rot=(0, 0, a)))
    return out


def tower_prims(c, r, top):
    h = top - Z0
    return [cyl((c[0], c[1], Z0 + h / 2 - 0.02), r, r, h + 0.04, seg=32), cyl((c[0], c[1], Z0 + 0.08), r + 0.05, r + 0.012, 0.16, seg=32)]


def parapet(c, r, top):
    ring = [cyl((c[0], c[1], top - 0.035), r + 0.055, r + 0.055, 0.07, seg=32)]
    den = [box(on_cyl(c, r, a, top - 0.095, 0.022), (0.045, 0.05, 0.05), rot=(0, 0, a + math.pi / 2)) for a in [k / 16 * 2 * math.pi for k in range(16)]]
    return ring, den


def keep_prims():
    x, y = KP; h = KH - Z0
    return [box((x, y, Z0 + h / 2 - 0.02), (KS * 2, KS * 2, h + 0.04)), box((x, y, Z0 + 0.08), (KS * 2 + 0.08, KS * 2 + 0.08, 0.16))]


def keep_corners():
    x, y = KP; out = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            out.append((x + sx * (KS + 0.02), y + sy * (KS + 0.02)))
    return out


def bricks_on_cyl(c, r, n, zr, seed, ar=(-math.pi + 0.25, -0.25)):
    rr = random.Random(seed); out = []
    for k in range(n):
        a = rr.uniform(*ar); z = rr.uniform(*zr)
        out.append(box(on_cyl(c, r, a, z, 0.004), (rr.uniform(0.06, 0.1), 0.03, rr.uniform(0.04, 0.055)), rot=(0, 0, a + math.pi / 2)))
    return out


def slit(c, r, a, z, w=0.032, h=0.12):
    return box(on_cyl(c, r, a, z, 0.0), (w, 0.05, h), rot=(0, 0, a + math.pi / 2))


def arch_window(x, y, z, w, h, depth=0.04):
    return [box((x, y, z), (w, depth, h)), cylS((x, y, z + h / 2), w / 2, w / 2, depth, rot=(math.pi / 2, 0, 0), seg=14)]


def roof_r(r, h, z):
    return r * max(0.0, 1 - z / h) ** 1.3


def roof_prims(r, h, seg=32, tiers=8, rotz=0.0):
    out = []
    for k in range(tiers):
        z0, z1 = h * k / tiers, h * (k + 1) / tiers
        # each tier flares out a little at its lower edge: overlapping shingle rows
        out.append(cylS((0, 0, (z0 + z1) / 2), roof_r(r, h, z0) + 0.012, max(0.01, roof_r(r, h, z1)), (z1 - z0) + 0.006, rot=(0, 0, rotz), seg=seg))
    return out


def roof_bands(r, h, seg=32, rotz=0.0, zs=(0.0, 0.3, 0.58)):
    return [cylS((0, 0, h * f + 0.015), roof_r(r, h, h * f) + 0.02, roof_r(r, h, h * f + 0.03) + 0.008, 0.032, rot=(0, 0, rotz), seg=seg) for f in zs]


def jag_cut(c, r, z0, seed, amp=0.08):
    rr = random.Random(seed); out = [cyl((c[0], c[1], z0 + 1.2), r + 0.2, r + 0.2, 2.0, seg=16)]
    for k in range(10):
        a = k / 10 * 2 * math.pi
        z = z0 + rr.uniform(-amp, amp) - 0.05 * math.sin(a)
        out.append(box(on_cyl(c, r, a, z, 0.0), (0.2, 0.3, 0.2), rot=(rr.uniform(-0.6, 0.6), rr.uniform(-0.6, 0.6), a)))
    return out


def rubble(c, n, rad, seed, hmax=0.1, col_split=0.6, sz=(0.045, 0.09), z0=Z0):
    rr = random.Random(seed); a, b = [], []
    for k in range(n):
        ang = rr.uniform(0, 2 * math.pi); d = rad * math.sqrt(rr.random())
        x, y = c[0] + math.cos(ang) * d, c[1] + math.sin(ang) * d
        s = rr.uniform(*sz)
        z = z0 + max(0.0, hmax * (1 - d / rad)) + s * 0.35
        p = box((x, y, z), (s * rr.uniform(1, 1.5), s, s * rr.uniform(0.7, 1)), rot=(rr.uniform(-0.6, 0.6), rr.uniform(-0.6, 0.6), rr.uniform(0, 3)))
        (a if rr.random() < col_split else b).append(p)
    return a, b


def face_bricks(ax, ay, bx, by, z0, z1, out_dx, out_dy, n, seed, skip=None):
    """little raised stones on a wall face (out = outward unit vector)"""
    rr = random.Random(seed); a = math.atan2(by - ay, bx - ax); res = []
    for _ in range(n):
        f = rr.uniform(0.06, 0.94); z = rr.uniform(z0 + 0.05, z1 - 0.05)
        x, y = ax + (bx - ax) * f + out_dx * 0.004, ay + (by - ay) * f + out_dy * 0.004
        if skip and skip(x, y, z): continue
        res.append(box((x, y, z), (rr.uniform(0.06, 0.1), 0.03, rr.uniform(0.035, 0.05)), rot=(0, 0, a)))
    return res


# ------------------------------------------------------------------ the plinth (same for every level)
def plinth(p):
    rr = random.Random(5)
    rock = [cyl((0, 0, Z0 / 2 - 0.01), 0.97, 1.0, Z0 + 0.02, seg=40)]
    for k in range(16):
        a = k / 16 * 2 * math.pi + rr.uniform(-0.1, 0.1)
        rock.append(box((math.cos(a) * 0.92, math.sin(a) * 0.92, Z0 * 0.45), (rr.uniform(0.25, 0.38), 0.22, Z0 * rr.uniform(0.8, 1.05)), rot=(rr.uniform(-0.2, 0.2), rr.uniform(-0.2, 0.2), a + math.pi / 2)))
    steps = [box((0, -0.93 - 0.02 * k, Z0 * (2 - k) / 3 + 0.005), (0.44 + 0.08 * k, 0.12, Z0 / 3 + 0.01)) for k in range(3)]
    cpart(p, ROCK, rock, cut=[box((0, -1.05, Z0 / 2), (0.62, 0.32, Z0 * 1.5))], voxel=0.02, smooth=2, lump=0.025, lump_scale=0.15, tris=1100, cut_below=-0.03, seed=91)
    cpart(p, PAVE, [cyl((0, 0, Z0 - 0.005), 0.9, 0.9, 0.03, seg=40)], voxel=0.014, smooth=1, lump=0.004, tris=400, seed=92)
    cpart(p, STONE2, steps, voxel=0.012, smooth=1, lump=0.004, tris=300, seed=93)
    # a ring of darker rocks around the foot
    boulders = [sphere((math.cos(a) * 1.0, math.sin(a) * 1.0, 0.03), (rr.uniform(0.07, 0.12), rr.uniform(0.06, 0.1), rr.uniform(0.05, 0.08)), rot=(0, 0, a))
                for a in [k / 22 * 2 * math.pi + rr.uniform(-0.1, 0.1) for k in range(22)] if abs(a - 1.5 * math.pi) > 0.32]
    cpart(p, ROCK2, boulders, voxel=0.014, smooth=2, lump=0.012, lump_scale=0.1, tris=700, cut_below=-0.02, seed=94)


# ------------------------------------------------------------------ the castle body for a damage level
GATE = (0.0, WY - 0.07)     # gatehouse centre


def gate_cut():
    gx, gy = GATE
    return [box((gx, gy, Z0 + 0.15), (0.2, 0.7, 0.3)), cylS((gx, gy, Z0 + 0.3), 0.1, 0.1, 0.7, rot=(math.pi / 2, 0, 0), seg=20)]


def breach_cut():
    out = []
    for k, (x, z, a) in enumerate([(-0.42, Z0 + 0.36, 0.5), (-0.47, Z0 + 0.28, 0.3), (-0.37, Z0 + 0.26, -0.4), (-0.42, Z0 + 0.18, 0.1), (-0.52, Z0 + 0.4, 0.8), (-0.32, Z0 + 0.38, -0.7)]):
        out.append(box((x, WY, z), (0.13, 0.5, 0.17), rot=(0.2 * k % 0.5, 0, a)))
    return out


def build_body(L):
    p = prop('castle_%d' % L)
    plinth(p)
    if L == 3: return build_rubble(p)
    # --- corner towers
    for i, (c, s) in enumerate(((FL, 2), (BL, 3), (BR, 4))):
        cpart(p, STONE, tower_prims(c, TR, TH), voxel=0.013, smooth=3, lump=0.008, lump_scale=0.25, tris=800, cut_below=Z0 - 0.03, seed=s)
    if L < 2:
        cpart(p, STONE, tower_prims(FR, TR, TH), voxel=0.013, smooth=3, lump=0.008, lump_scale=0.25, tris=800, cut_below=Z0 - 0.03, seed=5)
    else:
        cut = jag_cut(FR, TR, Z0 + 0.6, 9, 0.07) + [cyl((FR[0], FR[1], Z0 + 0.85), TR - 0.08, TR - 0.08, 0.5, seg=20)]
        cpart(p, STONE, tower_prims(FR, TR, TH), cut=cut, voxel=0.013, smooth=2, lump=0.008, lump_scale=0.25, tris=1000, cut_below=Z0 - 0.03, seed=5)
        cpart(p, SOOT, [cyl((FR[0], FR[1], Z0 + 0.5), TR - 0.07, TR - 0.07, 0.04, seg=20)], voxel=0.012, smooth=2, lump=0.004, tris=120)
    # --- keep
    cpart(p, STONE, keep_prims(), voxel=0.014, smooth=2, lump=0.008, lump_scale=0.25, tris=900, cut_below=Z0 - 0.03, seed=1)
    kx, ky = KP
    band = [box((kx, ky, KH - 0.04), (KS * 2 + 0.09, KS * 2 + 0.09, 0.08)), box((kx, ky, Z0 + 0.62), (KS * 2 + 0.03, KS * 2 + 0.03, 0.04))]
    cpart(p, STONE3, band, voxel=0.012, smooth=1, lump=0.004, tris=300, seed=6)
    quoins = []
    for (cx_, cy_) in keep_corners():
        for k in range(9):
            z = Z0 + 0.12 + k * 0.115
            w = 0.07 if k % 2 == 0 else 0.05
            quoins.append(box((cx_ - math.copysign(0.012, cx_ - kx), cy_ - math.copysign(0.012, cy_ - ky), z), (w, w, 0.06), rot=(0, 0, 0)))
    cpart(p, STONE3, quoins, voxel=0.009, smooth=1, lump=0.003, tris=700, seed=7)
    # bartizans: little corner turrets on the keep top with pointy blue caps
    bz, bcap = [], []
    for (cx_, cy_) in keep_corners():
        if L >= 2 and cx_ > 0 and cy_ < ky: continue        # the front-right one has been knocked off
        bz += [cyl((cx_, cy_, KH - 0.02), 0.075, 0.075, 0.2, seg=20), cyl((cx_, cy_, KH - 0.14), 0.075, 0.02, 0.08, seg=20)]
        bcap.append(cyl((cx_, cy_, KH + 0.15), 0.1, 0.008, 0.14, seg=20))
    cpart(p, STONE, bz, voxel=0.01, smooth=2, lump=0.004, tris=500, seed=8)
    cpart(p, ROOF, bcap, voxel=0.008, smooth=1, lump=0.002, tris=300, matname='gloss_roof')
    # --- curtain walls (front split by the gatehouse) and merlons all round
    gx, gy = GATE
    walls = [seg_box(-0.62, WY, -0.2, WY, Z0 - 0.02, WH, WT), seg_box(0.2, WY, 0.62, WY, Z0 - 0.02, WH, WT),
             seg_box(-0.62, WY, -0.62, 0.62, Z0 - 0.02, WH, WT), seg_box(0.62, WY, 0.62, 0.62, Z0 - 0.02, WH, WT), seg_box(-0.62, 0.62, 0.62, 0.62, Z0 - 0.02, WH, WT)]
    m = merlons(-0.62 + TR, WY, -0.21, WY, WH, 3, WT, skip=(1,) if L >= 1 else ()) + merlons(0.21, WY, 0.62 - TR, WY, WH, 3, WT, skip=(1,) if L >= 1 else ())
    if L >= 2: m = [b for b in m if abs(b[1].translation.x + 0.42) > 0.12]
    for (ax, ay, bx, by) in ((-0.62, WY + TR, -0.62, 0.62 - TR), (0.62, WY + TR, 0.62, 0.62 - TR), (-0.62 + TR, 0.62, 0.62 - TR, 0.62)):
        m += merlons(ax, ay, bx, by, WH, 6, WT)
    cut = gate_cut() + (breach_cut() if L >= 2 else [])
    cpart(p, STONE, walls + m, cut=cut, voxel=0.012, smooth=2, lump=0.007, lump_scale=0.25, tris=1800, cut_below=Z0 - 0.03, seed=10)
    walk = [seg_box(-0.62, WY + 0.05, 0.62, WY + 0.05, WH - 0.05, WH - 0.02, 0.05)]
    cpart(p, PAVE, [box((0, 0.02, Z0 + 0.012), (1.1, 1.1, 0.02))], voxel=0.02, smooth=1, lump=0.003, tris=60)
    # --- gatehouse: a tall block over the gate with its own merlons, arch stones, portcullis, door, drawbridge
    gh = [box((gx, gy, Z0 + 0.32), (0.44, 0.27, 0.66))] + merlons(gx - 0.22, gy - 0.135, gx + 0.22, gy - 0.135, Z0 + 0.65, 3, 0.07) + merlons(gx - 0.22, gy + 0.135, gx + 0.22, gy + 0.135, Z0 + 0.65, 3, 0.07)
    cpart(p, STONE, gh, cut=gate_cut(), voxel=0.012, smooth=2, lump=0.007, tris=900, cut_below=Z0 - 0.03, seed=11)
    arch = []
    for k in range(9):
        a = math.pi * k / 8
        arch.append(box((gx + math.cos(a) * 0.125, gy - 0.14, Z0 + 0.3 + math.sin(a) * 0.125), (0.05, 0.03, 0.055), rot=(0, -a + math.pi / 2, 0)))
    arch += [box((gx + sx * 0.125, gy - 0.14, Z0 + z), (0.055, 0.03, 0.065)) for sx in (-1, 1) for z in (0.05, 0.15, 0.24)]
    if L >= 2: arch = [a for i, a in enumerate(arch) if i not in (5, 6)]
    cpart(p, STONE3, arch, voxel=0.008, smooth=1, lump=0.003, tris=600, seed=12)
    if L < 2:
        planks = [box((gx + x, gy + 0.05, Z0 + 0.15), (0.068, 0.035, 0.3)) for x in (-0.07, 0.0, 0.07)] + [cylS((gx, gy + 0.05, Z0 + 0.3), 0.1, 0.1, 0.035, rot=(math.pi / 2, 0, 0), seg=20)]
        cpart(p, WOOD, planks, voxel=0.007, smooth=1, lump=0.002, tris=400)
        grid = [box((gx + x, gy - 0.1, Z0 + 0.3), (0.016, 0.016, 0.2)) for x in (-0.06, -0.02, 0.02, 0.06)] + [box((gx, gy - 0.1, Z0 + z), (0.19, 0.016, 0.016)) for z in (0.24, 0.32, 0.4)]
        cpart(p, IRON, grid + [cylS((gx + x, gy - 0.1, Z0 + 0.195), 0.012, 0.0, 0.03, rot=(math.pi, 0, 0), seg=8) for x in (-0.06, -0.02, 0.02, 0.06)], voxel=0.005, smooth=1, lump=0, tris=500)
    else:
        cpart(p, SOOT, [box((gx, gy + 0.07, Z0 + 0.16), (0.2, 0.02, 0.32))], voxel=0.01, smooth=1, lump=0, tris=40)
        cpart(p, IRON, [box((gx + 0.04, gy - 0.12, Z0 + 0.05), (0.19, 0.016, 0.016), rot=(0.3, 0.5, 0.2)), box((gx - 0.05, gy - 0.12, Z0 + 0.1), (0.016, 0.016, 0.18), rot=(0.4, 0.6, 0))], voxel=0.005, smooth=1, lump=0, tris=100)
    # drawbridge down over the steps, with chains
    db_rot = (-0.42, 0, 0)
    cpart(p, WOOD, [box((gx, gy - 0.3, Z0 - 0.045), (0.22, 0.34, 0.035), rot=db_rot)], voxel=0.008, smooth=1, lump=0.002, tris=200)
    cpart(p, WOOD_D, [box((gx + x, gy - 0.3, Z0 - 0.025), (0.01, 0.34, 0.01), rot=db_rot) for x in (-0.06, 0.0, 0.06)], voxel=0.005, smooth=1, lump=0, tris=120)
    chains = []
    for sx in (-1, 1):
        chains += capsule((gx + sx * 0.1, gy - 0.14, Z0 + 0.5), (gx + sx * 0.1, gy - 0.45, Z0 - 0.1), 0.008, seg=6)
    cpart(p, IRON, chains, voxel=0.005, smooth=1, lump=0, tris=120)
    # --- trims on towers
    rings, dens = [], []
    for c in (FL, BL, BR) + ((FR,) if L < 2 else ()):
        a, b = parapet(c, TR, TH); rings += a; dens += b
    cpart(p, STONE3, rings, voxel=0.011, smooth=2, lump=0.004, tris=700, seed=13)
    cpart(p, STONE2, dens, voxel=0.009, smooth=1, lump=0.003, tris=600, seed=14)
    # --- stone texture: raised blocks all over (towers all round, walls on their outer faces, keep faces)
    br = []
    for c, s in ((FL, 21), (BL, 22), (BR, 23)): br += bricks_on_cyl(c, TR, 16, (Z0 + 0.12, TH - 0.15), s, ar=(-math.pi, math.pi))
    br += bricks_on_cyl(FR, TR, 16 if L < 2 else 8, (Z0 + 0.12, TH - 0.15 if L < 2 else Z0 + 0.5), 24, ar=(-math.pi, math.pi))
    nob = (lambda x, y, z: -0.52 < x < -0.3 and z > Z0 + 0.15) if L >= 2 else None
    br += face_bricks(-0.6, WY - WT / 2, -0.22, WY - WT / 2, Z0, WH, 0, -1, 7, 31, nob) + face_bricks(0.22, WY - WT / 2, 0.6, WY - WT / 2, Z0, WH, 0, -1, 7, 32)
    br += face_bricks(-0.62 - WT / 2, WY + 0.2, -0.62 - WT / 2, 0.42, Z0, WH, -1, 0, 7, 33) + face_bricks(0.62 + WT / 2, WY + 0.2, 0.62 + WT / 2, 0.42, Z0, WH, 1, 0, 7, 34)
    br += face_bricks(-0.42, 0.62 + WT / 2, 0.42, 0.62 + WT / 2, Z0, WH, 0, 1, 8, 35)
    for (ax, ay, bx, by, dx, dy, s) in ((kx - KS, ky - KS - 0.002, kx + KS, ky - KS - 0.002, 0, -1, 41), (kx - KS - 0.002, ky - KS, kx - KS - 0.002, ky + KS, -1, 0, 42), (kx + KS + 0.002, ky - KS, kx + KS + 0.002, ky + KS, 1, 0, 43)):
        br += face_bricks(ax, ay, bx, by, Z0 + 0.2, KH - 0.1, dx, dy, 12, s, (lambda x, y, z: abs(x - kx) < 0.1 and z > Z0 + 0.75) if dy else None)
    cpart(p, STONE2, br, voxel=0.008, smooth=1, lump=0.003, tris=1800, seed=15)
    # --- windows: arrow slits on the towers, arched windows on the keep (the big front one glows warm)
    dark = []
    for c in (FL, BL, BR) + ((FR,) if L < 2 else ()):
        for a in (FRONT, FRONT + math.pi / 2, FRONT - math.pi / 2, FRONT + math.pi):
            dark.append(slit(c, TR, a, Z0 + 0.55))
        dark.append(slit(c, TR, FRONT + (0.8 if c[0] < 0 else -0.8), Z0 + 0.3, h=0.09))
    fy = ky - KS - 0.004
    for x in (-0.13, 0.13): dark += arch_window(kx + x, fy, Z0 + 0.42, 0.06, 0.1)
    for sx in (-1, 1): dark += [box((kx + sx * (KS + 0.004), ky, Z0 + 0.8), (0.04, 0.07, 0.12)), cylS((kx + sx * (KS + 0.004), ky, Z0 + 0.86), 0.035, 0.035, 0.04, rot=(0, math.pi / 2, 0), seg=12)]
    cpart(p, DARK, dark, voxel=0.007, smooth=1, lump=0, tris=900)
    glow = arch_window(kx, fy, Z0 + 0.84, 0.09, 0.13)
    sill = [box((kx, fy - 0.012, Z0 + 0.76), (0.13, 0.04, 0.025))] + [box((kx + x, fy - 0.012, Z0 + 0.35), (0.09, 0.04, 0.02)) for x in (-0.13, 0.13)]
    cpart(p, STONE3, sill, voxel=0.007, smooth=1, lump=0.002, tris=200)
    cpart(p, GLOW if L < 2 else DARK, glow, voxel=0.007, smooth=1, lump=0, tris=150, matname='glow_window' if L < 2 else None)
    cpart(p, WOOD_D, [box((kx, fy - 0.02, Z0 + 0.85), (0.012, 0.012, 0.15)), box((kx, fy - 0.02, Z0 + 0.84), (0.1, 0.012, 0.012))], voxel=0.005, smooth=1, lump=0, tris=80)
    # --- banners: a long one on the keep, short ones on the front towers; emblem: golden foot
    def banner(x, y, ztop, w, h, torn=False, rotz=0.0):
        body = [box((x, y, ztop - h / 2), (w, 0.016, h))]
        tail = [cylS((x, y, ztop - h - 0.035), w / 2, 0.0, 0.07, rot=(math.pi, 0, rotz), seg=3, scale=(1, 0.15, 1))] if not torn else []
        if torn: body = [box((x - w * 0.2, y, ztop - h * 0.3), (w * 0.55, 0.016, h * 0.6), rot=(0, 0.25, 0)), box((x + w * 0.25, y, ztop - h * 0.2), (w * 0.4, 0.016, h * 0.4), rot=(0, -0.2, 0))]
        rod = [cylS((x, y - 0.012, ztop + 0.01), 0.012, 0.012, w + 0.06, rot=(0, math.pi / 2, 0), seg=8)]
        trim = [box((x, y - 0.006, ztop - 0.02), (w, 0.012, 0.025))] + ([] if torn else [box((x + sx * (w / 2 - 0.008), y - 0.006, ztop - h / 2), (0.014, 0.012, h)) for sx in (-1, 1)])
        foot = [] if torn else [sphere((x, y - 0.012, ztop - h * 0.52), (w * 0.17, 0.008, w * 0.26))] + [sphere((x - w * 0.18 + w * 0.12 * k, y - 0.012, ztop - h * 0.52 + w * 0.34 - w * 0.03 * abs(k - 1.5)), w * 0.06) for k in range(4)]
        return body + tail, rod + trim + foot
    bb, bg = [], []
    for (x, y, zt, w, h, torn) in ((kx, fy - 0.012, KH - 0.1, 0.19, 0.3, L >= 2), (FL[0], FL[1] - TR - 0.018, TH - 0.14, 0.12, 0.22, False), (FR[0], FR[1] - TR - 0.018, TH - 0.14, 0.12, 0.22, False)):
        if L >= 2 and x > 0.3: continue
        a, b = banner(x, y, zt, w, h, torn); bb += a; bg += b
    cpart(p, BANNER, bb, voxel=0.006, smooth=1, lump=0.001, tris=500, matname='banner_blue')
    cpart(p, GOLD, bg, voxel=0.005, smooth=1, lump=0, tris=500, matname='gloss_gold')
    # --- torches either side of the gate
    tor, fl_ = [], []
    for sx in (-1, 1):
        x = gx + sx * 0.27
        tor += capsule((x, gy - 0.14, Z0 + 0.3), (x, gy - 0.2, Z0 + 0.42), 0.012, seg=6) + [cylS((x, gy - 0.2, Z0 + 0.44), 0.028, 0.02, 0.05, seg=10)]
        if not (L >= 2 and sx > 0): fl_ += [sphere((x, gy - 0.2, Z0 + 0.49), (0.03, 0.03, 0.045)), cylS((x, gy - 0.2, Z0 + 0.53), 0.025, 0.0, 0.07, seg=10)]
    cpart(p, WOOD_D, tor, voxel=0.005, smooth=1, lump=0, tris=160)
    cpart(p, IRON, [box((gx + sx * 0.27, gy - 0.14, Z0 + 0.32), (0.05, 0.02, 0.05)) for sx in (-1, 1)], voxel=0.005, smooth=1, lump=0, tris=60)
    if fl_: cpart(p, FIRE, fl_, voxel=0.005, smooth=1, lump=0, tris=150, matname='glow_torch')
    # --- shield over the gate: blue with a golden foot
    sc = (gx, gy - 0.142, Z0 + 0.52) if L < 2 else (gx + 0.02, gy - 0.142, Z0 + 0.51)
    srot = (0, 0, 0) if L < 2 else (0, 0.4, 0)
    sh = [box(sc, (0.12, 0.03, 0.085), rot=srot), cylS((sc[0], sc[1], sc[2] - 0.042), 0.06, 0.0, 0.065, rot=(math.pi, 0, 0), seg=4, scale=(1, 0.45, 1))]
    cpart(p, BANNER, sh, voxel=0.006, smooth=1, lump=0.001, tris=200, matname='gloss_shield')
    ft = [sphere((sc[0], sc[1] - 0.017, sc[2] - 0.018), (0.02, 0.009, 0.03))] + [sphere((sc[0] - 0.022 + 0.015 * k, sc[1] - 0.017, sc[2] + 0.027 - 0.004 * abs(k - 1.3)), 0.008) for k in range(4)]
    cpart(p, GOLD, ft, voxel=0.004, smooth=1, lump=0, tris=120, matname='gloss_gold')
    # --- damage: cracks, scorch, rubble, embers
    cr = []
    if L >= 1:
        cr += wall_crack(0.5, Z0 + 0.38, 6, -0.035, -0.06, 51, y=WY - WT / 2)
        cr += cyl_crack(FR, TR, FRONT + 0.45, Z0 + 0.8, 6, -0.12, -0.08, 52)
        cr += [((k, m_, x) ) for (k, m_, x) in crack_path([(kx + 0.2, fy - 0.003, KH - 0.12), (kx + 0.16, fy - 0.003, KH - 0.22), (kx + 0.21, fy - 0.003, KH - 0.3), (kx + 0.17, fy - 0.003, KH - 0.4)])]
    if L >= 2:
        cr += wall_crack(-0.25, Z0 + 0.36, 5, 0.03, -0.06, 54, y=WY - WT / 2)
        cr += cyl_crack(FL, TR, FRONT + 0.35, Z0 + 0.85, 7, -0.1, -0.09, 55)
        cr += crack_path([(kx - 0.22, fy - 0.003, Z0 + 0.95), (kx - 0.17, fy - 0.003, Z0 + 0.84), (kx - 0.22, fy - 0.003, Z0 + 0.72), (kx - 0.18, fy - 0.003, Z0 + 0.6), (kx - 0.21, fy - 0.003, Z0 + 0.5)])
        cr += cyl_crack(FR, TR, FRONT - 0.5, Z0 + 0.45, 5, 0.12, -0.08, 57)
    if cr: cpart(p, CRACK, cr, voxel=0.006, smooth=1, lump=0, tris=1200 if L >= 2 else 700)
    sc_ = []
    if L >= 1: sc_ += [sphere((0.4, WY - WT / 2 + 0.006, Z0 + 0.25), (0.09, 0.008, 0.07), rot=(0, 0.3, 0)), sphere(on_cyl(FR, TR, FRONT - 0.3, Z0 + 0.4, -0.004), (0.08, 0.008, 0.1), rot=(0, 0, FRONT - 0.3 + math.pi / 2))]
    if L >= 2: sc_ += [sphere((kx, fy + 0.006, Z0 + 1.0), (0.1, 0.008, 0.07)), sphere((-0.42, WY - WT / 2 + 0.006, Z0 + 0.2), (0.1, 0.008, 0.08)), sphere((gx, gy - 0.135, Z0 + 0.43), (0.1, 0.008, 0.06))]
    if sc_: cpart(p, SCORCH, sc_, voxel=0.006, smooth=1, lump=0, tris=300)
    if L >= 2:
        a1, b1 = rubble((-0.42, -0.8), 11, 0.18, 61, 0.05)
        a2, b2 = rubble((0.72, -0.78), 10, 0.2, 62, 0.05)
        cpart(p, STONE, a1 + a2, voxel=0.01, smooth=1, lump=0.005, tris=800, cut_below=Z0 - 0.02)
        cpart(p, STONE2, b1 + b2, voxel=0.01, smooth=1, lump=0.005, tris=500, cut_below=Z0 - 0.02)
        cpart(p, ROOF2, [box((0.92, -0.5, Z0 + 0.02), (0.07, 0.05, 0.02), rot=(0.2, 0.1, 0.7)), box((0.48, -0.86, Z0 + 0.02), (0.06, 0.05, 0.02), rot=(0.3, 0, 2.1))], voxel=0.008, smooth=1, lump=0.002, tris=100, matname='gloss_roof_bits')
        cpart(p, FIRE, [sphere((-0.42, WY + 0.02, Z0 + 0.2), (0.05, 0.04, 0.04)), sphere((FR[0], FR[1], Z0 + 0.55), (0.06, 0.06, 0.03)), sphere((0.68, -0.8, Z0 + 0.06), 0.03)], voxel=0.006, smooth=1, lump=0.002, tris=150, matname='glow_ember')
    return p


def heap_h(x, y):
    d = ((x - 0.02) / 0.9) ** 2 + ((y - 0.02) / 0.82) ** 2
    return Z0 + 0.32 * max(0.0, 1 - d) ** 0.6


def build_rubble(p):
    rr = random.Random(51)
    heap = [sphere((0.02, 0.02, Z0), (0.9, 0.82, 0.3)), sphere((-0.4, 0.25, Z0 + 0.02), (0.45, 0.42, 0.28)), sphere((0.42, -0.2, Z0), (0.42, 0.42, 0.24)), sphere((0.15, 0.4, Z0 + 0.04), (0.4, 0.32, 0.26))]
    cpart(p, '#a8a090', heap, voxel=0.025, smooth=3, lump=0.035, lump_scale=0.12, tris=700, cut_below=Z0 - 0.02, seed=50)
    a, b, c = [], [], []
    for k in range(70):
        ang = rr.uniform(0, 2 * math.pi); d = math.sqrt(rr.random()) * 0.96
        x, y = 0.02 + math.cos(ang) * d * 0.9, 0.02 + math.sin(ang) * d * 0.82
        s = rr.uniform(0.07, 0.16) * (1.15 - 0.45 * d)
        pp = box((x, y, heap_h(x, y) + s * 0.05), (s * rr.uniform(1.1, 1.6), s, s * rr.uniform(0.6, 0.85)), rot=(rr.uniform(-0.6, 0.6), rr.uniform(-0.6, 0.6), rr.uniform(0, 3)))
        u = rr.random(); (a if u < 0.5 else b if u < 0.82 else c).append(pp)
    cpart(p, STONE, a, voxel=0.013, smooth=1, lump=0.007, tris=1300, cut_below=Z0 - 0.02, seed=52)
    cpart(p, STONE2, b, voxel=0.013, smooth=1, lump=0.007, tris=900, cut_below=Z0 - 0.02, seed=53)
    cpart(p, STONE3, c, voxel=0.013, smooth=1, lump=0.007, tris=500, cut_below=Z0 - 0.02, seed=54)
    # stumps: the front-left and back-right towers and the keep, jagged with sooty hollows
    for (cc, z, s) in ((FL, Z0 + 0.45, 61), (BR, Z0 + 0.55, 62)):
        cpart(p, STONE, tower_prims(cc, TR, TH), cut=jag_cut(cc, TR, z, s, 0.08) + [cyl((cc[0], cc[1], z + 0.2), TR - 0.08, TR - 0.08, 0.35, seg=20)], voxel=0.013, smooth=2, lump=0.009, tris=700, cut_below=Z0 - 0.03, seed=s)
        cpart(p, SOOT, [cyl((cc[0], cc[1], z - 0.06), TR - 0.07, TR - 0.07, 0.04, seg=20)], voxel=0.012, smooth=1, lump=0.004, tris=100)
    kx, ky = KP
    kc = [box((kx, ky, Z0 + 0.62 + 1.0), (1.0, 1.0, 2.0))]       # everything above ~0.6 is gone ...
    for k in range(10):                                              # ... with a jagged, broken top edge
        a = k / 10 * 2 * math.pi
        kc.append(box((kx + math.cos(a) * KS, ky + math.sin(a) * KS, Z0 + 0.5 + rr.uniform(-0.12, 0.1) - 0.08 * math.sin(a)), (0.2, 0.2, 0.2), rot=(rr.uniform(-0.6, 0.6), rr.uniform(-0.6, 0.6), a)))
    kc.append(box((kx, ky, Z0 + 0.62), (KS * 2 - 0.12, KS * 2 - 0.12, 0.5)))
    cpart(p, STONE, keep_prims(), cut=kc, voxel=0.014, smooth=2, lump=0.009, tris=900, cut_below=Z0 - 0.03, seed=63)
    cpart(p, SOOT, [box((kx, ky, Z0 + 0.36), (KS * 2 - 0.12, KS * 2 - 0.12, 0.03))], voxel=0.012, smooth=1, lump=0.004, tris=60)
    cpart(p, CRACK, cyl_crack(FL, TR, FRONT + 0.3, Z0 + 0.4, 5, -0.1, -0.07, 66) + crack_path([(kx - 0.1, ky - KS - 0.003, Z0 + 0.5), (kx - 0.05, ky - KS - 0.003, Z0 + 0.4), (kx - 0.1, ky - KS - 0.003, Z0 + 0.3)]), voxel=0.006, smooth=1, lump=0, tris=400)
    # a leaning chunk of front wall with merlons, half buried at the front right
    from mathutils import Euler as _E, Vector as _V
    M = Matrix.LocRotScale(_V((0.32, -0.58, Z0 + 0.04)), _E((0.45, 0.0, -0.3)), _V((1, 1, 1)))
    wp = [box((0, 0, 0.12), (0.4, 0.13, 0.28)), box((-0.11, 0, 0.31), (0.08, 0.13, 0.1)), box((0.06, 0, 0.31), (0.08, 0.13, 0.1))]
    cpart(p, STONE, [(k, M @ m, x) for (k, m, x) in wp], voxel=0.012, smooth=2, lump=0.007, tris=500, cut_below=Z0 - 0.02, seed=70)
    # roof bits, the tip of a roof, planks, a torn banner, soot and embers
    tiles = []
    for _ in range(16):
        x, y = rr.uniform(-0.75, 0.85), rr.uniform(-0.65, 0.65)
        tiles.append(box((x, y, heap_h(x, y) + 0.01), (0.12, 0.09, 0.03), rot=(rr.uniform(-0.5, 0.5), rr.uniform(-0.5, 0.5), rr.uniform(0, 3))))
    cpart(p, ROOF, tiles, voxel=0.01, smooth=1, lump=0.003, tris=450, matname='gloss_roof_bits')
    T = Matrix.LocRotScale(_V((0.5, 0.2, Z0 + 0.22)), _E((1.25, 0.2, 0.9)), _V((1, 1, 1)))
    cpart(p, ROOF, [(k, T @ m, x) for (k, m, x) in [cyl((0, 0, 0.13), roof_r(0.28, 0.34, 0.0), 0.012, 0.28, seg=20)]], voxel=0.011, smooth=2, lump=0.003, tris=300, matname='gloss_roof_bits')
    cpart(p, GOLD, [('sphere', T @ _xf((0, 0, 0.29), (0, 0, 0), (0.035, 0.035, 0.035)), 12)], voxel=0.006, smooth=1, lump=0, tris=60, matname='gloss_gold')
    cpart(p, WOOD, [box((-0.2, -0.72, Z0 + 0.08), (0.08, 0.035, 0.3), rot=(1.2, 0.0, 0.6)), box((0.02, -0.78, Z0 + 0.05), (0.07, 0.035, 0.24), rot=(1.4, 0.2, -0.5))], voxel=0.008, smooth=1, lump=0.003, tris=200)
    cpart(p, BANNER, [box((-0.45, -0.5, heap_h(-0.45, -0.5) + 0.02), (0.15, 0.2, 0.016), rot=(0.25, 0.2, 0.4))], voxel=0.006, smooth=1, lump=0.001, tris=100, matname='banner_blue')
    cpart(p, SCORCH, [sphere((-0.15, -0.05, heap_h(-0.15, -0.05)), (0.18, 0.14, 0.04)), sphere((0.3, 0.25, heap_h(0.3, 0.25)), (0.14, 0.12, 0.04))], voxel=0.012, smooth=2, lump=0.006, tris=200)
    cpart(p, FIRE, [sphere((-0.15, -0.08, heap_h(-0.15, -0.08) + 0.03), 0.035), sphere((0.3, 0.22, heap_h(0.3, 0.22) + 0.03), 0.03), sphere((0.05, 0.4, heap_h(0.05, 0.4) + 0.02), 0.028)], voxel=0.006, smooth=1, lump=0, tris=120, matname='glow_ember')
    return p


# ------------------------------------------------------------------ roofs (origin = roof base centre)
def build_roof(name, r, h, loc, hole=False, seg=32, rotz=0.0):
    p = prop_at(name, loc)
    hz = h * 0.36; hr = roof_r(r, h, hz); ha = FRONT + 0.55
    cut = [sphere((math.cos(ha) * hr, math.sin(ha) * hr, hz), 0.08)] if hole else None
    cpart(p, ROOF, roof_prims(r, h, seg, rotz=rotz), cut=cut, voxel=0.01, smooth=2, lump=0.003, lump_scale=0.2, tris=900, matname='gloss_roof', seed=hash(name) & 0xff)
    cpart(p, GOLD, roof_bands(r, h, seg, rotz) + [cylS((0, 0, 0.012), r + 0.028, r + 0.022, 0.03, rot=(0, 0, rotz), seg=seg)], cut=cut, voxel=0.007, smooth=1, lump=0, tris=900, matname='gloss_gold')
    cpart(p, GOLD, [sphere((0, 0, h + 0.035), 0.036), cyl((0, 0, h - 0.01), 0.012, 0.012, 0.08, seg=8)], voxel=0.006, smooth=1, lump=0, tris=120, matname='gloss_gold')
    if hole:
        hp = (math.cos(ha) * (hr - 0.03), math.sin(ha) * (hr - 0.03), hz)
        cpart(p, DARK, [sphere(hp, 0.055)], voxel=0.008, smooth=1, lump=0, tris=100)
        cpart(p, WOOD_D, capsule((hp[0] - 0.055, hp[1] + 0.01, hp[2] - 0.045), (hp[0] + 0.045, hp[1] - 0.02, hp[2] + 0.045), 0.01, seg=6), voxel=0.006, smooth=1, lump=0, tris=60)
        cpart(p, ROOF2, [box((hp[0] + 0.065, hp[1] - 0.05, hp[2] + 0.03), (0.055, 0.02, 0.045), rot=(0.6, 0.2, 0.7))], voxel=0.007, smooth=1, lump=0, tris=60, matname='gloss_roof2')
    return p


# ------------------------------------------------------------------ flags (origin = pole base)
def build_flag(name, loc, state):
    p = prop_at(name, loc)
    H = 0.32
    if state == 0:
        pole = capsule((0, 0, 0), (0, 0, H), 0.011)
        cloth = [cylS((0.15, 0, H - 0.075), 0.075, 0.008, 0.28, rot=(0, math.pi / 2, 0), scale=(1, 0.16, 1), seg=4)]
        stripe = [cylS((0.07, -0.002, H - 0.075), 0.054, 0.038, 0.05, rot=(0, math.pi / 2, 0), scale=(1, 0.2, 1), seg=4)]
    elif state == 1:
        tip = (0.07, 0, H - 0.02)
        pole = capsule((0, 0, 0), (0.0, 0, H * 0.55), 0.011) + capsule((0.0, 0, H * 0.55), tip, 0.011)
        cloth = [cylS((tip[0] + 0.11, 0, tip[2] - 0.12), 0.07, 0.008, 0.26, rot=(0, math.pi / 2 + 0.75, 0), scale=(1, 0.16, 1), seg=4)]
        stripe = [cylS((tip[0] + 0.045, -0.002, tip[2] - 0.05), 0.05, 0.035, 0.05, rot=(0, math.pi / 2 + 0.75, 0), scale=(1, 0.2, 1), seg=4)]
    elif state == 2:
        tip = (0.13, -0.02, H * 0.62)
        pole = capsule((0, 0, 0), (0.0, 0, H * 0.45), 0.011) + capsule((0.0, 0, H * 0.45), tip, 0.011)
        cloth = [cylS((tip[0] + 0.015, tip[1], tip[2] - 0.09), 0.04, 0.008, 0.17, rot=(0, math.pi - 0.15, 0), scale=(1, 0.18, 1), seg=4),
                 cylS((tip[0] - 0.03, tip[1], tip[2] - 0.06), 0.03, 0.006, 0.11, rot=(0, math.pi + 0.25, 0), scale=(1, 0.18, 1), seg=4)]
        stripe = [sphere((tip[0] - 0.005, tip[1] - 0.004, tip[2] - 0.025), (0.035, 0.008, 0.02))]
    else:
        tip = (0.18, -0.05, 0.36)
        pole = capsule((0, 0, -0.08), tip, 0.012)
        cloth = [cylS((tip[0] + 0.09, tip[1], tip[2] - 0.06), 0.055, 0.01, 0.18, rot=(0, math.pi / 2 + 0.45, 0), scale=(1, 0.16, 1), seg=4),
                 cylS((tip[0] + 0.05, tip[1], tip[2] - 0.11), 0.03, 0.006, 0.1, rot=(0, math.pi / 2 + 0.9, 0), scale=(1, 0.16, 1), seg=4)]
        stripe = [cylS((tip[0] + 0.03, tip[1] - 0.003, tip[2] - 0.03), 0.04, 0.03, 0.04, rot=(0, math.pi / 2 + 0.45, 0), scale=(1, 0.2, 1), seg=4)]
    cpart(p, WOOD_D, pole, voxel=0.006, smooth=1, lump=0, tris=120)
    cpart(p, BANNER, cloth, voxel=0.006, smooth=2, lump=0.002, tris=300, matname='cloth_flag')
    cpart(p, FLAG, stripe, voxel=0.005, smooth=1, lump=0, tris=120, matname='cloth_gold')
    if state < 3:
        cpart(p, GOLD, [sphere((0, 0, H + 0.01) if state == 0 else (pole[-1][1].translation.x, pole[-1][1].translation.y, pole[-1][1].translation.z), 0.02)], voxel=0.005, smooth=1, lump=0, tris=60, matname='gloss_gold')
    return p


# ------------------------------------------------------------------ build everything
for L in range(4): build_body(L)
ROOF_T = (TR + 0.07, 0.5)
ROOF_K = (KS * math.sqrt(2) + 0.09, 0.6)
# the two back towers get fixed roofs inside the body (they never fall); add them to every intact level
for L in range(3):
    body = bpy.data.objects['castle_%d' % L]
    for c in (BL, BR):
        rp = build_roof('tmp_roof', ROOF_T[0], ROOF_T[1], (c[0], c[1], TH))
        for ch in list(rp.children):
            mw = ch.matrix_world.copy(); ch.parent = body; ch.matrix_world = mw
        bpy.data.objects.remove(rp)
build_roof('roof_fl_0', ROOF_T[0], ROOF_T[1], (FL[0], FL[1], TH))
build_roof('roof_fl_1', ROOF_T[0], ROOF_T[1], (FL[0], FL[1], TH), hole=True)
build_roof('roof_fr', ROOF_T[0], ROOF_T[1], (FR[0], FR[1], TH))
build_roof('roof_k', ROOF_K[0], ROOF_K[1], (KP[0], KP[1], KH), seg=4, rotz=math.pi / 4)
m = prop_at('roof_fr_down', (0.86, -0.92, Z0 + 0.1), (math.radians(-12), math.radians(102), math.radians(-35)))
TIP = (KP[0], KP[1], KH + ROOF_K[1] + 0.03)
for s in range(3): build_flag('flag_%d' % s, TIP, s)
build_flag('flag_3', (-0.1, -0.16, heap_h(-0.1, -0.16) - 0.02), 3)
# pieces that break off (origin = where they sit on the castle)
for k, x in enumerate((-0.42, 0.42)):
    p = prop_at('brk1_%d' % k, (x, WY, WH + 0.05))
    cpart(p, STONE, [box((0, 0, 0), (0.075, WT, 0.1))], voxel=0.011, smooth=2, lump=0.005, tris=160)
p = prop_at('brk1_2', (FL[0] + 0.12, FL[1] - 0.17, TH + 0.18))
cpart(p, ROOF, [box((0, 0, 0), (0.085, 0.065, 0.024), rot=(0.4, 0, 0.3))], voxel=0.008, smooth=1, lump=0.002, tris=80, matname='gloss_roof')
for k, x in enumerate((-0.07, 0.0, 0.07)):
    p = prop_at('brk2_%d' % k, (GATE[0] + x, GATE[1] + 0.05, Z0 + 0.15))
    cpart(p, WOOD, [box((0, 0, 0), (0.068, 0.035, 0.3))], voxel=0.008, smooth=1, lump=0.003, tris=120)
    cpart(p, IRON, [box((0, -0.022, z), (0.068, 0.012, 0.025)) for z in (-0.08, 0.08)], voxel=0.006, smooth=1, lump=0, tris=60)
for k, (x, z) in enumerate(((-0.42, Z0 + 0.36), (-0.5, Z0 + 0.42))):
    p = prop_at('brk2_%d' % (3 + k), (x, WY, z))
    cpart(p, STONE, [box((0, 0, 0), (0.1, WT, 0.09)), box((0.0, 0, 0.055), (0.085, WT, 0.05))], voxel=0.011, smooth=2, lump=0.005, tris=160)
# debris bits
p = prop('chunk_stone'); cpart(p, STONE2, [box((0, 0, 0), (0.1, 0.08, 0.07), rot=(0.2, 0.3, 0.1))], voxel=0.012, smooth=2, lump=0.008, lump_scale=0.08, tris=60)
p = prop('chunk_tile'); cpart(p, ROOF, [box((0, 0, 0), (0.09, 0.07, 0.022), rot=(0.1, 0.2, 0))], voxel=0.008, smooth=1, lump=0.002, tris=40)
p = prop('chunk_plank'); cpart(p, WOOD, [box((0, 0, 0), (0.14, 0.035, 0.03))], voxel=0.008, smooth=1, lump=0.002, tris=40)

tri_report()
export(OUT)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
