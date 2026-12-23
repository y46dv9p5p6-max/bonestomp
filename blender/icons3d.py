# Bonestomp v8: rendered 3D icons (HUD + skill tree + castle) in the game's clay/toy style.
# Run:  /home/user/bpyenv/bin/python blender/icons3d.py [name ...]   -> assets/icons3d/<name>.png (raw renders)
# then: python3 tools/icons3d_pack.py   -> sticker outline + shadow, WebP, src/icons3d.js
# Every icon is a small clay diorama (world_lib.part: fused primitives, smoothed, softly lumpy), lit by a
# key/fill/rim rig and rendered with Cycles on the CPU with a transparent background. The footwear icons
# use the game's own foot and shoe models (assets/blender/foot2.glb).
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector, Matrix, Euler
import world_lib as WL
from world_lib import sphere, cyl, box, capsule, _xf

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'icons3d')
FOOT = os.path.join(HERE, '..', 'assets', 'blender', 'foot2.glb')
RES, SPP = 200, 48
PI = math.pi

# ---------------------------------------------------------------- extra primitives
def poly(pts, depth, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    """extruded 2D polygon (x, z in the front plane), centred on its depth"""
    return ('poly', _xf(loc, rot, scale), (pts, depth))

_base_add = WL._add
def _add(bm, p):
    if p[0] == 'poly':
        pts, d = p[2]
        vs = [bm.verts.new((x, -d / 2, z)) for x, z in pts]
        f = bm.faces.new(vs)
        r = bmesh.ops.extrude_face_region(bm, geom=[f])
        nv = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, verts=nv, vec=(0, d, 0))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        geo = set(vs) | set(nv)
        bmesh.ops.transform(bm, matrix=p[1], verts=list(geo))
    else:
        _base_add(bm, p)
WL._add = _add

def arc(c, R, r, a0, a1, n=14, plane='xz', r2=None):
    """a tube bent along a circle arc (angles in degrees), made of capsules"""
    out, r2 = [], r if r2 is None else r2
    def P(a):
        a = math.radians(a); x, y = math.cos(a) * R, math.sin(a) * R
        if plane == 'xz': return (c[0] + x, c[1], c[2] + y)
        if plane == 'xy': return (c[0] + x, c[1] + y, c[2])
        return (c[0], c[1] + x, c[2] + y)
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        out += capsule(P(a0 + (a1 - a0) * t0), P(a0 + (a1 - a0) * t1), r + (r2 - r) * t0, r + (r2 - r) * t1, seg=10)
    return out

def path(pts, r, r2=None):
    out, r2 = [], r if r2 is None else r2
    for i in range(len(pts) - 1):
        k0, k1 = i / (len(pts) - 1), (i + 1) / (len(pts) - 1)
        out += capsule(pts[i], pts[i + 1], r + (r2 - r) * k0, r + (r2 - r) * k1, seg=10)
    return out

def star(n=5, R=1.0, r=0.45, rot=90):
    return [(math.cos(math.radians(rot + i * 180 / n)) * (R if i % 2 == 0 else r),
             math.sin(math.radians(rot + i * 180 / n)) * (R if i % 2 == 0 else r)) for i in range(n * 2)]

# ---------------------------------------------------------------- materials
_M = {}
def M(hexs, rough=0.42, metal=0.0, coat=0.35, emit=0.0, trans=0.0, sss=0.0):
    key = (hexs, rough, metal, coat, emit, trans, sss)
    if key in _M: return _M[key]
    h = hexs.lstrip('#'); rgb = [WL.srgb2lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)]
    m = bpy.data.materials.new('m_' + h); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = 0.15
    if emit: b.inputs['Emission Color'].default_value = (*rgb, 1); b.inputs['Emission Strength'].default_value = emit
    if trans: b.inputs['Transmission Weight'].default_value = trans; b.inputs['IOR'].default_value = 1.33
    if sss: b.inputs['Subsurface Weight'].default_value = sss; b.inputs['Subsurface Radius'].default_value = (0.6, 0.25, 0.15); b.inputs['Subsurface Scale'].default_value = 0.08
    _M[key] = m
    return m

ROOT = None
def P(color, prims, m=None, voxel=0.02, smooth=4, lump=0.006, sf=0.6):
    """one clay piece of the current icon"""
    o = WL.part(ROOT, '#888888', prims, voxel=voxel, smooth=smooth, lump=lump, lump_scale=0.35, tris=None, smooth_factor=sf)
    o.data.materials[0] = m or M(color)
    return o

# common colours
GOLD, GOLD_D = '#ffc61a', '#d88a00'
SKIN = '#ffb18a'
WHITE, INK = '#fff8ee', '#2b2530'

def gold(rough=0.22): return M('#ffc21a', rough=rough, metal=0.35, coat=0.8)
def steel(): return M('#d5dde8', rough=0.25, metal=0.7, coat=0.5)
def iron(): return M('#55606e', rough=0.35, metal=0.9, coat=0.0)

# ---------------------------------------------------------------- reusable little models
def coin(loc=(0, 0, 0), rot=(PI / 2, 0, 0), r=0.5, t=0.14):
    mt = Matrix.LocRotScale(Vector(loc), Euler(rot), Vector((1, 1, 1)))
    P(GOLD, [('cyl', mt, (r, r, t, 40))], gold(), voxel=0.012)
    s = Matrix.LocRotScale(Vector(loc), Euler(rot), Vector((1, 1, 1))) @ Matrix.Translation((0, 0, t / 2)) @ Matrix.Rotation(PI / 2, 4, 'X')
    pts = star(5, r * 0.55, r * 0.24)
    P(GOLD, [('poly', s, (pts, 0.06))], M('#ffe580', rough=0.2, metal=0.3, coat=0.8), voxel=0.01, smooth=2)

def skull(loc=(0, 0, 0), s=1.0, col='#f6ecd6', eyes=INK):
    x, y, z = loc
    P(col, [sphere((x, y, z + 0.08 * s), (0.42 * s, 0.4 * s, 0.38 * s)), box((x, y - 0.12 * s, z - 0.22 * s), (0.42 * s, 0.32 * s, 0.22 * s))])
    P(eyes, [sphere((x - 0.15 * s, y - 0.32 * s, z + 0.04 * s), 0.11 * s), sphere((x + 0.15 * s, y - 0.32 * s, z + 0.04 * s), 0.11 * s),
             sphere((x, y - 0.36 * s, z - 0.1 * s), (0.04 * s, 0.03 * s, 0.05 * s))], M(eyes, rough=0.6, coat=0))

