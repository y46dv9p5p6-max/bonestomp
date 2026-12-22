# Bonestomp table slab sides: a chunky rounded clay slab, a rolled sheet of bright green clay on top
# and lumpy layers of warm soil clay below. The flat top (y = 0) is built in the game (it carries the
# grass), this mesh starts at the top edge and rolls over the rim.
# Run: /home/user/bpyenv/bin/python blender/world_slab.py  -> assets/blender/world_slab.glb
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from world_lib import *
from mathutils import noise, Vector

reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'blender', 'world_slab.glb')
HX, HY, RC = 12.0, 9.5, 0.75      # half extents (Blender x, y) and corner radius (v8b: 24 x 19; v8 20 x 16; v7 16 x 12)
LIP = 0.2                       # radius of the rolled green rim
N = 290                         # columns around the slab
BOTTOM = -2.1

def perimeter(t):
    """point and outward normal on the rounded rect, t in [0,1)"""
    a, b = 2 * (HX - RC), 2 * (HY - RC)
    q = RC * math.pi / 2
    L = 2 * a + 2 * b + 4 * q
    s = (t % 1) * L
    segs = [('line', (-HX + RC, -HY), (1, 0), a), ('arc', (HX - RC, -HY + RC), -math.pi / 2, q),
            ('line', (HX, -HY + RC), (0, 1), b), ('arc', (HX - RC, HY - RC), 0, q),
            ('line', (HX - RC, HY), (-1, 0), a), ('arc', (-HX + RC, HY - RC), math.pi / 2, q),
            ('line', (-HX, HY - RC), (0, -1), b), ('arc', (-HX + RC, -HY + RC), math.pi, q)]
    for kind, o, d, l in segs:
        if s <= l:
            if kind == 'line':
                n = (d[1], -d[0])
                return (o[0] + d[0] * s, o[1] + d[1] * s), n
            ang = d + s / RC
            n = (math.cos(ang), math.sin(ang))
            return (o[0] + n[0] * RC, o[1] + n[1] * RC), n
        s -= l
    return perimeter(0)

def n1(x, y, z, f=1.0):
    return noise.noise(Vector((x * f + 11.3, y * f + 3.7, z * f + 5.1)))

cols = []
for i in range(N):
    (x, y), nrm = perimeter(i / N)
    # wavy bottom edge of the green sheet, with a few fat drips
    zg = -0.34 + 0.05 * n1(x, y, 0, 0.6)
    drip = max(0.0, n1(x, y, 3.0, 0.9) - 0.25) * 0.45
    zg -= drip
    zb1 = -0.95 + 0.06 * n1(x, y, 7, 0.5)
    zb2 = -1.45 + 0.06 * n1(x, y, 9, 0.45)
    prof = []   # (out, z, band)
    for k in range(7):                       # rolled rim (quarter circle)
        a = math.pi / 2 * (1 - k / 6)
        prof.append((-LIP + LIP * math.cos(a), -LIP + LIP * math.sin(a), 0))
    nA = 5                                   # green sheet down to its rolled-under edge
    for k in range(1, nA + 1):
        f = k / nA
        z = -LIP + (zg + LIP) * f
        bulge = 0.035 * math.sin(math.pi * f) - (0.07 * (f ** 3))
        prof.append((bulge, z, 0))
    zs = zg - 0.02
    nB = 20
    for k in range(nB + 1):
        f = k / nB
        z = zs + (BOTTOM + 0.25 - zs) * f
        band = 1 if z > zb1 else (2 if z > zb2 else 3)
        groove = -0.03 * math.exp(-((z - zb1) / 0.035) ** 2) - 0.03 * math.exp(-((z - zb2) / 0.035) ** 2)
        lump = 0.035 * n1(x, y, z, 1.6) + 0.015 * n1(x, y, z, 4.0)
        prof.append((-0.06 + groove + lump, z, band))
    for k in range(1, 5):                    # rounded bottom edge
        a = math.pi / 2 * k / 4
        prof.append((-0.06 - 0.25 * (1 - math.cos(a)), BOTTOM + 0.25 - 0.25 * math.sin(a), 3))
    prof.append((-0.9, BOTTOM, 3))
    cols.append([(x + nrm[0] * o, y + nrm[1] * o, z, b) for o, z, b in prof])

rows = len(cols[0])
verts = [(v[0], v[1], v[2]) for c in cols for v in c]
faces, fmat = [], []
for i in range(N):
    j = (i + 1) % N
    for r in range(rows - 1):
        a, b, c, d = i * rows + r, j * rows + r, j * rows + r + 1, i * rows + r + 1
        faces.append((a, d, c, b))
        fmat.append(max(cols[i][r][3], cols[i][r + 1][3]) if cols[i][r][3] == 0 and cols[i][r + 1][3] == 0 else max(1, cols[i][r + 1][3]))

me = bpy.data.meshes.new('slab')
me.from_pydata(verts, [], faces)
me.update()
for k, col in enumerate(['#a6e05a', '#e8945c', '#f5bd7c', '#cf7748']):
    me.materials.append(mat(col, 'slab%d' % k))
for p, m in zip(me.polygons, fmat):
    p.material_index = m
    p.use_smooth = True
o = bpy.data.objects.new('slab', me)
bpy.context.collection.objects.link(o)
print('slab tris', len(faces) * 2)
export(OUT)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
