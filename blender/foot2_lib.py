# Bonestomp foot v2: signed-distance-field toolkit + meshing pipeline used by blender/foot2.py.
#
# Every part is a smooth SDF (numpy, vectorised). Meshing: marching cubes -> Blender mesh ->
# voxel remesh -> QuadriFlow (even all-quad topology) -> vertices projected back onto the exact
# field -> normals taken from the field's gradient (silky smooth shading, no faceting) ->
# vertex colours (field-based ambient occlusion x per-part tint function).
import bpy, bmesh, math, os, sys
import numpy as np
from skimage.measure import marching_cubes

FAST = '--fast' in sys.argv
FACE_K = {'*': 0.68, 'foot': 0.86, 'nails': 0.85}      # global polygon budget (GLB size)

def V(*a): return np.array(a, dtype=np.float32)

# ------------------------------------------------------------------ SDF primitives
def smin(a, b, k):
    if k <= 0: return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)

def smax(a, b, k): return -smin(-a, -b, k)

def _frame(P, c, yaw=0.0, pitch=0.0, roll=0.0):
    """Point in a local frame: translate, then undo yaw (about Z), pitch (about X), roll (about Y)."""
    x, y, z = P[0] - c[0], P[1] - c[1], P[2] - c[2]
    if yaw:
        cy, sy = math.cos(yaw), math.sin(yaw)
        x, y = cy * x + sy * y, -sy * x + cy * y
    if pitch:
        cp, sp = math.cos(pitch), math.sin(pitch)
        y, z = cp * y + sp * z, -sp * y + cp * z
    if roll:
        cr, sr = math.cos(roll), math.sin(roll)
        x, z = cr * x - sr * z, sr * x + cr * z
    return x, y, z

def ellipsoid(P, c, r, yaw=0.0, pitch=0.0, roll=0.0):
    x, y, z = _frame(P, c, yaw, pitch, roll)
    k0 = np.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2)
    k1 = np.sqrt((x / r[0] ** 2) ** 2 + (y / r[1] ** 2) ** 2 + (z / r[2] ** 2) ** 2)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)

def capsule(P, a, b, r, r2=None):
    """Round cone from a (radius r) to b (radius r2)."""
    a = np.asarray(a, np.float32); b = np.asarray(b, np.float32)
    ba = b - a
    px, py, pz = P[0] - a[0], P[1] - a[1], P[2] - a[2]
    h = np.clip((px * ba[0] + py * ba[1] + pz * ba[2]) / float(ba @ ba), 0, 1)
    rr = r if r2 is None else r + (r2 - r) * h
    return np.sqrt((px - ba[0] * h) ** 2 + (py - ba[1] * h) ** 2 + (pz - ba[2] * h) ** 2) - rr

def ellcyl(P, c, rx, ry):
    """Infinite vertical elliptic cylinder (exact iso-surface, approximate distance)."""
    x, y = P[0] - c[0], P[1] - c[1]
    return (np.sqrt((x / rx) ** 2 + (y / ry) ** 2) - 1.0) * np.minimum(rx, ry)

def round_box(P, c, h, r, yaw=0.0, pitch=0.0, roll=0.0):
    x, y, z = _frame(P, c, yaw, pitch, roll)
    qx = np.abs(x) - h[0] + r; qy = np.abs(y) - h[1] + r; qz = np.abs(z) - h[2] + r
    out = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2 + np.maximum(qz, 0) ** 2)
    return out + np.minimum(np.maximum(qx, np.maximum(qy, qz)), 0) - r

def extrude(d2, z, z0, z1, r):
    """Round-edged extrusion of a 2D field d2 between heights z0..z1."""
    hz = (z1 - z0) / 2
    wx = d2 + r
    wz = np.abs(z - (z0 + hz)) - hz + r
    return np.minimum(np.maximum(wx, wz), 0) + np.sqrt(np.maximum(wx, 0) ** 2 + np.maximum(wz, 0) ** 2) - r

def seg2(x, y, a, b):
    bx, by = b[0] - a[0], b[1] - a[1]
    px, py = x - a[0], y - a[1]
    h = np.clip((px * bx + py * by) / (bx * bx + by * by), 0, 1)
    return np.sqrt((px - bx * h) ** 2 + (py - by * h) ** 2)

def lift(P, L): return (P[0], P[1], P[2] - L)

def rot_xy(x, y, ang):
    c, s = math.cos(ang), math.sin(ang)
    return c * x + s * y, -s * x + c * y