def heart(loc, s=1.0, col='#ff4d7a'):
    x, y, z = loc
    P(col, [sphere((x - 0.2 * s, y, z + 0.1 * s), 0.26 * s), sphere((x + 0.2 * s, y, z + 0.1 * s), 0.26 * s),
            poly([(-0.44, 0.06), (0.44, 0.06), (0, -0.48)], 0.34 * s, (x, y, z), scale=(s, 1, s))], M(col, rough=0.25, coat=0.6))

def puff(loc, s=1.0, col='#ffffff'):
    x, y, z = loc
    P(col, [sphere((x, y, z), 0.22 * s), sphere((x + 0.2 * s, y, z - 0.04 * s), 0.17 * s), sphere((x - 0.19 * s, y, z - 0.05 * s), 0.16 * s)], M(col, rough=0.7, coat=0))

def sparkle(loc, s=0.25, col='#fff6b0'):
    x, y, z = loc
    P(col, [poly(star(4, 1, 0.28, 90), 0.05, (x, y, z), scale=(s, 1, s))], M(col, rough=0.3, emit=1.5), voxel=0.008, smooth=1)

def bolt(loc=(0, 0, 0), s=1.0, col='#ffd21f'):
    pts = [(0.12, 0.62), (-0.36, -0.02), (-0.04, -0.02), (-0.16, -0.62), (0.36, 0.08), (0.04, 0.08)]
    P(col, [poly(pts, 0.22, loc, scale=(s, s, s))], M(col, rough=0.2, coat=0.6, emit=0.25), voxel=0.012, smooth=3)

def grass_disc(loc=(0, 0, 0), r=0.8, h=0.18, top='#62c24a', dirt='#9a6236'):
    x, y, z = loc
    P(dirt, [cyl((x, y, z - h / 2), r * 0.96, r * 0.9, h, seg=36)])
    P(top, [cyl((x, y, z + 0.03), r, r, 0.08, seg=36)])

def foot_parts(names):
    """import the game's foot model and keep only the named meshes (by name prefix)"""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=FOOT)
    new = [o for o in bpy.data.objects if o not in before]
    keep = []
    for o in new:
        base = o.name.split('.')[0]
        if o.type == 'MESH' and any(base == n or base.startswith(n + '_') for n in names): keep.append(o)
        elif o.type == 'MESH': bpy.data.objects.remove(o)
    for o in keep:
        mw = o.matrix_world.copy(); o.parent = None; o.matrix_world = mw
        for i, m in enumerate(o.data.materials):
            if not m: continue
            n = m.name; b = m.node_tree.nodes.get('Principled BSDF') if m.use_nodes else None
            if not b: continue
            if n.startswith('metal'): b.inputs['Metallic'].default_value = 1; b.inputs['Roughness'].default_value = 0.25
            elif n.startswith('gloss') or n.startswith('gem'): b.inputs['Roughness'].default_value = 0.18; b.inputs['Coat Weight'].default_value = 0.6
            elif n.startswith('leather'): b.inputs['Roughness'].default_value = 0.45; b.inputs['Coat Weight'].default_value = 0.3
            elif n.startswith('rubber'): b.inputs['Roughness'].default_value = 0.6
            elif n.startswith('knit') or n.startswith('fabric') or n.startswith('suede') or n.startswith('feather'): b.inputs['Roughness'].default_value = 0.9
            elif n.startswith('skin'):
                b.inputs['Roughness'].default_value = 0.5; b.inputs['Coat Weight'].default_value = 0.15
                b.inputs['Subsurface Weight'].default_value = 0.25; b.inputs['Subsurface Radius'].default_value = (0.8, 0.3, 0.2); b.inputs['Subsurface Scale'].default_value = 0.05
            elif n.startswith('nail'): b.inputs['Roughness'].default_value = 0.15; b.inputs['Coat Weight'].default_value = 0.8
    for o in [o for o in bpy.data.objects if o in new and o.type == 'EMPTY']: bpy.data.objects.remove(o)
    return keep

def place(objs, loc=(0, 0, 0), rot=(0, 0, 0), s=1.0):
    g = bpy.data.objects.new('grp', None); bpy.context.collection.objects.link(g)
    for o in objs: o.parent = g
    g.location = loc; g.rotation_euler = rot; g.scale = (s, s, s)
    return g

# ---------------------------------------------------------------- the icons
I = {}
def icon(name, view=(0.45, -1.0, 0.62)):
    def deco(f): I[name] = (f, view); return f
    return deco

FOOTV = (1.0, 0.45, 0.55)
@icon('bare', FOOTV)
def _(): foot_parts(['foot', 'nails']); sparkle((0.55, 0, 1.0), 0.16)
@icon('sock', FOOTV)
def _(): foot_parts(['sock', 'anklesock'])
@icon('sandal', FOOTV)
def _(): foot_parts(['foot', 'nails', 'sandal'])
@icon('sneaker', FOOTV)
def _(): foot_parts(['sneaker', 'anklesock'])
@icon('boot', FOOTV)
def _(): foot_parts(['boot', 'anklesock'])
@icon('steel', FOOTV)
def _(): foot_parts(['steel', 'anklesock'])
@icon('gold', FOOTV)
def _(): foot_parts(['gold', 'anklesock']); sparkle((0.6, 0, 1.0), 0.2); sparkle((-0.55, 0, 0.3), 0.13)

@icon('stretch', FOOTV)
def _():
    foot_parts(['foot', 'nails'])
    m = M('#4fc35a', rough=0.3, coat=0.6)
    P('#4fc35a', arc((0.55, 0.35, 0.85), 0.5, 0.06, 10, 150, plane='yz'), m)
    a = math.radians(150); P('#4fc35a', [('cyl', Matrix.Translation((0.55, 0.35 + math.cos(a) * 0.5, 0.85 + math.sin(a) * 0.5)) @ Matrix.Rotation(-0.9, 4, 'X'), (0.13, 0.0, 0.24, 16))], m)

@icon('massage', FOOTV)
def _(): foot_parts(['foot', 'nails']); heart((0.6, 0.2, 1.05), 0.8); sparkle((0.6, -0.5, 1.3), 0.14)

@icon('pedicure')
def _():
    P('#ff5aa8', [cyl((0, 0, -0.1), 0.34, 0.38, 0.62, seg=32), sphere((0, 0, 0.2), (0.34, 0.34, 0.12))], M('#ff5aa8', rough=0.08, coat=1.0, trans=0.25))
    P(INK, [cyl((0, 0, 0.55), 0.17, 0.17, 0.55, seg=24)], M('#3a3340', rough=0.3, coat=0.6))
    P(WHITE, [sphere((-0.12, -0.3, 0.02), (0.06, 0.04, 0.16))], M('#ffffff', rough=0.1, emit=0.3))
    sparkle((0.5, -0.2, 0.7), 0.15)
