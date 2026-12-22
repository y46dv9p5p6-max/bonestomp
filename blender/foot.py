# Bonestomp: the giant cartoon foot and all its footwear, rebuilt from scratch.
# Run:  /home/user/bpyenv/bin/python blender/foot.py   (needs numpy + scikit-image in that env)
# Writes assets/blender/foot.glb (then run: python3 tools/glb2js.py assets/blender/foot.glb)
#
# Workflow: every part is a signed distance field (smooth-unioned ellipsoids, capsules, rounded
# extrusions) sampled on a voxel grid, turned into a mesh with marching cubes, then cleaned,
# decimated and shaded smooth in Blender. That gives soft, chubby, clay-like shapes with crisp
# control over where things blend (toes stay distinct, the heel is one soft blob).
#
# Blender coordinates (Z up): toes toward +Y, heel toward -Y, big toe on -X, sole bottom at z=0.
# The glTF exporter turns that into three.js Y-up with toes toward -Z.
#
# Scene graph in the GLB:
#   shared      foot (bare skin, up to the cuff), nails, nail_big, ankle (upper foot only, worn
#               under shoes as a sock), cuff (rolled denim trouser cuff), cuff_in (dark inside)
#   gear_<id>   the footwear pieces; custom property "lift" = how far the foot is raised by the sole
import bpy, bmesh, math, os, sys
import numpy as np
from skimage.measure import marching_cubes

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'blender', 'foot.glb')
FAST = '--fast' in sys.argv          # coarse voxels for quick iteration

# ------------------------------------------------------------------ SDF toolkit (numpy)
def V(*a): return np.array(a, dtype=np.float32)

def smin(a, b, k):
    if k <= 0: return np.minimum(a, b)
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b * (1 - h) + a * h - k * h * (1 - h)

def smax(a, b, k): return -smin(-a, -b, k)

def rot_z(x, y, ang):
    c, s = math.cos(ang), math.sin(ang)
    return c * x + s * y, -s * x + c * y

def ellipsoid(P, c, r, yaw=0.0, pitch=0.0):
    x, y, z = P[0] - c[0], P[1] - c[1], P[2] - c[2]
    if yaw: x, y = rot_z(x, y, yaw)
    if pitch:
        cp, sp = math.cos(pitch), math.sin(pitch)
        y, z = cp * y + sp * z, -sp * y + cp * z
    k0 = np.sqrt((x / r[0]) ** 2 + (y / r[1]) ** 2 + (z / r[2]) ** 2)
    k1 = np.sqrt((x / r[0] ** 2) ** 2 + (y / r[1] ** 2) ** 2 + (z / r[2] ** 2) ** 2)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-6)

def capsule(P, a, b, r):
    a = np.asarray(a, np.float32); b = np.asarray(b, np.float32)
    ba = b - a
    px, py, pz = P[0] - a[0], P[1] - a[1], P[2] - a[2]
    h = np.clip((px * ba[0] + py * ba[1] + pz * ba[2]) / float(ba @ ba), 0, 1)
    return np.sqrt((px - ba[0] * h) ** 2 + (py - ba[1] * h) ** 2 + (pz - ba[2] * h) ** 2) - r

def seg2(x, y, a, b):
    """2D distance from (x,y) to segment ab."""
    bx, by = b[0] - a[0], b[1] - a[1]
    px, py = x - a[0], y - a[1]
    h = np.clip((px * bx + py * by) / (bx * bx + by * by), 0, 1)
    return np.sqrt((px - bx * h) ** 2 + (py - by * h) ** 2)

def torus_z(P, c, R, r, sx=1.0, sy=1.0):
    """Torus lying flat (axis = Z), optionally squashed into an ellipse in XY."""
    x, y, z = (P[0] - c[0]) / sx, (P[1] - c[1]) / sy, P[2] - c[2]
    q = np.sqrt(x * x + y * y) - R
    return np.sqrt(q * q + z * z) - r

def round_box(P, c, h, r):
    qx = np.abs(P[0] - c[0]) - h[0] + r
    qy = np.abs(P[1] - c[1]) - h[1] + r
    qz = np.abs(P[2] - c[2]) - h[2] + r
    out = np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qy, 0) ** 2 + np.maximum(qz, 0) ** 2)
    return out + np.minimum(np.maximum(qx, np.maximum(qy, qz)), 0) - r

def extrude(d2, z, z0, z1, r):
    """Round-edged extrusion of a 2D field d2 between heights z0..z1."""
    hz = (z1 - z0) / 2
    wx = d2 + r
    wz = np.abs(z - (z0 + hz)) - hz + r
    return np.minimum(np.maximum(wx, wz), 0) + np.sqrt(np.maximum(wx, 0) ** 2 + np.maximum(wz, 0) ** 2) - r

