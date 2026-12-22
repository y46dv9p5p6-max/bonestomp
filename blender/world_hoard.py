# Bonestomp world v5: the treasure hoard (chest, open lid, crown, goblet, gold bar).
# Run: /home/user/bpyenv/bin/python blender/world_hoard.py  -> assets/blender/world_hoard.glb
# Same conventions as world_props.py: each prop is an Empty, children are single-colour clay pieces.
# Materials whose name starts with 'gold' are drawn with a glossy gold material in the game; the rest is clay.
# The coin pile, loose coins and the gems are made in three.js (src/world.js), so they can shrink and pop.
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from world_lib import *

reset()
R = random.Random(55)
U = lambda a, b: R.uniform(a, b)
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'blender', 'world_hoard.glb')

WOOD, WOOD_D, INSIDE, LID_IN = '#8e4526', '#5e2a14', '#7a1428', '#b81f3e'   # red velvet lining
W, D, H, T = 0.92, 0.56, 0.42, 0.07          # chest outer size (x, y depth, z height) and wall thickness

def halve(obj, z=0.0):
    """cut a closed mesh at height z, keep the upper half, close the cut with a flat face"""
    me = obj.data
    bm = bmesh.new(); bm.from_mesh(me)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, z), plane_no=(0, 0, 1), clear_inner=True)
    cut = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    new = bmesh.ops.holes_fill(bm, edges=cut, sides=0)
    flat = set(new['faces'])
    for f in bm.faces: f.smooth = f not in flat
    bm.to_mesh(me); bm.free()
    for poly in me.polygons:
        n = poly.normal
        if n.z < -0.99: poly.use_smooth = False

# ------------------------------------------------------------------ chest base: hollow box, origin bottom centre, -Y front
p = prop('hoard_chest')
walls = [box((0, -(D - T) / 2, H / 2), (W, T, H)), box((0, (D - T) / 2, H / 2), (W, T, H)),
         box((-(W - T) / 2, 0, H / 2), (T, D, H)), box(((W - T) / 2, 0, H / 2), (T, D, H)), box((0, 0, 0.065), (W, D, 0.13))]
part(p, WOOD, walls, voxel=0.014, smooth=4, lump=0.01, lump_scale=0.2, tris=1400, cut_below=-0.02)
# plank seams: thin darker strips on the front, back and sides
seams = []
for z in (0.165, 0.29):
    seams += [box((0, -D / 2 - 0.002, z), (W - 0.12, 0.014, 0.016)), box((0, D / 2 + 0.002, z), (W - 0.12, 0.014, 0.016))]
    seams += [box((sx * (W / 2 + 0.002), 0, z), (0.014, D - 0.12, 0.016)) for sx in (-1, 1)]
part(p, WOOD_D, seams, voxel=0.008, smooth=1, lump=0.002, tris=300)
part(p, INSIDE, [box((0, 0, 0.135), (W - 2 * T + 0.01, D - 2 * T + 0.01, 0.012))], voxel=0.01, smooth=1, lump=0.003, tris=80)
gold = []
for x in (-0.29, 0.29):                                     # vertical straps over front and back
    gold += [box((x, -D / 2 - 0.004, H / 2), (0.08, 0.022, H + 0.012)), box((x, D / 2 + 0.004, H / 2), (0.08, 0.022, H + 0.012))]
for sx in (-1, 1):                                          # corner guards
    for sy in (-1, 1):
        gold += [box((sx * (W / 2 - 0.02), sy * (D / 2 - 0.02), H / 2), (0.075, 0.075, H + 0.02))]
gold += [box((0, -(D - T) / 2 - 0.004, H + 0.004), (W + 0.02, T + 0.03, 0.04)), box((0, (D - T) / 2 + 0.004, H + 0.004), (W + 0.02, T + 0.03, 0.04)),
         box((-(W - T) / 2 - 0.004, 0, H + 0.004), (T + 0.03, D + 0.02, 0.04)), box(((W - T) / 2 + 0.004, 0, H + 0.004), (T + 0.03, D + 0.02, 0.04))]
gold += [box((0, 0, 0.022), (W + 0.025, D + 0.025, 0.045))]  # base trim
gold += [box((0, -D / 2 - 0.016, H - 0.09), (0.15, 0.03, 0.15))]   # lock plate
part(p, '#ffc83a', gold, voxel=0.009, smooth=3, lump=0.003, tris=1300, cut_below=-0.02, matname='gold_chest')
part(p, '#3a2414', [sphere((0, -D / 2 - 0.034, H - 0.075), (0.022, 0.012, 0.022)), box((0, -D / 2 - 0.034, H - 0.115), (0.016, 0.012, 0.045))],
     voxel=0.005, smooth=1, lump=0, tris=60)