@icon('nap')
def _():
    prims, n = [], 22
    for i in range(n):
        t0, t1 = i / n, (i + 1) / n
        a0, a1 = math.radians(75 + 250 * t0), math.radians(75 + 250 * t1)
        r0, r1 = 0.035 + 0.25 * math.sin(PI * t0), 0.035 + 0.25 * math.sin(PI * t1)
        R0, R1 = 0.4 + 0.08 * math.sin(PI * t0), 0.4 + 0.08 * math.sin(PI * t1)
        prims += capsule((math.cos(a0) * R0 - 0.08, 0, math.sin(a0) * R0), (math.cos(a1) * R1 - 0.08, 0, math.sin(a1) * R1), r0, r1, seg=12)
    P('#ffd84a', prims, M('#ffd84a', rough=0.3, coat=0.5, emit=0.2), voxel=0.018, smooth=5, sf=0.7)
    for (x, z, s_) in [(0.32, 0.3, 0.3), (0.62, 0.68, 0.22)]:
        P('#7a8cff', [poly([(-0.5, 0.5), (0.5, 0.5), (0.5, 0.3), (-0.12, -0.3), (0.5, -0.3), (0.5, -0.5), (-0.5, -0.5), (-0.5, -0.3), (0.12, 0.3), (-0.5, 0.3)], 0.25, (x, -0.2, z), scale=(s_, 1, s_))], M('#7a8cff', rough=0.3, coat=0.6), voxel=0.012, smooth=2)

@icon('iron')
def _():
    P('#55606e', arc((0, 0, -0.1), 0.48, 0.15, 0, 180, n=18), iron())
    P('#c9d3df', [box((-0.48, 0, -0.18), (0.42, 0.42, 0.2)), box((0.48, 0, -0.18), (0.42, 0.42, 0.2))], steel())
    for x in (-0.4, 0, 0.4): P('#c9d3df', [sphere((x * 1.05, -0.12, 0.28 + 0.1 * (1 - abs(x) * 2)), 0.05)], steel())
    sparkle((0.55, -0.2, 0.6), 0.15)
@icon('broth')
def _():
    P('#e85a3a', [cyl((0, 0, -0.18), 0.58, 0.36, 0.42, seg=40)], M('#e85a3a', rough=0.25, coat=0.6))
    P('#ffffff', arc((0, 0, -0.18), 0.4, 0.05, 0, 360, n=24, plane='xy'), M('#ffffff', rough=0.3))
    P('#e7b05a', [cyl((0, 0, 0.03), 0.52, 0.52, 0.05, seg=40)], M('#f0b04a', rough=0.15, coat=0.8))
    P('#f6ecd6', capsule((-0.25, 0.05, 0.05), (0.32, -0.1, 0.62), 0.07) + [sphere((0.36, -0.08, 0.7), 0.1), sphere((0.24, -0.14, 0.7), 0.1)])
    puff((-0.25, 0, 0.6), 0.6); puff((0.05, 0, 0.95), 0.45)
@icon('second')
def _():
    m = M('#7fd8ff', rough=0.3, coat=0.5)
    for (y, R, z, a1) in [(0, 0.38, 0.25, 300), (0, 0.26, -0.3, 290)]:
        pts = [((math.cos(math.radians(a)) * R * (1 - a / 900)) + 0.15, y, z + math.sin(math.radians(a)) * R * (1 - a / 900)) for a in range(0, a1, 20)]
        P('#7fd8ff', path([(-0.8, y, z + R)] + pts, 0.07, 0.04), m)
    P('#5ccf4a', [sphere((-0.55, -0.1, -0.05), (0.22, 0.06, 0.12), rot=(0, 0.6, 0))], M('#5ccf4a', rough=0.35))
@icon('icepack')
def _():
    P('#6ec8ff', [box((0, 0, -0.05), (1.1, 0.5, 0.85))], M('#6ec8ff', rough=0.12, coat=0.9, trans=0.2), voxel=0.03, smooth=8, sf=0.9)
    for (x, z, r) in [(-0.35, 0.55, 0.2), (0.15, 0.6, 0.16), (0.45, 0.45, 0.18)]:
        P('#dff6ff', [box((x, -0.1, z), (r * 1.8, r * 1.8, r * 1.8), rot=(0.4, 0.5, x))], M('#e8faff', rough=0.05, trans=0.6, coat=1), voxel=0.012, smooth=2)
    P('#ffffff', [box((0, -0.27, 0.0), (0.5, 0.04, 0.12))], M('#ffffff', rough=0.4))

@icon('quick', FOOTV)
def _():
    foot_parts(['foot', 'nails', 'gold_wings'])
    for i in range(3): P('#ffd21f', capsule((0.5, -0.75 - i * 0.12, 0.2 + i * 0.28), (0.5, -1.35, 0.2 + i * 0.28), 0.05, 0.02), M('#ffd21f', rough=0.3, emit=0.5))

@icon('heavy')
def _():
    m = M('#3d4450', rough=0.3, metal=0.6, coat=0.4)
    P('#3d4450', [sphere((0, 0, -0.15), 0.6, scale=(1, 1, 0.9))], m)
    P('#3d4450', arc((0, 0, 0.35), 0.32, 0.11, 0, 180, n=16), m)
    P('#ffd21f', [cyl((0, -0.5, -0.1), 0.2, 0.2, 0.08, rot=(PI / 2 - 0.35, 0, 0), seg=24)], M('#ffd21f', rough=0.3, coat=0.6))

@icon('crush')
def _():
    """bone crusher: a cracked skull under a big iron mallet, bone chips flying"""
    skull((0.05, 0, -0.32), 0.95)
    zz = [(-0.02, -0.38, 0.12), (0.08, -0.37, -0.0), (0.0, -0.39, -0.1), (0.1, -0.36, -0.2)]
    cr = []
    for (a1, b1) in zip(zz, zz[1:]): cr += capsule((a1[0] + 0.05, a1[1], a1[2] - 0.2), (b1[0] + 0.05, b1[1], b1[2] - 0.2), 0.022, seg=6)
    cr += capsule((0.05, -0.33, -0.08 + 0.0), (0.2, -0.3, 0.02), 0.018, seg=6)
    P(INK, cr, M(INK, rough=0.6, coat=0))
    P('#9a5a2c', capsule((0.15, -0.05, 0.42), (0.72, 0.05, 0.92), 0.06, seg=10), M('#9a5a2c', rough=0.5, coat=0.2))
    P('#4a5060', [box((0.02, -0.05, 0.3), (0.62, 0.36, 0.36), rot=(0, 0.72, 0))], M('#4a5060', rough=0.3, metal=0.6, coat=0.4), voxel=0.012, smooth=2)
    P('#ffd21f', [box((0.02, -0.05, 0.3), (0.66, 0.38, 0.08), rot=(0, 0.72, 0))], M('#ffd21f', rough=0.3, coat=0.6))
    for (x, z, r) in ((-0.55, 0.1, 0.07), (-0.62, -0.25, 0.055), (0.62, -0.3, 0.06), (-0.4, 0.32, 0.045)):
        P('#f6ecd6', [box((x, -0.1, z), (r * 1.6, r, r), rot=(0.3, 0.6, x))])
    sparkle((-0.7, -0.2, 0.55), 0.13)