def lift(P, L): return (P[0], P[1], P[2] - L)

# ------------------------------------------------------------------ the foot
ANK = (0.0, -0.29)          # ankle axis (x, y)
ANK_R = 0.222
TOP = 1.06                  # where the leg is cut (hidden by the trouser cuff)
# toes: centre, radii, yaw (splay)
TOES = [
    (V(-0.262, 0.545, 0.158), V(0.172, 0.205, 0.16), 0.06),    # big toe
    (V(-0.035, 0.612, 0.118), V(0.1, 0.12, 0.114), 0.0),
    (V(0.125, 0.568, 0.11), V(0.093, 0.11, 0.106), -0.1),
    (V(0.266, 0.494, 0.1), V(0.085, 0.098, 0.097), -0.22),
    (V(0.376, 0.396, 0.09), V(0.075, 0.086, 0.086), -0.38),
]

def foot_body(P):
    heel = ellipsoid(P, V(0.02, -0.36, 0.235), V(0.265, 0.27, 0.255))
    mid = ellipsoid(P, V(0.05, -0.02, 0.17), V(0.33, 0.36, 0.19))
    ball = ellipsoid(P, V(0.02, 0.24, 0.15), V(0.43, 0.215, 0.165))
    instep = ellipsoid(P, V(-0.015, -0.15, 0.35), V(0.24, 0.32, 0.26))
    ankle = capsule(P, (ANK[0], ANK[1], 0.38), (ANK[0], ANK[1], 1.4), ANK_R)
    d = smin(heel, mid, 0.12)
    d = smin(d, ball, 0.12)
    d = smin(d, instep, 0.14)
    d = smin(d, ankle, 0.16)
    # gentle arch on the medial underside
    arch = ellipsoid(P, V(-0.43, -0.04, 0.0), V(0.17, 0.3, 0.11))
    d = smax(d, -arch, 0.08)
    return d

def toe_sdf(P, i):
    c, r, yaw = TOES[i]
    return ellipsoid(P, c, r, yaw=yaw, pitch=0.12 if i == 0 else 0.05)

def foot_sdf(P, toe_k=0.035, toes_inflate=0.0):
    d = foot_body(P)
    t = toe_sdf(P, 0) - toes_inflate
    for i in range(1, 5): t = np.minimum(t, toe_sdf(P, i) - toes_inflate)
    d = smin(d, t, toe_k)
    d = smax(d, -P[2], 0.04)               # flat, softly rounded sole at z=0
    return d

def mitten_sdf(P):
    """Foot with the toes swallowed by a chubby toe box: base shape for every shoe."""
    d = foot_body(P)
    box = ellipsoid(P, V(-0.02, 0.43, 0.14), V(0.43, 0.27, 0.16))
    d = smin(d, box, 0.08)
    d = smax(d, -P[2], 0.04)
    return d

# ------------------------------------------------------------------ meshing
def grid(bmin, bmax, step):
    xs = np.arange(bmin[0], bmax[0] + step, step, dtype=np.float32)
    ys = np.arange(bmin[1], bmax[1] + step, step, dtype=np.float32)
    zs = np.arange(bmin[2], bmax[2] + step, step, dtype=np.float32)
    X, Y, Z = np.meshgrid(xs, ys, zs, indexing='ij')
    return (X, Y, Z), np.array(bmin, np.float32)

COL = bpy.data.collections.get('Collection') or bpy.context.scene.collection

def to_mesh(name, verts, faces, mat, parent, tris=None, smooth_iter=0):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts.tolist(), [], faces.tolist())
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6)
    bad = [e for e in bm.edges if not e.is_manifold]
    if bad:
        print(f'   {name}: {len(bad)} non-manifold edges, cleaning')
        bmesh.ops.delete(bm, geom=list({f for e in bad for f in e.link_faces}), context='FACES')
        bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=8)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    bpy.context.view_layer.objects.active = ob
    if smooth_iter:
        m = ob.modifiers.new('sm', 'SMOOTH'); m.factor = 0.5; m.iterations = smooth_iter
        apply_mods(ob)
    if tris and len(ob.data.polygons) > tris:
        m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = tris / len(ob.data.polygons)
        apply_mods(ob)
    me = ob.data
    me.shade_smooth()
    me.materials.append(MATS[mat])
    ob.parent = parent
    return ob

def apply_mods(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev)
    old = ob.data
    ob.modifiers.clear()
    ob.data = me
    bpy.data.meshes.remove(old)