# ------------------------------------------------------------------ lid: origin on the hinge (back top edge), closed pose
# (the game rotates it open around X). Half cylinder from the hinge toward the front (-Y).
p = prop('hoard_lid')
cy = -D / 2
o = part(p, WOOD, [cyl((0, cy, 0), D / 2, D / 2, W, rot=(0, math.pi / 2, 0), seg=28)], voxel=0.014, smooth=4, lump=0.01, lump_scale=0.2, tris=900)
halve(o)
o = part(p, LID_IN, [box((0, cy, 0.002), (W - 0.12, D - 0.1, 0.006))], voxel=0.006, smooth=1, lump=0.002, tris=60)
lg = [cyl((x, cy, 0), D / 2 + 0.016, D / 2 + 0.016, 0.08, rot=(0, math.pi / 2, 0), seg=28) for x in (-0.29, 0.29)]
lg += [cyl((sx * (W / 2 - 0.02), cy, 0), D / 2 + 0.014, D / 2 + 0.014, 0.06, rot=(0, math.pi / 2, 0), seg=28) for sx in (-1, 1)]
o = part(p, '#ffc83a', lg, voxel=0.009, smooth=3, lump=0.003, tris=900, matname='gold_lid')
halve(o)
lt = [box((0, cy * 2 - 0.012, 0.02), (W + 0.02, 0.04, 0.05)), box((0, 0.012, 0.02), (W + 0.02, 0.04, 0.05))]   # front and back rim trim
lt += [box((0, cy * 2 - 0.03, -0.02), (0.11, 0.03, 0.12))]                                              # hasp
part(p, '#ffc83a', lt, voxel=0.008, smooth=2, lump=0.002, tris=400, matname='gold_lid')
part(p, '#3a2414', [sphere((0, cy * 2 - 0.048, -0.04), (0.018, 0.01, 0.026))], voxel=0.005, smooth=1, lump=0, tris=40)

# ------------------------------------------------------------------ crown: gold band with points, red velvet cushion, jewels
p = prop('hoard_crown')
cr = [cyl((0, 0, 0.04), 0.12, 0.125, 0.08, seg=28)]
for k in range(6):
    a = k / 6 * 2 * math.pi
    cr += [cyl((0.11 * math.cos(a), 0.11 * math.sin(a), 0.11), 0.045, 0.0, 0.1, seg=8)]
part(p, '#ffcc3c', cr, voxel=0.008, smooth=2, lump=0.002, tris=700, cut_below=-0.01, matname='gold_crown')
part(p, '#e0284a', [sphere((0, 0, 0.08), (0.105, 0.105, 0.075))], voxel=0.008, smooth=3, lump=0.003, tris=260)
part(p, '#fff6e2', [sphere((0.112 * math.cos(k / 6 * 2 * math.pi), 0.112 * math.sin(k / 6 * 2 * math.pi), 0.17), 0.022) for k in range(6)],
     voxel=0.006, smooth=1, lump=0, tris=200)
jw = [('#ff3060', 0), ('#2f7bff', 1), ('#2fd27a', 2), ('#ff3060', 3), ('#2f7bff', 4), ('#2fd27a', 5)]
for colr, k in jw:
    a = k / 6 * 2 * math.pi + math.pi / 6
    part(p, colr, [sphere((0.127 * math.cos(a), 0.127 * math.sin(a), 0.04), (0.024, 0.024, 0.024))], voxel=0.005, smooth=1, lump=0, tris=50, matname='jewel_%d' % k)

# ------------------------------------------------------------------ goblet
p = prop('hoard_goblet')
gb = [cyl((0, 0, 0.012), 0.075, 0.07, 0.025, seg=20), cyl((0, 0, 0.08), 0.02, 0.02, 0.12, seg=12), sphere((0, 0, 0.09), (0.034, 0.034, 0.024)),
      cyl((0, 0, 0.2), 0.035, 0.095, 0.13, seg=20), sphere((0, 0, 0.15), (0.05, 0.05, 0.03))]
part(p, '#ffcc3c', gb, voxel=0.007, smooth=2, lump=0.002, tris=600, cut_below=-0.01, matname='gold_goblet')
part(p, '#ff3060', [sphere((0, -0.07, 0.205), (0.028, 0.018, 0.028))], voxel=0.005, smooth=1, lump=0, tris=60, matname='jewel_g')
part(p, '#ffd24a', [sphere((x, y, 0.262), (0.032, 0.032, 0.012), rot=(U(-0.4, 0.4), U(-0.4, 0.4), 0)) for x, y in ((0, 0), (0.04, 0.03), (-0.04, 0.02), (0.01, -0.045), (-0.03, -0.035), (0.045, -0.02))] +
     [sphere((0, 0, 0.255), (0.085, 0.085, 0.02))], voxel=0.005, smooth=1, lump=0, tris=200, matname='gold_fill')   # brimming with coins

# ------------------------------------------------------------------ gold bar (ingot)
p = prop('hoard_bar')
part(p, '#ffc83a', [cyl((0, 0, 0.035), 0.12, 0.095, 0.07, seg=4, rot=(0, 0, math.pi / 4))], voxel=0.006, smooth=1, lump=0.001, tris=200, matname='gold_bar')

for o in list(bpy.data.objects):          # the bar cylinder (4 segments) is square: stretch it into an ingot
    if o.parent and o.parent.name == 'hoard_bar':
        o.scale = (1.0, 0.55, 1.0)
tri_report()
export(OUT)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