@icon('archers')
def _():
    """a little stone turret with a drawn bow and a red-fletched arrow"""
    P('#d8d0c2', [cyl((0.1, 0.1, -0.35), 0.38, 0.4, 0.75, seg=24)], voxel=0.014, smooth=2)
    P('#d8d0c2', [box((0.1 + math.cos(a) * 0.36, 0.1 + math.sin(a) * 0.36, 0.1), (0.13, 0.13, 0.16), rot=(0, 0, a)) for a in [k / 6 * 2 * PI for k in range(6)]], voxel=0.012, smooth=1)
    P(INK, [box((0.1, -0.29, -0.3), (0.06, 0.04, 0.22))], M(INK, rough=0.6, coat=0))
    bow = arc((-0.1, -0.35, 0.45), 0.42, 0.045, -70, 70, n=18, plane='xz')
    P('#9a5a2c', bow, M('#9a5a2c', rough=0.45, coat=0.3))
    P('#f4ead6', capsule((0.04, -0.35, 0.05), (0.04, -0.35, 0.85), 0.008, seg=4), M('#f4ead6', rough=0.5, coat=0))
    P('#8a5a2e', capsule((-0.62, -0.36, 0.45), (0.5, -0.36, 0.45), 0.025, seg=8), M('#8a5a2e', rough=0.5, coat=0.2))
    P('#5a5e68', [cyl((-0.68, -0.36, 0.45), 0.06, 0.0, 0.14, rot=(0, -PI / 2, 0), seg=8)], M('#5a5e68', rough=0.3, metal=0.6, coat=0.3))
    P('#d9352a', [box((0.48, -0.36, 0.45 + dz), (0.14, 0.012, 0.07), rot=(0, 0, 0)) for dz in (-0.04, 0.04)], M('#d9352a', rough=0.4, coat=0.4))

@icon('catapult')
def _():
    """a toy wooden catapult with a boulder in its cup"""
    W_ = M('#9a5a2c', rough=0.5, coat=0.25)
    for sx in (-1, 1): P('#9a5a2c', [box((0.0, sx * 0.3, -0.5), (0.95, 0.09, 0.09))], W_)
    P('#9a5a2c', [box((0.35, 0.0, -0.5), (0.09, 0.7, 0.09)), box((-0.35, 0.0, -0.5), (0.09, 0.7, 0.09))], W_)
    for sx in (-1, 1): P('#9a5a2c', [box((0.05, sx * 0.3, -0.2), (0.09, 0.09, 0.62), rot=(0, 0.15, 0))], W_)
    P('#9a5a2c', capsule((0.1, 0, -0.15), (-0.55, 0, 0.55), 0.05, seg=8), W_)
    P('#6b3d1e', [cyl((-0.6, 0, 0.6), 0.16, 0.12, 0.1, rot=(0, -0.8, 0), seg=16)], M('#6b3d1e', rough=0.6, coat=0.1))
    P('#8d8478', [sphere((-0.62, 0, 0.78), 0.2)], M('#8d8478', rough=0.8, coat=0), voxel=0.012, smooth=1, lump=0.02)
    for (x, sy) in ((0.4, -1), (0.4, 1), (-0.4, -1), (-0.4, 1)):
        P('#5a5e68', [cyl((x, sy * 0.37, -0.55), 0.13, 0.13, 0.05, rot=(PI / 2, 0, 0), seg=18)], M('#5a5e68', rough=0.35, metal=0.5, coat=0.3))
    sparkle((0.55, -0.2, 0.6), 0.13)

@icon('wide')
def _():
    grass_disc((0, 0, -0.35), 0.85)
    for i, (R, c) in enumerate([(0.62, '#ffb22a'), (0.38, '#ff6a2a')]): P(c, arc((0, 0, -0.22 + i * 0.02), R, 0.07, 0, 360, n=30, plane='xy'), M(c, rough=0.3, emit=0.4))
    place(foot_parts(['foot', 'nails']), loc=(0, 0.05, 0.05), rot=(0.1, 0, 0.3), s=0.6)
@icon('crit')
def _():
    P('#ff3d55', [poly(star(8, 0.75, 0.42, 90), 0.22)], M('#ff3d55', rough=0.25, coat=0.6), voxel=0.012, smooth=2)
    P('#ffd21f', [poly(star(8, 0.45, 0.25, 112), 0.24, (0, -0.06, 0))], M('#ffd21f', rough=0.2, coat=0.6, emit=0.3), voxel=0.012, smooth=2)
    sparkle((0.62, -0.2, 0.62), 0.18); sparkle((-0.65, -0.2, -0.5), 0.13)
@icon('shock')
def _():
    for i, (R, c) in enumerate([(0.82, '#7fd8ff'), (0.58, '#3fa8ff')]): P(c, arc((0, 0, -0.35), R, 0.07, 0, 360, n=32, plane='xy'), M(c, rough=0.25, emit=0.5))
    bolt((0, -0.1, 0.25), 0.9)
@icon('momentum')
def _():
    m = M('#ff8a1a', rough=0.25, coat=0.6)
    P('#ff8a1a', arc((0, 0, 0), 0.5, 0.11, 40, 320, n=20), m)
    a = math.radians(40); P('#ff8a1a', [poly([(-0.26, 0), (0.26, 0), (0, 0.32)], 0.22, (math.cos(a) * 0.5, 0, math.sin(a) * 0.5), rot=(0, -a - 0.2, 0))], m, voxel=0.012)
    place(foot_parts(['foot', 'nails']), loc=(0, 0.1, -0.2), rot=(0.3, 0, -0.4), s=0.45)