def sdf_normals(ob, sdf, e=0.0015):
    """Shade with the field's own gradient: silky smooth normals whatever the decimation did."""
    me = ob.data
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    ev = lambda dx, dy, dz: sdf((co[:, 0] + dx, co[:, 1] + dy, co[:, 2] + dz))
    g = np.stack([ev(e, 0, 0) - ev(-e, 0, 0), ev(0, e, 0) - ev(0, -e, 0), ev(0, 0, e) - ev(0, 0, -e)], 1)
    g /= np.linalg.norm(g, axis=1, keepdims=True) + 1e-9
    me.normals_split_custom_set_from_vertices(g.tolist())

RETOPO = '--decimate' not in sys.argv
def ntris(ob): return sum(len(p.vertices) - 2 for p in ob.data.polygons)
VOX_STEP = [0.008]

def retopo(ob, tris, sdf):
    """Even quad retopology (QuadriFlow), snapped back onto the field: no long slivers."""
    for o in bpy.context.view_layer.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    before = len(ob.data.polygons)
    try:
        ob.data.remesh_voxel_size = VOX_STEP[0]
        bpy.ops.object.voxel_remesh()          # guaranteed manifold input for QuadriFlow
        before = len(ob.data.polygons)
        bpy.ops.object.quadriflow_remesh(target_faces=max(60, tris // 2), use_mesh_symmetry=False, use_preserve_sharp=False,
                                         use_preserve_boundary=False, smooth_normals=True, seed=1)
    except Exception as e:
        print('   quadriflow failed:', e)
    if len(ob.data.polygons) == before or len(ob.data.polygons) < 20:
        m = ob.modifiers.new('dec', 'DECIMATE'); m.ratio = min(1.0, tris / ntris(ob)); apply_mods(ob)
        print('   (decimated instead)')
    me = ob.data
    co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    e = 0.0015
    for _ in range(3):
        ev = lambda dx, dy, dz: sdf((co[:, 0] + dx, co[:, 1] + dy, co[:, 2] + dz))
        d = ev(0, 0, 0)
        g = np.stack([ev(e, 0, 0) - ev(-e, 0, 0), ev(0, e, 0) - ev(0, -e, 0), ev(0, 0, e) - ev(0, 0, -e)], 1) / (2 * e)
        gl = np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-6)
        co = co - (d[:, None] * g / gl ** 2) * 0.9
    me.vertices.foreach_set('co', co.ravel()); me.update()
    me.shade_smooth()

def sdf_mesh(name, sdf, bmin, bmax, step, mat, parent, tris=None, smooth_iter=0, normals=True):
    if FAST: step *= 1.8
    VOX_STEP[0] = step * 1.1
    P, o = grid(bmin, bmax, step)
    d = sdf(P).astype(np.float32)
    if d.min() >= 0: raise RuntimeError(f'{name}: empty field')
    d = np.pad(d, 1, constant_values=1.0)             # closed surfaces, even at the box edge
    verts, faces, _, _ = marching_cubes(d, 0.0, spacing=(step, step, step), allow_degenerate=False)
    verts = verts + o - step
    ob = to_mesh(name, verts, faces, mat, parent, None if RETOPO else tris, smooth_iter)
    if RETOPO and tris and len(ob.data.polygons) > tris: retopo(ob, tris, sdf)
    if normals: sdf_normals(ob, sdf)
    print(f'  {name}: {ntris(ob)} tris')
    return ob

# numeric helpers on single points (for placing laces, gems ...)
def f1(sdf, p):
    P = (np.array([p[0]], np.float32), np.array([p[1]], np.float32), np.array([p[2]], np.float32))
    return float(sdf(P)[0])

def grad(sdf, p, e=1e-3):
    p = np.asarray(p, np.float32)
    g = np.array([f1(sdf, p + V(e, 0, 0)) - f1(sdf, p - V(e, 0, 0)),
                  f1(sdf, p + V(0, e, 0)) - f1(sdf, p - V(0, e, 0)),
                  f1(sdf, p + V(0, 0, e)) - f1(sdf, p - V(0, 0, e))])
    return g / (np.linalg.norm(g) + 1e-9)

def hit(sdf, origin, direction, far=2.0):
    """March from origin along direction to the surface (bisection on sign change)."""
    o = np.asarray(origin, np.float32); dvec = np.asarray(direction, np.float32)
    dvec = dvec / np.linalg.norm(dvec)
    t0, t = 0.0, 0.0
    prev = f1(sdf, o)
    while t < far:
        t += 0.01
        cur = f1(sdf, o + dvec * t)
        if (cur < 0) != (prev < 0):
            a, b = t - 0.01, t
            for _ in range(30):
                m = (a + b) / 2
                if (f1(sdf, o + dvec * m) < 0) == (prev < 0): a = m
                else: b = m
            return o + dvec * ((a + b) / 2)
        prev = cur
    raise RuntimeError('no hit')