# single-point helpers
def f1(sdf, p):
    P = (np.array([p[0]], np.float32), np.array([p[1]], np.float32), np.array([p[2]], np.float32))
    return float(sdf(P)[0])

def grad1(sdf, p, e=1e-3):
    p = np.asarray(p, np.float32)
    g = np.array([f1(sdf, p + V(e, 0, 0)) - f1(sdf, p - V(e, 0, 0)),
                  f1(sdf, p + V(0, e, 0)) - f1(sdf, p - V(0, e, 0)),
                  f1(sdf, p + V(0, 0, e)) - f1(sdf, p - V(0, 0, e))])
    return g / (np.linalg.norm(g) + 1e-9)

def hit(sdf, origin, direction, far=3.0, step=0.004):
    o = np.asarray(origin, np.float32); dv = np.asarray(direction, np.float32); dv = dv / np.linalg.norm(dv)
    t = 0.0; prev = f1(sdf, o)
    while t < far:
        t += step
        cur = f1(sdf, o + dv * t)
        if (cur < 0) != (prev < 0):
            a, b = t - step, t
            for _ in range(30):
                m = (a + b) / 2
                if (f1(sdf, o + dv * m) < 0) == (prev < 0): a = m
                else: b = m
            return o + dv * ((a + b) / 2)
        prev = cur
    raise RuntimeError('no hit from %s' % (origin,))

# ------------------------------------------------------------------ scene, materials
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()

MATS = {}
def hexc(h): h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
def srgb2lin(c): return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def material(name, col='#ffffff', rough=0.5, metal=0.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name)
    try: m.use_nodes = True
    except Exception: pass
    b = m.node_tree.nodes.get('Principled BSDF')
    rgb = [srgb2lin(c) for c in hexc(col)]
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    m.diffuse_color = (*rgb, 1)
    MATS[name] = m
    return m

def empty(name, parent=None, **props):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.parent = parent
    for k, v in props.items(): e[k] = v
    return e

def apply_mods(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    old = ob.data
    ob.modifiers.clear(); ob.data = me
    bpy.data.meshes.remove(old)

def ntris(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)

def _coords(me):
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)

def field_grad(sdf, co, e=0.0012):
    ev = lambda dx, dy, dz: sdf((co[:, 0] + dx, co[:, 1] + dy, co[:, 2] + dz))
    g = np.stack([ev(e, 0, 0) - ev(-e, 0, 0), ev(0, e, 0) - ev(0, -e, 0), ev(0, 0, e) - ev(0, 0, -e)], 1) / (2 * e)
    return g

def project(me, sdf, iters=4):
    co = _coords(me)
    for _ in range(iters):
        d = sdf((co[:, 0], co[:, 1], co[:, 2]))
        g = field_grad(sdf, co)
        gl2 = np.maximum((g * g).sum(1, keepdims=True), 1e-8)
        co = co - d[:, None] * g / gl2 * 0.95
    me.vertices.foreach_set('co', co.ravel()); me.update()

def ao_field(sdf, co, n, steps=5, h=0.018, strength=1.0):
    occ = np.zeros(len(co), np.float32); w = 1.0
    for i in range(1, steps + 1):
        hi = h * i
        d = sdf((co[:, 0] + n[:, 0] * hi, co[:, 1] + n[:, 1] * hi, co[:, 2] + n[:, 2] * hi))
        occ += w * np.maximum(hi - d, 0) / hi
        w *= 0.6
    return np.clip(1 - strength * occ * 0.55, 0, 1)