@icon('quake')
def _():
    for sx in (-1, 1):
        x = sx * 0.3
        P('#9a6236', [box((x, 0, -0.2), (0.56, 1.1, 0.5), rot=(0, sx * 0.18, 0))], M('#9a6236', rough=0.7))
        P('#62c24a', [box((x - sx * 0.02, 0, 0.08), (0.58, 1.12, 0.1), rot=(0, sx * 0.18, 0))], M('#62c24a', rough=0.6))
    for (x, z) in [(0, 0.5), (0.2, 0.75), (-0.2, 0.68)]: P('#8a8f99', [sphere((x, -0.2, z), 0.09)], M('#8a8f99', rough=0.6))
@icon('aftershock')
def _():
    grass_disc((0, 0, -0.35), 0.85)
    for (x, y, R) in [(-0.25, 0.1, 0.4), (0.3, -0.15, 0.28)]: P('#ff8a1a', arc((x, y, -0.22), R, 0.06, 0, 360, n=26, plane='xy'), M('#ff8a1a', rough=0.3, emit=0.4))
    for (x, z) in [(-0.3, 0.3), (0.35, 0.45), (0.05, 0.6)]: P('#a3876a', [sphere((x, -0.1, z), 0.1, scale=(1, 0.9, 0.8))], M('#a3876a', rough=0.7))

@icon('bounty')
def _():
    m = M('#5a9a3a', rough=0.65, coat=0.1)
    P('#5a9a3a', [sphere((0, 0, -0.2), 0.55, scale=(1, 1, 0.9)), cyl((0, 0, 0.32), 0.16, 0.2, 0.2), sphere((0, 0, 0.5), (0.26, 0.2, 0.12))], m)
    P('#c8843a', arc((0, 0, 0.36), 0.18, 0.04, 0, 360, n=16, plane='xy'), M('#c8843a', rough=0.7))
    coin((0.25, -0.5, -0.22), (PI / 2 - 0.1, 0, 0.25), 0.3, 0.1)
@icon('lucky')
def _():
    m = M('#3fbf4a', rough=0.3, coat=0.5)
    for a in (45, 135, 225, 315):
        r = math.radians(a); cx_, cz_ = math.cos(r) * 0.3, math.sin(r) * 0.3 + 0.1
        for d in (-0.5, 0.5):
            r2 = r + d * 0.9
            P('#3fbf4a', [sphere((cx_ + math.cos(r2) * 0.1, -0.02, cz_ + math.sin(r2) * 0.1), (0.2, 0.08, 0.2))], m)
    P('#2f8f30', capsule((0, 0.05, 0.05), (0.12, 0.05, -0.65), 0.05), M('#2f8f30', rough=0.4))
    coin((0.45, -0.25, -0.42), (PI / 2 - 0.2, 0, 0.3), 0.26, 0.09)

@icon('combo')
def _():
    def flame(c, s, col, emit, dy):
        tongues = []
        for (x, h, w, lean) in [(0, 1.0, 0.36, 0), (-0.27, 0.62, 0.22, -0.35), (0.27, 0.7, 0.22, 0.35), (-0.1, 0.78, 0.2, -0.15), (0.12, 0.85, 0.2, 0.2)]:
            tongues += path([(x * s, dy, -0.3 * s), ((x + lean * 0.3) * s, dy, (-0.3 + h * 0.45) * s), ((x + lean * 0.7) * s, dy, (-0.3 + h * 0.85) * s)], w * s, 0.015)
        P(col, [sphere((0, dy, -0.3 * s), (0.45 * s, 0.3 * s, 0.32 * s))] + tongues, M(col, rough=0.3, emit=emit), voxel=0.018, smooth=6, sf=0.8)
    flame(None, 1.0, '#ff5a2a', 0.6, 0)
    flame(None, 0.6, '#ffd21f', 1.2, -0.22)

@icon('owl')
def _():
    P('#a8693a', [sphere((0, 0, -0.1), (0.5, 0.45, 0.6)), ('cyl', Matrix.Translation((-0.3, 0, 0.5)) @ Matrix.Rotation(0.3, 4, 'Y'), (0.1, 0.0, 0.25, 12)), ('cyl', Matrix.Translation((0.3, 0, 0.5)) @ Matrix.Rotation(-0.3, 4, 'Y'), (0.1, 0.0, 0.25, 12))], M('#a8693a', rough=0.6))
    P('#f3d9b0', [sphere((0, -0.3, -0.25), (0.3, 0.2, 0.32))], M('#f3d9b0', rough=0.6))
    for x in (-0.2, 0.2):
        P('#ffffff', [sphere((x, -0.36, 0.18), 0.17)], M('#ffffff', rough=0.3))
        P('#ffc61a', [sphere((x, -0.47, 0.18), 0.1)], M('#ffc61a', rough=0.2, emit=0.4))
        P(INK, [sphere((x, -0.54, 0.18), 0.055)], M(INK, rough=0.1, coat=1))
    P('#ff9a2a', [('cyl', Matrix.Translation((0, -0.48, 0.0)) @ Matrix.Rotation(PI, 4, 'X'), (0.07, 0.0, 0.14, 12))], M('#ff9a2a', rough=0.3))
@icon('interest')
def _():
    m = M('#ff9ec4', rough=0.25, coat=0.7)
    P('#ff9ec4', [sphere((0, 0, -0.1), (0.62, 0.48, 0.46)), cyl((0, -0.55, -0.05), 0.17, 0.2, 0.18, rot=(PI / 2, 0, 0)),
                  ('cyl', Matrix.Translation((-0.22, -0.15, 0.32)), (0.1, 0.0, 0.2, 12)), ('cyl', Matrix.Translation((0.22, -0.15, 0.32)), (0.1, 0.0, 0.2, 12))] +
      [cyl((x, y, -0.5), 0.09, 0.08, 0.2) for x in (-0.33, 0.33) for y in (-0.2, 0.2)], m)
    for x in (-0.05, 0.05): P('#c2577f', [sphere((x, -0.65, -0.05), 0.035)], M('#c2577f'))
    for x in (-0.22, 0.22): P(INK, [sphere((x, -0.42, 0.12), 0.05)], M(INK, rough=0.1, coat=1))
    coin((0, 0.0, 0.5), (PI / 2, 0, 0), 0.22, 0.07)
@icon('goldrush')
def _():
    for i, (x, y, z) in enumerate([(-0.35, 0.1, -0.45), (0.3, 0.1, -0.45), (0, -0.2, -0.45), (-0.15, 0.0, -0.31), (0.15, 0.0, -0.31), (0, 0.0, -0.17)]):
        coin((x, y, z), (0, 0, 0), 0.32, 0.12)
    P('#ffc61a', [sphere((0.05, -0.1, 0.3), (0.28, 0.24, 0.22)), sphere((-0.12, -0.1, 0.38), 0.16)], gold(0.3))
    sparkle((0.5, -0.3, 0.55), 0.17); sparkle((-0.5, -0.3, 0.3), 0.12)