# ------------------------------------------------------------------ scene + materials
bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, rgb, rough=0.6, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*[c ** 2.2 for c in rgb], 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    m.diffuse_color = (*[c ** 2.2 for c in rgb], 1)
    return m

def hexc(h): h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))

MATS = {}
for name, col, rough, metal in [
    ('skin', '#ffb98f', 0.55, 0), ('nail', '#ffd9d6', 0.25, 0),
    ('denim', '#4a78c8', 0.8, 0), ('denim_in', '#1d2a4a', 0.9, 0),
    ('sock_wool', '#ff6b6b', 0.9, 0), ('sock_white', '#f4f1ea', 0.9, 0), ('sock_boot', '#d8cfc0', 0.9, 0),
    ('sandal_sole', '#ff9a3c', 0.6, 0), ('sandal_bed', '#fff0c8', 0.7, 0),
    ('sandal_strap', '#2fb8c9', 0.45, 0), ('flower', '#ff6fae', 0.4, 0), ('flower_mid', '#ffe14a', 0.4, 0),
    ('sneaker_white', '#f7f7f2', 0.5, 0), ('sneaker_red', '#ef3b3b', 0.45, 0),
    ('sneaker_blue', '#2f6fe0', 0.45, 0), ('rubber_blue', '#2a4fb8', 0.7, 0), ('lace_white', '#ffffff', 0.7, 0),
    ('leather_brown', '#9a5a2c', 0.62, 0), ('suede_orange', '#d9822e', 0.85, 0),
    ('rubber_dark', '#3a2e2a', 0.8, 0), ('lace_red', '#d83a2a', 0.7, 0), ('metal', '#c9ccd3', 0.25, 1.0),
    ('leather_ochre', '#e0a63a', 0.6, 0), ('steel', '#d4d9e0', 0.18, 1.0), ('rubber_black', '#2b2b30', 0.8, 0),
    ('gold', '#ffc93c', 0.22, 1.0), ('gold_dark', '#e0a020', 0.3, 1.0), ('gem', '#ff2f6d', 0.05, 0),
    ('feather', '#ffffff', 0.5, 0),
]:
    MATS[name] = mat(name, hexc(col), rough, metal)

def empty(name, parent=None, **props):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    e.parent = parent
    for k, v in props.items(): e[k] = v
    return e

S = 0.0065          # base voxel size

# ------------------------------------------------------------------ shared: foot, nails, ankle, cuff
print('shared')
shared = empty('shared')
FB = ((-0.46, -0.68, -0.02), (0.46, 0.75, TOP + 0.02))
foot_cut = lambda P: smax(foot_sdf(P), P[2] - TOP, 0.0)
sdf_mesh('foot', foot_cut, *FB, S, 'skin', shared, tris=8000)

def nail_sdf(i):
    c, r, yaw = TOES[i]
    # spot on the toe's top-front, in the toe's local frame
    a = math.radians(30 if i == 0 else 30)
    lx, ly, lz = 0.0, r[1] * math.sin(a) * 0.98, r[2] * math.cos(a) * 0.98
    cy, sy = math.cos(-yaw), math.sin(-yaw)
    nx, ny = cy * lx + sy * ly, -sy * lx + cy * ly
    pc = c + V(nx, ny, lz)
    size = V(r[0] * 0.55, r[1] * 0.42, r[2] * 0.5)
    def f(P):
        shell = toe_sdf(P, i) - 0.012
        region = ellipsoid(P, pc, size, yaw=yaw)
        return smax(shell, region, 0.01)
    lo = pc - 0.13; hi = pc + 0.13
    return f, tuple(lo), tuple(hi), pc

f0, lo0, hi0, NAIL_BIG = nail_sdf(0)
sdf_mesh('nail_big', f0, lo0, hi0, 0.0035, 'nail', shared, tris=260)
def nails_small(P):
    d = None
    for i in range(1, 5):
        c, r, yaw = TOES[i]
        f, _, _, _ = nail_sdf(i)
        v = f(P); d = v if d is None else np.minimum(d, v)
    return d
sdf_mesh('nails', nails_small, (-0.2, 0.38, 0.06), (0.42, 0.7, 0.24), 0.0035, 'nail', shared, tris=700)

# ankle: the upper part of the foot, worn as a sock above closed shoes (slightly fatter)
ankle_f = lambda P: smax(smax(foot_body(P) - 0.006, P[2] - TOP, 0.0), 0.42 - P[2], 0.0)
sdf_mesh('ankle', ankle_f, (-0.3, -0.56, 0.4), (0.3, 0.3, TOP + 0.02), S * 1.2, 'sock_white', shared, tris=1500)

