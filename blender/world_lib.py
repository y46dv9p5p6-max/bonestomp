# Shared helpers for the Bonestomp world props: "claymation" blobs.
# Every coloured piece of a prop is built from overlapping primitives, fused with a voxel remesh,
# smoothed (soft, squeezed-plasticine look), roughened with a low-frequency noise displacement
# (hand-made lumps) and decimated to a phone-friendly triangle budget.
# Blender coordinates: Z up, -Y is the front (becomes glTF +Z, toward the game camera).
import bpy, bmesh, math, random
from mathutils import Matrix, Vector, Euler

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def srgb2lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

_mats = {}
def mat(hexstr, name=None):
    key = name or hexstr
    if key in _mats: return _mats[key]
    h = hexstr.lstrip('#')
    rgb = [srgb2lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)]
    m = bpy.data.materials.new(name or ('c_' + h))
    try: m.use_nodes = True
    except Exception: pass
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = 0.65
    m.diffuse_color = (*rgb, 1)
    _mats[key] = m
    return m

_tex = {}
def lump_tex(scale):
    k = round(scale, 3)
    if k not in _tex:
        t = bpy.data.textures.new('lump%s' % k, 'CLOUDS')
        t.noise_scale = scale
        t.noise_depth = 1
        _tex[k] = t
    return _tex[k]

# ---- primitives (added into a bmesh with a transform)
def _xf(loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1)):
    return Matrix.LocRotScale(Vector(loc), Euler(rot), Vector(scale))

def sphere(loc, r, scale=(1, 1, 1), rot=(0, 0, 0), seg=20):
    if isinstance(r, (int, float)): r = (r, r, r)
    return ('sphere', _xf(loc, rot, (r[0] * scale[0], r[1] * scale[1], r[2] * scale[2])), seg)

def cyl(loc, r1, r2, depth, rot=(0, 0, 0), seg=16):
    return ('cyl', _xf(loc, rot), (r1, r2, depth, seg))

def box(loc, size, rot=(0, 0, 0)):
    return ('box', _xf(loc, rot, size), None)

def capsule(a, b, r1, r2=None, seg=12):
    """tapered capsule from point a to b"""
    r2 = r1 if r2 is None else r2
    a, b = Vector(a), Vector(b)
    d = b - a
    q = d.to_track_quat('Z', 'Y')
    mid = (a + b) / 2
    m = Matrix.Translation(mid) @ q.to_matrix().to_4x4()
    return [('cyl', m, (r1, r2, d.length, seg)), sphere(a, r1, seg=seg), sphere(b, r2, seg=seg)]

def _add(bm, p):
    kind, m, extra = p
    if kind == 'sphere':
        bmesh.ops.create_uvsphere(bm, u_segments=extra, v_segments=max(6, extra // 2), radius=1, matrix=m)
    elif kind == 'cyl':
        r1, r2, d, seg = extra
        bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=d, matrix=m)
    elif kind == 'box':
        bmesh.ops.create_cube(bm, size=1, matrix=m)

def flat(prims):
    out = []
    for p in prims:
        if isinstance(p, list): out.extend(flat(p))
        else: out.append(p)
    return out

def part(parent, color, prims, voxel=0.03, smooth=6, lump=0.02, lump_scale=0.25, tris=400,
         cut_below=None, seed=None, matname=None, smooth_factor=0.8):
    """one single-colour clay piece, parented to `parent` (an Empty)"""
    bm = bmesh.new()
    for p in flat(prims): _add(bm, p)
    me = bpy.data.meshes.new(parent.name + '_src')
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(parent.name + '_p', me)
    bpy.context.collection.objects.link(o)
    r = o.modifiers.new('remesh', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = voxel; r.use_smooth_shade = True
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
    o.modifiers.clear()
    o.data = final
    bpy.data.meshes.remove(me)
    if cut_below is not None:
        bm = bmesh.new(); bm.from_mesh(final)
        kill = [f for f in bm.faces if all(v.co.z < cut_below for v in f.verts)]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
        bm.to_mesh(final); bm.free()
    for poly in final.polygons: poly.use_smooth = True
    final.materials.append(mat(color, matname))
    o.parent = parent
    return o

def prop(name):
    e = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(e)
    return e

def cleanup_helpers():
    for o in list(bpy.data.objects):
        if o.name.startswith('lumpofs'): bpy.data.objects.remove(o)

def export(path):
    cleanup_helpers()
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_texcoords=False,
                              export_normals=True, export_materials='EXPORT', export_yup=True, export_cameras=False,
                              export_lights=False)

def tri_report():
    tot = 0
    for o in bpy.data.objects:
        if o.type == 'EMPTY' and o.parent is None:
            t = sum(sum(len(p.vertices) - 2 for p in c.data.polygons) for c in o.children)
            tot += t
            print('%-16s %6d tris' % (o.name, t))
    print('total', tot)