@icon('goggles')
def _():
    P('#e23d3d', arc((0, 0, 0.05), 0.5, 0.11, 0, 360, n=30, plane='xz'), M('#e23d3d', rough=0.45, coat=0.4))
    for a in range(30, 360, 60): r = math.radians(a); P('#c9d3df', [('cyl', Matrix.Translation((math.cos(r) * 0.5, -0.1, math.sin(r) * 0.5 + 0.05)) @ Matrix.Rotation(PI / 2, 4, 'X'), (0.05, 0.05, 0.05, 12))], steel())
    P('#ffc61a', [('cyl', Matrix.Translation((0, -0.12, -0.58)) @ Matrix.Rotation(PI / 2, 4, 'X'), (0.2, 0.2, 0.06, 6))], gold())
@icon('orbs')
def _():
    P('#ffc61a', arc((0, 0, 0.1), 0.45, 0.13, -40, 220, n=22), gold())
    for a in range(-20, 220, 40): r = math.radians(a); P('#8a6a3a', [sphere((math.cos(r) * 0.45, -0.12, math.sin(r) * 0.45 + 0.1), 0.045)], M('#8a6a3a'))
    P('#4fd1ff', [sphere((0, -0.1, -0.5), 0.16)], M('#4fd1ff', rough=0.05, trans=0.6, coat=1))
    sparkle((0.55, -0.2, 0.6), 0.15)
@icon('batnet')
def _():
    for sx in (-1, 1):
        P('#a84dff', [sphere((sx * 0.1, 0, 0), 0.48, scale=(0.5, 1, 1))], M('#a84dff', rough=0.08, trans=0.4, coat=1))
    for o in bpy.data.objects:
        if o.parent == ROOT and o.type == 'MESH': pass
    P('#fff6b0', [poly([(-0.06, 0.5), (0.08, 0.1), (-0.04, 0), (0.06, -0.5), (-0.1, -0.05), (0.02, 0.06)], 0.5)], M('#fff6b0', emit=3.0), voxel=0.01, smooth=1)
    sparkle((0.6, -0.2, 0.5), 0.15); sparkle((-0.6, -0.2, -0.4), 0.12)
    # pull the halves apart
    hs = [o for o in bpy.data.objects if o.parent == ROOT and o.type == 'MESH']
    hs[0].location.x -= 0.12; hs[1].location.x += 0.12; hs[0].rotation_euler.y = 0.12; hs[1].rotation_euler.y = -0.12
@icon('whack')
def _():
    P('#c8843a', capsule((0.35, 0, -0.65), (-0.1, 0, 0.25), 0.07), M('#c8843a', rough=0.6))
    P('#e23d3d', [cyl((-0.15, 0, 0.35), 0.28, 0.28, 0.75, rot=(0, PI / 2 - 0.45, 0), seg=32)], M('#e23d3d', rough=0.3, coat=0.6))
    for sx in (-1, 1): P('#c9d3df', [cyl((-0.15 + sx * 0.33 * math.cos(0.45), 0, 0.35 - sx * 0.33 * math.sin(0.45)), 0.29, 0.29, 0.07, rot=(0, PI / 2 - 0.45, 0), seg=32)], steel())
    skull((0.42, 0.1, -0.35), 0.5)
@icon('bugspray')
def _():
    P('#ffffff', [cyl((0, 0, -0.38), 0.7, 0.66, 0.08, seg=40)], M('#ffffff', rough=0.2, coat=0.8))
    P('#ffe066', [box((0, 0, -0.1), (0.9, 0.55, 0.45))], M('#ffe066', rough=0.35, coat=0.4, sss=0.3), voxel=0.025, smooth=6, sf=0.8)
    P('#fff3a8', [box((0.15, 0, 0.2), (0.3, 0.3, 0.15), rot=(0, 0, 0.3))], M('#fff3a8', rough=0.3, sss=0.3))
    sparkle((0.5, -0.2, 0.45), 0.13)
@icon('trophy')
def _():
    g = gold()
    P(GOLD, [cyl((0, 0, 0.25), 0.45, 0.2, 0.55, seg=40), cyl((0, 0, -0.18), 0.07, 0.07, 0.35), cyl((0, 0, -0.38), 0.3, 0.34, 0.12, seg=32)] +
      arc((-0.45, 0, 0.3), 0.15, 0.05, 90, 270, n=10) + arc((0.45, 0, 0.3), 0.15, 0.05, -90, 90, n=10), g, voxel=0.015)
    P('#7a4a2a', [box((0, 0, -0.55), (0.75, 0.55, 0.25))], M('#7a4a2a', rough=0.4, coat=0.5))
    skull((0, -0.35, 0.28), 0.32)

@icon('seismic')
def _():
    P('#3d3540', [sphere((0, 0, 0), (0.42, 0.75, 0.12))], M('#3d3540', rough=0.6))
    P('#ff8a1a', path([(-0.6, -0.4, 0.15), (-0.3, -0.4, 0.15), (-0.18, -0.4, 0.5), (0.0, -0.4, -0.25), (0.15, -0.4, 0.35), (0.28, -0.4, 0.15), (0.6, -0.4, 0.15)], 0.06), M('#ff8a1a', rough=0.3, emit=0.7))
@icon('treasure')
def _():
    w = M('#a8642f', rough=0.5, coat=0.3)
    P('#a8642f', [box((0, 0, -0.25), (1.0, 0.65, 0.5))], w)
    P('#a8642f', [cyl((0, 0.08, 0.05), 0.32, 0.32, 1.0, rot=(0, PI / 2, 0), seg=24)], w).rotation_euler.x = -0.5
    for x in (-0.38, 0.38): P(GOLD, [box((x, 0, -0.25), (0.1, 0.68, 0.52))], gold())
    P(GOLD, [box((0, -0.34, -0.1), (0.16, 0.06, 0.2))], gold())
    for (x, z) in [(-0.2, 0.05), (0.1, 0.1), (0.25, 0.02)]: coin((x, 0, z), (0.3, 0, x), 0.14, 0.05)
    sparkle((0.45, -0.3, 0.45), 0.16)