def cuff_sdf(P):
    r = np.sqrt((P[0] - ANK[0]) ** 2 + (P[1] - ANK[1]) ** 2)
    # rounded rectangle in (r, z) space, rolled twice
    def ring(z0, z1, r0, r1, rr):
        cr, hr = (r0 + r1) / 2, (r1 - r0) / 2
        cz, hz = (z0 + z1) / 2, (z1 - z0) / 2
        qx = np.abs(r - cr) - hr + rr; qz = np.abs(P[2] - cz) - hz + rr
        return np.minimum(np.maximum(qx, qz), 0) + np.sqrt(np.maximum(qx, 0) ** 2 + np.maximum(qz, 0) ** 2) - rr
    a = ring(0.94, 1.045, 0.19, 0.285, 0.046)
    b = ring(1.02, 1.14, 0.19, 0.278, 0.044)
    return np.minimum(a, b)
sdf_mesh('cuff', cuff_sdf, (-0.33, -0.62, 0.9), (0.33, 0.04, 1.17), S, 'denim', shared, tris=1800)
bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.235, depth=0.04, location=(ANK[0], ANK[1], 1.11))
ci = bpy.context.active_object; ci.name = 'cuff_in'; ci.data.materials.append(MATS['denim_in']); ci.parent = shared

# footprint (2D distance field of the mitten at z=0.06) for soles
FP_STEP = 0.005
fx = np.arange(-0.7, 0.7, FP_STEP, dtype=np.float32); fy = np.arange(-0.9, 1.0, FP_STEP, dtype=np.float32)
FX, FY = np.meshgrid(fx, fy, indexing='ij')
FP = mitten_sdf((FX, FY, np.full_like(FX, 0.06)))
FPT = foot_sdf((FX, FY, np.full_like(FX, 0.06)), toes_inflate=0.012)   # with toes (for sandals)

def footprint(field):
    def f(x, y):
        i = np.clip((x - fx[0]) / FP_STEP, 0, len(fx) - 1.001); j = np.clip((y - fy[0]) / FP_STEP, 0, len(fy) - 1.001)
        i0 = i.astype(np.int32); j0 = j.astype(np.int32); di = i - i0; dj = j - j0
        a = field[i0, j0] * (1 - di) + field[i0 + 1, j0] * di
        b = field[i0, j0 + 1] * (1 - di) + field[i0 + 1, j0 + 1] * di
        return a * (1 - dj) + b * dj
    return f
fp_m = footprint(FP); fp_t = footprint(FPT)

def sole(P, z0, z1, grow, r, fp=None):
    return extrude((fp or fp_m)(P[0], P[1]) - grow, P[2], z0, z1, r)

SOLE_B = lambda g: ((-0.62, -0.82, -0.01), (0.62, 0.95, 0.3))

# ------------------------------------------------------------------ sock
print('sock')
g = empty('gear_sock', lift=0.0)
def sock_sdf(P):
    d = foot_sdf(P, toe_k=0.07, toes_inflate=0.01) - 0.024
    # ribbed top
    ang = np.arctan2(P[1] - ANK[1], P[0] - ANK[0])
    rib = 0.006 * np.sin(ang * 22) * np.clip((P[2] - 0.72) / 0.05, 0, 1)
    d = d - rib
    return smax(d, P[2] - 1.0, 0.02)
sdf_mesh('sock', sock_sdf, (-0.5, -0.72, -0.03), (0.5, 0.8, 1.03), S, 'sock_wool', g, tris=6000)

# ------------------------------------------------------------------ sandal (flip-flop, chunky)
print('sandal')
SL = 0.075
g = empty('gear_sandal', lift=SL)
sdf_mesh('sandal_sole', lambda P: sole(P, 0.0, SL - 0.018, 0.055, 0.03, fp_t),
         (-0.6, -0.8, -0.01), (0.6, 0.85, 0.08), S, 'sandal_sole', g, tris=2000, normals=True)
sdf_mesh('sandal_bed', lambda P: sole(P, SL - 0.03, SL, 0.04, 0.012, fp_t),
         (-0.6, -0.8, 0.03), (0.6, 0.85, 0.09), S * 0.8, 'sandal_bed', g, tris=1400, normals=True)