# ------------------------------------------------------------------ meshing
def mesh_from_field(name, sdf, bmin, bmax, step, mat, parent, faces=2000, tint=None, ao=0.8,
                    ao_h=0.018, quad=True, smooth=0):
    """tint(co, n) -> (N,3) linear colour multipliers (or None = white)."""
    if FAST: step *= 1.6
    faces = int(faces * FACE_K.get(name, FACE_K['*']))
    xs = np.arange(bmin[0], bmax[0] + step, step, dtype=np.float32)
    ys = np.arange(bmin[1], bmax[1] + step, step, dtype=np.float32)
    zs = np.arange(bmin[2], bmax[2] + step, step, dtype=np.float32)
    X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij')
    d = sdf((X, Y, Z)).astype(np.float32)
    del X, Y, Z
    if d.min() >= 0: raise RuntimeError(name + ': empty field')
    d = np.pad(d, 1, constant_values=1.0)
    verts, fcs, _, _ = marching_cubes(d, 0.0, spacing=(step, step, step), allow_degenerate=False)
    verts = verts + np.array(bmin, np.float32) - step
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], fcs.tolist()); me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    chi = len(bm.verts) - len(bm.edges) + len(bm.faces)
    if chi != 2: print(f'   NOTE {name}: Euler characteristic {chi} (handles/tunnels or several pieces)')
    bm.to_mesh(me); bm.free()
    for o in bpy.context.view_layer.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    done = False
    mc_copy = ob.data.copy(); mc_box = (_coords(mc_copy).min(0), _coords(mc_copy).max(0))
    if quad and len(ob.data.polygons) > faces * 2:
        before = len(ob.data.polygons)
        try:
            ob.data.remesh_voxel_size = step * 1.05
            bpy.ops.object.voxel_remesh()
            if len(ob.data.polygons) > 70000:      # QuadriFlow refuses very dense input
                m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = 70000 / len(ob.data.polygons); apply_mods(ob)
            before = len(ob.data.polygons)
            bpy.ops.object.quadriflow_remesh(target_faces=int(faces), use_mesh_symmetry=False, use_preserve_sharp=False,
                                             use_preserve_boundary=False, smooth_normals=False, seed=3)
            done = len(ob.data.polygons) != before and len(ob.data.polygons) > 20
            if not done:                           # retry on a lighter (decimated) copy
                m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = 0.35; apply_mods(ob)
                before = len(ob.data.polygons)
                bpy.ops.object.quadriflow_remesh(target_faces=int(faces), use_mesh_symmetry=False, use_preserve_sharp=False,
                                                 use_preserve_boundary=False, smooth_normals=False, seed=5)
                done = len(ob.data.polygons) != before and len(ob.data.polygons) > 20
        except Exception as e:
            print('   quadriflow failed:', e)
        if done:                                   # QuadriFlow sometimes drops chunks of flat parts: check
            co = _coords(ob.data)
            err = max(np.abs(co.min(0) - mc_box[0]).max(), np.abs(co.max(0) - mc_box[1]).max())
            if err > max(0.012, step * 2.5):
                print(f'   (quadriflow lost part of the shape: {err:.3f}, decimating instead)')
                old = ob.data; ob.data = mc_copy; bpy.data.meshes.remove(old); mc_copy = None; done = False
        if not done: print('   (quadriflow gave nothing, decimating)')
    if mc_copy is not None and mc_copy.users == 0: bpy.data.meshes.remove(mc_copy)
    if not done and len(ob.data.polygons) > faces * 2:
        m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = min(1.0, faces * 2 / ntris(ob)); apply_mods(ob)
    if smooth:
        m = ob.modifiers.new('sm', 'SMOOTH'); m.factor = 0.5; m.iterations = smooth; apply_mods(ob)
    me = ob.data
    project(me, sdf)
    me.shade_smooth()
    co = _coords(me)
    g = field_grad(sdf, co)
    n = g / (np.linalg.norm(g, axis=1, keepdims=True) + 1e-9)
    me.normals_split_custom_set_from_vertices(n.tolist())
    # vertex colours: AO x tint
    col = np.ones((len(co), 3), np.float32)
    if tint is not None:
        t = tint(co, n)
        if t is not None: col *= t
    if ao:
        a = ao_field(sdf, co, n, h=ao_h, strength=ao)
        e = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', e); e = e.reshape(-1, 2)
        deg = np.bincount(e.ravel(), minlength=len(co)).astype(np.float32) + 1
        for _ in range(3):                      # soften: no jaggy dark lines in the creases
            acc = a.copy()
            np.add.at(acc, e[:, 0], a[e[:, 1]]); np.add.at(acc, e[:, 1], a[e[:, 0]])
            a = acc / deg
        col *= a[:, None]
    attr = me.color_attributes.new('Color', 'BYTE_COLOR', 'POINT')
    rgba = np.concatenate([np.clip(col, 0, 1), np.ones((len(co), 1), np.float32)], 1)
    attr.data.foreach_set('color', rgba.ravel())   # linear values (Blender converts to sRGB bytes)
    me.color_attributes.active_color = attr
    me.materials.append(material(mat) if isinstance(mat, str) else mat)
    ob.parent = parent
    print(f'  {name}: {ntris(ob)} tris, {len(me.vertices)} verts')
    return ob

def export(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    for ob in bpy.data.objects: ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_extras=True,
                              export_texcoords=False, export_normals=True, export_materials='EXPORT',
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_yup=True, export_animations=False)
    tris = sum(ntris(o) for o in bpy.data.objects if o.type == 'MESH')
    print(f'wrote {path}  {os.path.getsize(path) / 1024:.0f} KB, {tris} tris')