@icon('tremor')
def _():
    rs = random.Random(4)
    for (x, y, z, r, c) in [(-0.3, 0.1, -0.25, 0.32, '#8a8f99'), (0.28, 0.05, -0.28, 0.28, '#9aa0aa'), (0, -0.1, 0.05, 0.3, '#7a808a'), (0.0, 0.25, -0.35, 0.3, '#6b707a')]:
        P(c, [sphere((x, y, z), r, scale=(1.1, 1, 0.8), rot=(rs.uniform(0, 1), rs.uniform(0, 1), 0)), box((x + 0.05, y, z + 0.05), (r * 1.3, r * 1.2, r * 1.1), rot=(0.4, 0.3, 0.7))], M(c, rough=0.75), voxel=0.03, smooth=2, lump=0.03)
@icon('sinkhole')
def _():
    grass_disc((0, 0, -0.2), 0.85)
    P('#2b1d18', [cyl((0, 0, -0.14), 0.45, 0.45, 0.04, seg=36)], M('#1a120e', rough=0.9, coat=0))
    P('#9a6236', arc((0, 0, -0.12), 0.5, 0.08, 0, 360, n=28, plane='xy'), M('#9a6236', rough=0.8))
    for (x, z) in [(-0.4, 0.2), (0.3, 0.35)]: P('#9a6236', [sphere((x, -0.3, z), 0.07)], M('#9a6236', rough=0.8))
@icon('volcano')
def _():
    P('#6b4a3a', [cyl((0, 0, -0.1), 0.85, 0.3, 0.8, seg=40)], M('#6b4a3a', rough=0.7))
    P('#ff6a1a', [cyl((0, 0, 0.31), 0.29, 0.29, 0.04, seg=32)] + capsule((0.1, -0.15, 0.28), (0.35, -0.45, -0.25), 0.07, 0.1), M('#ff6a1a', rough=0.3, emit=3.0))
    puff((0, 0, 0.62), 0.8, '#d8d0cc'); puff((0.2, 0, 0.92), 0.55, '#c8c0bc')
    for (x, z) in [(-0.3, 0.55), (0.42, 0.45)]: P('#ffb22a', [sphere((x, -0.1, z), 0.05)], M('#ffb22a', emit=4))

@icon('fence')
def _():
    w = M('#fffaf0', rough=0.4, coat=0.3)
    for x in (-0.5, 0, 0.5): P('#fffaf0', [box((x, 0, -0.05), (0.22, 0.12, 0.95)), poly([(-0.11, 0), (0.11, 0), (0, 0.16)], 0.12, (x, 0, 0.42))], w)
    for z in (-0.25, 0.2): P('#fffaf0', [box((0, 0.1, z), (1.35, 0.08, 0.13))], w)
    grass_disc((0, 0.05, -0.62), 0.75, 0.1)
@icon('scare')
def _():
    P('#d8b073', [sphere((0, 0, -0.05), 0.48)], M('#d8b073', rough=0.85))
    P('#c8843a', [cyl((0, 0, 0.32), 0.75, 0.75, 0.06, seg=40), ('cyl', Matrix.Translation((0, 0, 0.55)), (0.3, 0.12, 0.45, 28))], M('#c8843a', rough=0.8))
    P('#e23d3d', [cyl((0, 0, 0.4), 0.3, 0.27, 0.1, seg=28)], M('#e23d3d', rough=0.5))
    for x in (-0.17, 0.17): P(INK, [cyl((x, -0.44, 0.02), 0.07, 0.07, 0.05, rot=(PI / 2 - 0.3, 0, 0), seg=16)], M(INK, rough=0.3, coat=0.6))
    P('#3a2a20', path([(-0.22, -0.44, -0.2), (0, -0.48, -0.25), (0.22, -0.44, -0.2)], 0.025), M('#3a2a20'))
@icon('thorns')
def _():
    g = M('#3f9a3a', rough=0.55)
    P('#3f9a3a', [sphere((-0.3, 0, -0.2), 0.42), sphere((0.3, 0.05, -0.2), 0.4), sphere((0, -0.05, 0.12), 0.42)], g, lump=0.025)
    rs = random.Random(2)
    for _i in range(14):
        a, b = rs.uniform(0, 2 * PI), rs.uniform(-0.2, 1.2)
        d = Vector((math.cos(a) * math.cos(b), math.sin(a) * math.cos(b) - 0.2, math.sin(b))).normalized()
        base = Vector((0, -0.02, -0.02)) + d * 0.5
        P('#d8d0a0', [('cyl', Matrix.Translation(base + d * 0.08) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4(), (0.05, 0.0, 0.17, 8))], M('#e8dfb0', rough=0.4), voxel=0.01, smooth=1)
    P('#ff4d7a', [sphere((0.15, -0.42, 0.2), 0.08)], M('#ff4d7a', rough=0.3))
@icon('sprinkler')
def _():
    P('#3fbf4a', [cyl((0, 0, -0.35), 0.42, 0.48, 0.3, seg=32)], M('#3fbf4a', rough=0.3, coat=0.6))
    P('#ffd21f', [cyl((0, 0, -0.05), 0.12, 0.12, 0.35), sphere((0, 0, 0.15), 0.16)], M('#ffd21f', rough=0.3, coat=0.6))
    for (x, z, s) in [(-0.5, 0.45, 1), (0.5, 0.5, 1), (-0.2, 0.75, 0.8), (0.25, 0.8, 0.75), (-0.7, 0.05, 0.7), (0.72, 0.1, 0.7)]:
        P('#4fb8ff', [sphere((x, -0.1, z), 0.09 * s), ('cyl', Matrix.Translation((x, -0.1, z + 0.1 * s)), (0.085 * s, 0.0, 0.16 * s, 12))], M('#4fb8ff', rough=0.05, trans=0.3, coat=1))
@icon('walls')
def _():
    rs = random.Random(7)
    for row in range(3):
        for i in range(4 - (row % 2)):
            x = -0.6 + i * 0.4 + (0.2 if row % 2 else 0)
            c = rs.choice(['#e2d7c3', '#d4c6ae', '#ece3d2'])
            P(c, [box((x, 0, -0.45 + row * 0.27), (0.38, 0.36, 0.25))], M(c, rough=0.7), voxel=0.025, smooth=3, lump=0.015)
    for x in (-0.6, 0, 0.6): P('#d4c6ae', [box((x, 0, 0.45), (0.3, 0.34, 0.26))], M('#d4c6ae', rough=0.7), voxel=0.025, smooth=3, lump=0.015)