A = (-0.16, 0.40)                       # thong point between big toe and 2nd toe
def strap_sdf(P):
    Q = lift(P, SL)
    F = foot_sdf(Q)
    shell = np.abs(F - 0.018) - 0.017
    w = np.minimum(seg2(P[0], P[1], A, (-0.43, 0.0)), seg2(P[0], P[1], A, (0.43, -0.02)))
    band = w - 0.055
    d = smax(shell, band, 0.015)
    d = smax(d, SL + 0.005 - P[2], 0.01)
    post = capsule(P, (A[0] + 0.01, A[1] + 0.03, SL), (A[0], A[1], SL + 0.17), 0.026)
    knot = ellipsoid(P, V(A[0], A[1] - 0.01, SL + 0.2), V(0.06, 0.05, 0.045))
    return smin(smin(d, post, 0.02), knot, 0.03)
sdf_mesh('sandal_strap', strap_sdf, (-0.55, -0.15, SL - 0.01), (0.55, 0.55, 0.45), S * 0.8, 'sandal_strap', g, tris=2400)
# little plastic flower on the knot
FL = V(A[0] - 0.005, A[1] - 0.02, SL + 0.245)
def flower(P):
    d = None
    for k in range(5):
        a = k * 2 * math.pi / 5 + 0.3
        c = FL + V(math.cos(a) * 0.045, math.sin(a) * 0.045, 0)
        e = ellipsoid(P, c, V(0.038, 0.038, 0.016))
        d = e if d is None else smin(d, e, 0.01)
    return d
sdf_mesh('sandal_flower', flower, tuple(FL - 0.12), tuple(FL + 0.12), 0.004, 'flower', g, tris=700)
sdf_mesh('sandal_flower_mid', lambda P: ellipsoid(P, FL + V(0, 0, 0.012), V(0.026, 0.026, 0.02)),
         tuple(FL - 0.06), tuple(FL + 0.06), 0.004, 'flower_mid', g, tris=160)

# ------------------------------------------------------------------ helpers for closed shoes
def upper_base(L, t, cut_z, cut_slope=0.12):
    def f(P):
        Q = lift(P, L)
        d = mitten_sdf(Q) - t
        zc = cut_z + L - cut_slope * (P[1] - ANK[1])
        d = smax(d, P[2] - zc, 0.02)
        return smax(d, L * 0.6 - P[2], 0.0)
    return f

def collar(L, cut_z, R, r, cut_slope=0.12, sx=1.0, sy=1.12):
    def f(P):
        zc = cut_z + L - cut_slope * (P[1] - ANK[1])
        x, y = P[0] - ANK[0], (P[1] - ANK[1])
        q = np.sqrt((x / sx) ** 2 + (y / sy) ** 2) - R
        return np.sqrt(q * q + (P[2] - zc) ** 2) - r
    return f

def laces(name, shoe, L, ys, half_w, mat_, parent, r=0.017, bow=True, hooks=None):
    """Criss-cross laces over the vamp: hook points are found on the shoe surface."""
    pts = []
    for y in ys:
        row = []
        for sgn in (-1, 1):
            top = V(sgn * half_w, y, 1.6)
            p = hit(shoe, top, (0, 0, -1))
            n = grad(shoe, p)
            row.append(p + n * 0.008)
        pts.append(row)
    def f(P):
        d = None
        for i in range(len(pts) - 1):
            for a, b in ((pts[i][0], pts[i + 1][1]), (pts[i][1], pts[i + 1][0])):
                c = capsule(P, a, b, r)
                d = c if d is None else np.minimum(d, c)
        if bow:
            a, b = pts[-1]
            m = (a + b) / 2 + V(0, 0, 0.02)
            for sgn in (-1, 1):
                loop = ellipsoid(P, m + V(sgn * 0.075, -0.02, 0.02), V(0.07, 0.035, 0.03), yaw=sgn * 0.35)
                hole = ellipsoid(P, m + V(sgn * 0.08, -0.02, 0.02), V(0.042, 0.06, 0.012), yaw=sgn * 0.35)
                d = np.minimum(d, smax(loop, -hole, 0.005))
                d = np.minimum(d, capsule(P, m, m + V(sgn * 0.06, 0.11, -0.05), r * 0.9))
            d = smin(d, ellipsoid(P, m + V(0, 0, 0.01), V(0.03, 0.03, 0.028)), 0.01)
        return d
    allp = np.array([p for row in pts for p in row])
    lo = allp.min(0) - 0.2; hi = allp.max(0) + 0.2
    sdf_mesh(name, f, tuple(lo), tuple(hi), 0.0045, mat_, parent, tris=1800)
    if hooks:
        def h(P):
            d = None
            for row in pts:
                for p in row:
                    e = ellipsoid(P, p, V(0.024, 0.024, 0.024)) ; d = e if d is None else np.minimum(d, e)
            return d
        sdf_mesh(name + '_hooks', h, tuple(lo), tuple(hi), 0.004, hooks, parent, tris=500)
    return pts

def shell_on(base, region, thick, k=0.012):
    return lambda P: smax(base(P) - thick, region(P), k)

def lugs(P, depth=0.035):
    """Chevron lug grooves cut into the bottom of a sole."""
    u = P[1] + 0.55 * np.abs(P[0])
    g = np.abs(np.mod(u, 0.13) - 0.065) - 0.022
    g2 = np.abs(P[0]) - 0.012          # centre channel
    groove = smax(np.minimum(g, g2), P[2] - depth, 0.006)
    return groove

# ------------------------------------------------------------------ sneaker
print('sneaker')
L = 0.11
g = empty('gear_sneaker', lift=L)
up = upper_base(L, 0.035, 0.5)
sdf_mesh('sneaker_upper', up, (-0.55, -0.78, 0.04), (0.55, 0.85, 0.85), S, 'sneaker_white', g, tris=5000)
sdf_mesh('sneaker_sole', lambda P: sole(P, 0.0, 0.05, 0.065, 0.025),
         (-0.62, -0.85, -0.01), (0.62, 0.92, 0.07), S, 'rubber_blue', g, tris=2000, normals=True)
sdf_mesh('sneaker_mid', lambda P: sole(P, 0.04, L + 0.045, 0.058, 0.035),
         (-0.62, -0.85, 0.02), (0.62, 0.92, 0.18), S, 'sneaker_white', g, tris=2200, normals=True)
# red wave band on both sides, blue toe cap and heel counter
def side_wave(P):
    zc = L + 0.17 + 0.045 * np.sin(P[1] * 7.0 + 0.8)
    band = np.abs(P[2] - zc) - 0.04
    side = 0.12 - np.abs(P[0] - 0.0)        # only the sides
    return smax(smax(band, side, 0.02), P[1] - 0.38, 0.03)
sdf_mesh('sneaker_wave', shell_on(up, side_wave, 0.01), (-0.56, -0.8, 0.1), (0.56, 0.6, 0.55), S * 0.8, 'sneaker_red', g, tris=1300)
toecap = lambda P: smax(0.46 - P[1], P[2] - (L + 0.2), 0.04)
sdf_mesh('sneaker_toe', shell_on(up, toecap, 0.009), (-0.56, 0.3, 0.05), (0.56, 0.9, 0.45), S * 0.8, 'sneaker_blue', g, tris=1200)
heelc = lambda P: smax(P[1] + 0.47, P[2] - (L + 0.36) - 0.25 * (P[1] + 0.6), 0.04)
sdf_mesh('sneaker_heel', shell_on(up, heelc, 0.01), (-0.5, -0.85, 0.05), (0.5, -0.3, 0.8), S * 0.8, 'sneaker_blue', g, tris=1200)
sdf_mesh('sneaker_collar', collar(L, 0.5, ANK_R + 0.03, 0.05), (-0.4, -0.65, 0.4), (0.4, 0.1, 0.8), S, 'sneaker_red', g, tris=1300)
tongue = lambda P: ellipsoid(P, V(0.0, -0.02, L + 0.5), V(0.17, 0.065, 0.18), pitch=-0.45)
sdf_mesh('sneaker_tongue', tongue, (-0.25, -0.25, 0.4), (0.25, 0.15, 0.95), S * 0.8, 'sneaker_blue', g, tris=900)
laces('sneaker_laces', up, L, [0.26, 0.17, 0.08, 0.0], 0.13, 'sneaker_red', g, r=0.019)

# ------------------------------------------------------------------ boots (hiking, steel, gold)
def boot(id_, L, upper_mat, sole_mat, collar_mat, lace_mat, hook_mat, thick=0.045, cut=0.76, lugged=True):
    print(id_)
    g = empty('gear_' + id_, lift=L)
    up = upper_base(L, thick, cut, cut_slope=0.1)
    sdf_mesh(id_ + '_upper', up, (-0.56, -0.8, 0.04), (0.56, 0.86, cut + L + 0.12), S, upper_mat, g, tris=5200)
    def s(P):
        d = sole(P, 0.0, L + 0.03, 0.07, 0.035)
        return smax(d, -lugs(P), 0.006) if lugged else d
    sdf_mesh(id_ + '_sole', s, (-0.64, -0.88, -0.01), (0.64, 0.95, L + 0.06), S, sole_mat, g, tris=3000, normals=True)
    sdf_mesh(id_ + '_collar', collar(L, cut, ANK_R + thick * 0.7, 0.062, cut_slope=0.1),
             (-0.4, -0.68, cut + L - 0.15), (0.4, 0.12, cut + L + 0.15), S, collar_mat, g, tris=1300)
    return g, up