@icon('gnome')
def _():
    P('#3d8bff', [sphere((0, 0, -0.35), (0.38, 0.34, 0.36))], M('#3d8bff', rough=0.4, coat=0.4))
    P(SKIN, [sphere((0, -0.05, 0.05), 0.24)], M(SKIN, rough=0.5, sss=0.3))
    P('#ffffff', [sphere((0, -0.15, -0.12), (0.26, 0.18, 0.28)), ('cyl', Matrix.Translation((0, -0.18, -0.3)) @ Matrix.Rotation(PI, 4, 'X'), (0.2, 0.0, 0.3, 16))], M('#ffffff', rough=0.8))
    P('#ff8a7a', [sphere((0, -0.3, 0.02), 0.07)], M('#ff8a7a', rough=0.4))
    P('#e23d3d', [('cyl', Matrix.Translation((0, 0.02, 0.45)) @ Matrix.Rotation(-0.25, 4, 'X'), (0.27, 0.0, 0.65, 28))], M('#e23d3d', rough=0.4, coat=0.4))
    for x in (-0.09, 0.09): P(INK, [sphere((x, -0.24, 0.1), 0.035)], M(INK, rough=0.1, coat=1))

# HUD + castle
@icon('coin')
def _(): coin((0, 0, 0), (PI / 2, 0, 0.35), 0.6, 0.18)
@icon('energy')
def _(): bolt((0, 0, 0), 1.25)
@icon('wave')
def _():
    P('#8a5a2b', [cyl((-0.4, 0, -0.05), 0.05, 0.05, 1.3)], M('#8a5a2b', rough=0.5))
    P(GOLD, [sphere((-0.4, 0, 0.62), 0.08)], gold())
    pts = [(-0.38 + i * 0.07, 0.04 * math.sin(i * 0.9), 0.35 - 0.0 * i) for i in range(13)]
    P('#ff3d55', [poly([(0, 0.24), (0.9, 0.18), (0.7, 0.0), (0.9, -0.2), (0, -0.2)], 0.06, (-0.38, 0, 0.35))], M('#ff3d55', rough=0.35, coat=0.5), voxel=0.012, smooth=2)
    grass_disc((-0.4, 0, -0.75), 0.4, 0.1)
@icon('boss')
def _():
    skull((0, 0, 0), 1.2)
    for sx in (-1, 1):
        pts = [(sx * (0.36 + 0.1 * k), 0, 0.3 + 0.32 * k + 0.12 * k * k) for k in [i / 6 for i in range(7)]]
        pts = [(x + sx * 0.25 * (k / 6) ** 2, y, z) for k, (x, y, z) in enumerate(pts)]
        P('#e23d3d', path(pts, 0.13, 0.02), M('#e23d3d', rough=0.3, coat=0.6))

CASTLE = os.path.join(HERE, '..', 'assets', 'blender', 'world_castle.glb')
@icon('castle', (0.5, -1.0, 0.7))
def _():
    """the game's own castle model (intact), without the plinth's outer rocks being cut"""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=CASTLE)
    new = [o for o in bpy.data.objects if o not in before]
    keep_roots = {'castle_0', 'roof_fl_0', 'roof_fr', 'roof_k', 'flag_0'}
    def root_of(o):
        while o.parent: o = o.parent
        return o.name.split('.')[0]
    for o in new:
        if root_of(o) not in keep_roots: bpy.data.objects.remove(o)
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        for m in o.data.materials:
            if not m or not m.use_nodes: continue
            b = m.node_tree.nodes.get('Principled BSDF')
            if not b: continue
            n = m.name
            if n.startswith('gloss'): b.inputs['Roughness'].default_value = 0.22; b.inputs['Coat Weight'].default_value = 0.6
            elif n.startswith('glow'):
                b.inputs['Emission Color'].default_value = b.inputs['Base Color'].default_value; b.inputs['Emission Strength'].default_value = 3
            else: b.inputs['Roughness'].default_value = 0.6
    bpy.context.scene.view_settings.exposure = -2.2
    for o in [o for o in bpy.data.objects if o.type == 'MESH']:
        for m in o.data.materials:
            b = m.node_tree.nodes.get('Principled BSDF') if m and m.use_nodes else None
            if b: b.inputs['Coat Weight'].default_value = 0.15; b.inputs['Specular IOR Level'].default_value = 0.3


# ---------------------------------------------------------------- rig + render
def rig(view):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SPP; sc.cycles.use_denoising = True
    try: sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception: pass
    sc.render.resolution_x = sc.render.resolution_y = RES; sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'; sc.view_settings.exposure = -0.35
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.62, 0.7, 0.85, 1); bg.inputs[1].default_value = 0.6
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'
    def light(kind, loc, energy, size, col=(1, 1, 1)):
        l = bpy.data.objects.new('L', bpy.data.lights.new('L', kind)); sc.collection.objects.link(l)
        l.data.energy = energy; l.data.color = col
        if kind == 'AREA': l.data.size = size
        l.location = loc; l.rotation_euler = (Vector((0, 0, 0)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        return l
    light('AREA', (-3.0, -3.5, 4.5), 900, 3.5, (1, 0.96, 0.9))
    light('AREA', (4.0, -2.0, 1.5), 260, 3, (0.85, 0.9, 1))
    light('AREA', (1.0, 4.0, 3.0), 700, 2.5, (1, 0.95, 0.85))
    return cam

def frame(cam, view):
    objs = [o for o in bpy.data.objects if o.type == 'MESH' and o.visible_get()]
    bpy.context.view_layer.update()
    d = Vector(view).normalized()
    q = (-d).to_track_quat('-Z', 'Z')
    R = q.to_matrix(); Rt = R.transposed()
    xs, ys, zs = [], [], []
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        me = o.evaluated_get(dg).to_mesh()
        mw = o.matrix_world
        for v in list(me.vertices)[::3]:
            p = Rt @ (mw @ v.co); xs.append(p.x); ys.append(p.y); zs.append(p.z)
        o.evaluated_get(dg).to_mesh_clear()
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    size = max(max(xs) - min(xs), max(ys) - min(ys))
    cam.data.ortho_scale = size * 1.1
    centre = R @ Vector((cx, cy, max(zs) + 5))
    cam.location = centre; cam.rotation_euler = q.to_euler()
    cam.data.clip_end = 100

def render(name):
    global ROOT
    WL.reset(); WL._mats.clear(); WL._tex.clear(); _M.clear()
    f, view = I[name]
    if os.environ.get('VIEW'): view = tuple(float(v) for v in os.environ['VIEW'].split(','))
    cam = rig(view)
    ROOT = bpy.data.objects.new('icon', None); bpy.context.collection.objects.link(ROOT)
    f()
    WL.cleanup_helpers()
    frame(cam, view)
    bpy.context.scene.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    names = [a for a in sys.argv[1:] if a in I] or list(I)
    for n in names:
        try: render(n); print('ICON', n, 'ok', flush=True)
        except Exception as e:
            import traceback; traceback.print_exc(); print('ICON', n, 'FAIL', e, flush=True)