L = 0.12
g, bup = boot('boot', L, 'leather_brown', 'rubber_dark', 'suede_orange', 'lace_red', 'metal')
toe_b = lambda P: smax(0.4 - P[1], P[2] - (L + 0.17), 0.05)
sdf_mesh('boot_toe', shell_on(bup, toe_b, 0.01), (-0.56, 0.25, 0.05), (0.56, 0.9, 0.45), S * 0.8, 'suede_orange', g, tris=1500)
tongue_b = lambda P: ellipsoid(P, V(0.0, -0.1, L + 0.78), V(0.15, 0.06, 0.13), pitch=-0.3)
sdf_mesh('boot_tongue', tongue_b, (-0.25, -0.3, 0.6), (0.25, 0.15, 1.1), S * 0.8, 'suede_orange', g, tris=900)
laces('boot_laces', bup, L, [0.28, 0.17, 0.06, -0.04], 0.14, 'lace_red', g, r=0.02, hooks='metal')

g, sup = boot('steel', L, 'leather_ochre', 'rubber_black', 'leather_brown', 'lace_red', 'metal')
cap = lambda P: smax(0.3 - P[1], L + 0.035 - P[2], 0.03)
sdf_mesh('steel_cap', shell_on(sup, cap, 0.022, k=0.02), (-0.58, 0.15, 0.05), (0.58, 0.92, 0.55), S * 0.8, 'steel', g, tris=2200)
tongue_s = lambda P: ellipsoid(P, V(0.0, -0.1, L + 0.78), V(0.15, 0.06, 0.13), pitch=-0.3)
sdf_mesh('steel_tongue', tongue_s, (-0.25, -0.3, 0.6), (0.25, 0.15, 1.1), S * 0.8, 'leather_brown', g, tris=900)
laces('steel_laces', sup, L, [0.22, 0.11, 0.0, -0.08], 0.14, 'lace_red', g, r=0.019, hooks='metal')

L = 0.11
g, gup = boot('gold', L, 'gold', 'gold_dark', 'gold_dark', None, None, thick=0.04, cut=0.72, lugged=False)
# a big heart-cut gem on the front of the ankle and little wings on both sides
front = hit(gup, (0.0, 0.4, L + 0.6), (0, -1, -0.15))
nrm = grad(gup, front)
GEM = front + nrm * 0.01
sdf_mesh('gold_setting', lambda P: smax(np.abs(np.sqrt((P[0] - GEM[0]) ** 2 + (P[2] - GEM[2]) ** 2) - 0.085) - 0.02, np.abs(P[1] - GEM[1]) - 0.03, 0.01),
         tuple(GEM - 0.15), tuple(GEM + 0.15), 0.004, 'gold_dark', g, tris=900)
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.09, location=tuple(GEM + nrm * 0.02))
gem = bpy.context.active_object; gem.name = 'gold_gem'; gem.scale = (1, 0.6, 1)
gem.data.materials.append(MATS['gem']); gem.parent = g
def wings(P):
    """Little feathered wings on both sides of the ankle, fanned backward and up."""
    d = None
    for sgn in (-1, 1):
        base = V(sgn * 0.27, ANK[1] - 0.02, L + 0.62)
        for k, (ang, ln, rr) in enumerate([(0.1, 0.46, 0.065), (0.5, 0.42, 0.06), (0.9, 0.35, 0.055), (1.25, 0.26, 0.05)]):
            dirv = V(sgn * 0.85, -math.cos(ang) * 0.8, math.sin(ang)); dirv /= np.linalg.norm(dirv)
            mid = base + dirv * (ln * 0.55)
            # flattened ellipsoid feathers (thin across x), slightly overlapping
            yaw = math.atan2(dirv[0], dirv[1])
            e = ellipsoid(P, mid, V(0.024, ln * 0.55, rr), yaw=-yaw, pitch=-math.atan2(dirv[2], math.hypot(dirv[0], dirv[1])))
            d = e if d is None else smin(d, e, 0.01)
    return d
sdf_mesh('gold_wings', wings, (-0.85, -0.95, 0.45), (0.85, 0.15, 1.3), 0.0045, 'feather', g, tris=1800)

# ------------------------------------------------------------------ export
os.makedirs(os.path.dirname(OUT), exist_ok=True)
for ob in bpy.data.objects: ob.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_apply=True, export_extras=True,
                          export_texcoords=False, export_normals=True, export_materials='EXPORT',
                          export_yup=True, export_animations=False)
tris = sum(ntris(o) for o in bpy.data.objects if o.type == 'MESH')
print(f'wrote {OUT}  {os.path.getsize(OUT) / 1024:.0f} KB, {tris} tris')
