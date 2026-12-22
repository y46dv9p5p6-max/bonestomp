# Bonestomp: the giant cartoon foot v2 (vinyl-toy look) and its seven gears, modelled from scratch.
# Run:  /home/user/bpyenv/bin/python blender/foot2.py [--fast] [--only=bare,sock,...]
#   -> assets/blender/foot2.glb   (then: python3 tools/glb2js.py assets/blender/foot2.glb)
#
# Blender coordinates (Z up): toes toward +Y, heel toward -Y, big toe on -X (a right foot), sole at z=0.
# The glTF exporter turns that into three.js Y-up with the toes toward -Z.
#
# Scene graph in the GLB:
#   shared      foot (bare skin up to the leg cut), nails, shin (ankle + shin only: worn above shoes),
#               anklesock (a short sock above closed shoes; material swapped per gear in foot.js)
#   gear_<id>   footwear pieces; custom property "lift" = how far the sole raises the foot
#   custom property "toes" on shared (JSON): per toe pivot + direction, used by foot.js to animate toes
import sys, os, math, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from foot2_lib import *

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'blender', 'foot2.glb')
ONLY = next((a.split('=', 1)[1].split(',') for a in sys.argv if a.startswith('--only=')), None)
want = lambda k: ONLY is None or k in ONLY

reset()
S = 0.0058                       # base voxel size

# ================================================================== the foot
ANK = V(0.0, -0.30)               # shin axis (x, y)
SHIN_RX, SHIN_RY = 0.200, 0.218   # shin cross-section (foot.js builds the leg with exactly this ellipse)
LEG_Z0 = 1.05                     # the leg built in foot.js starts here (its rim sits on the shin)
TOP = 1.2                         # the Blender shin ends here, tucked inside the leg

# toes: tip bulb centre, bulb radii, base point (in the ball), base radius, yaw.  Plump beans that touch
# their neighbours (a soft crease between them); the big toe is a little apart.
TOES = [
    dict(tip=V(-0.245, 0.515, 0.128), r=V(0.145, 0.152, 0.128), base=V(-0.228, 0.300, 0.150), rb=0.140, yaw=0.04),
    dict(tip=V(-0.018, 0.538, 0.100), r=V(0.089, 0.096, 0.100), base=V(-0.026, 0.330, 0.130), rb=0.090, yaw=0.0),
    dict(tip=V(0.140, 0.506, 0.094), r=V(0.083, 0.090, 0.094), base=V(0.120, 0.305, 0.124), rb=0.084, yaw=-0.1),
    dict(tip=V(0.285, 0.448, 0.087), r=V(0.076, 0.083, 0.087), base=V(0.250, 0.265, 0.116), rb=0.077, yaw=-0.22),
    dict(tip=V(0.410, 0.366, 0.078), r=V(0.067, 0.074, 0.078), base=V(0.355, 0.200, 0.106), rb=0.068, yaw=-0.38),
]

def toe_sdf(P, i, inflate=0.0):
    t = TOES[i]
    bulb = ellipsoid(P, t['tip'], t['r'] + inflate, yaw=t['yaw'], pitch=0.12)
    # proximal phalanx: a round cone from the ball to the bulb, slightly narrower (the waist reads as a knuckle)
    d = t['tip'] - t['base']
    knuck = t['base'] + d * 0.6 + V(0, 0, 0.012)
    prox = capsule(P, t['base'], knuck, t['rb'] + inflate, t['r'][0] * 0.9 + inflate)
    return smin(bulb, prox, 0.04)

def toes_sdf(P, inflate=0.0, k=0.012):
    d = toe_sdf(P, 0, inflate)
    for i in range(1, 5): d = smin(d, toe_sdf(P, i, inflate), k)
    return d

def shin_sdf(P):
    # an exact elliptic cylinder up to LEG_Z0, then tucked slightly inward (hidden inside the leg)
    k = 1.0 - 0.07 * np.clip((P[2] - LEG_Z0 - 0.03) / 0.06, 0, 1)
    return ellcyl(P, ANK, SHIN_RX * k, SHIN_RY * k)

def body_sdf(P, detail=True):
    heel = ellipsoid(P, V(0.01, -0.37, 0.215), V(0.25, 0.262, 0.235))
    mid = ellipsoid(P, V(0.04, -0.05, 0.19), V(0.31, 0.42, 0.20), pitch=-0.2)
    ball = ellipsoid(P, V(0.05, 0.225, 0.14), V(0.43, 0.20, 0.15), yaw=-0.2)
    shin = smax(shin_sdf(P), 0.30 - P[2], 0.15)
    d = smin(heel, mid, 0.16)
    d = smin(d, ball, 0.14)
    d = smin(d, shin, 0.2)
    if not detail: return d
    # ankle bones: very soft bumps (the inner one higher and further forward)
    d = smin(d, ellipsoid(P, V(-0.17, -0.27, 0.48), V(0.04, 0.06, 0.05)), 0.08)
    d = smin(d, ellipsoid(P, V(0.16, -0.34, 0.44), V(0.025, 0.045, 0.04)), 0.08)
    # the arch on the inner side
    d = smax(d, -ellipsoid(P, V(-0.41, -0.02, -0.03), V(0.19, 0.30, 0.12)), 0.08)
    return d

def foot_sdf(P, toe_inflate=0.0, toe_k=0.06):
    d = smin(body_sdf(P), toes_sdf(P, toe_inflate), toe_k)
    return smax(d, -P[2], 0.05)           # flat, softly rounded sole at z=0

def foot_cut(P): return smax(foot_sdf(P), P[2] - TOP, 0.0)

def mitten_sdf(P, toes=True):
    """Foot with the toes swallowed by a plump toe box: base shape for the closed shoes."""
    box = ellipsoid(P, V(-0.01, 0.43, 0.135), V(0.43, 0.26, 0.15), yaw=-0.12)
    d = smin(body_sdf(P, toes), box, 0.08)
    if toes: d = smin(d, toes_sdf(P, 0.01), 0.05)
    else: d = smin(d, ellipsoid(P, V(-0.03, 0.45, 0.13), V(0.42, 0.25, 0.135), yaw=-0.14), 0.06)
    return smax(d, -P[2], 0.045)

# ------------------------------------------------------------------ colour helpers
def blob(co, c, r):
    q = ((co - c) / r) ** 2
    return np.exp(-q.sum(1) * 1.6)

SKIN_BLUSH = np.array([1.0, 0.70, 0.66], np.float32)   # multiplier towards rosy (linear)

def skin_tint(co, n):
    w = np.zeros(len(co), np.float32)
    for t in TOES:
        front = t['tip'] + V(0, t['r'][1] * 0.35, 0)
        w = np.maximum(w, blob(co, front, t['r'] * 1.25) * 0.85)
        kn = t['base'] + (t['tip'] - t['base']) * 0.6 + V(0, 0, t['r'][2])
        w = np.maximum(w, blob(co, kn, V(0.06, 0.05, 0.05)) * 0.35)
    w = np.maximum(w, blob(co, V(0.01, -0.58, 0.08), V(0.25, 0.16, 0.16)) * 0.75)      # heel
    w = np.maximum(w, blob(co, V(0.02, 0.27, 0.0), V(0.42, 0.17, 0.12)) * 0.6)          # ball
    w = np.maximum(w, blob(co, V(-0.19, -0.27, 0.47), V(0.08, 0.08, 0.08)) * 0.35)      # ankle bones
    w = np.maximum(w, blob(co, V(0.19, -0.33, 0.43), V(0.08, 0.08, 0.08)) * 0.35)
    w = np.clip(w, 0, 1)[:, None]
    return 1 - w * (1 - SKIN_BLUSH)

# ------------------------------------------------------------------ nails
def nail_spot(i):
    t = TOES[i]
    yaw = t['yaw']
    # on the bulb's top-front: local frame point, rotated by yaw
    a = math.radians(40)
    lx, ly, lz = 0.0, t['r'][1] * math.sin(a) * 0.9, t['r'][2] * math.cos(a) * 0.9
    cy, sy = math.cos(yaw), math.sin(yaw)
    p = t['tip'] + V(cy * lx - sy * ly, sy * lx + cy * ly, lz)
    p = hit(lambda P: toe_sdf(P, i), p + V(0, 0, 0.2), (0, 0, -1))
    n = grad1(lambda P: toe_sdf(P, i), p)
    return p, n

NAILS = [nail_spot(i) for i in range(5)]

def nail_region(P, i, grow=0.0):
    """Rounded nail outline: an elliptic prism along the nail normal."""
    t = TOES[i]; p, n = NAILS[i]
    w = t['r'][0] * (0.58 if i == 0 else 0.52) + grow
    l = t['r'][1] * 0.55 + grow
    # local axes: u across the toe, v along the toe (projected on the nail plane)
    fwd = np.array([-math.sin(t['yaw']), math.cos(t['yaw']), 0.0]); fwd = fwd - n * (fwd @ n); fwd /= np.linalg.norm(fwd)
    side = np.cross(fwd, n)
    x, y, z = P[0] - p[0], P[1] - p[1], P[2] - p[2]
    u = x * side[0] + y * side[1] + z * side[2]
    v = x * fwd[0] + y * fwd[1] + z * fwd[2] - l * 0.15
    # squarer at the free edge (front), round at the cuticle (back)
    vv = np.where(v > 0, v / (l * 1.0), v / (l * 0.9))
    e = (np.abs(u / w) ** 2.6 + np.abs(vv) ** 2.6) ** (1 / 2.6)
    return (e - 1) * min(w, l)

def nails_sdf(P, idx):
    d = None
    for i in idx:
        shell = toe_sdf(P, i) - 0.008
        nd = smax(shell, nail_region(P, i), 0.008)
        d = nd if d is None else np.minimum(d, nd)
    return d

def nail_tint(co, n):
    # paler free edge at the front of each nail, rosier near the cuticle
    out = np.ones((len(co), 3), np.float32) * np.array([1.0, 0.80, 0.80], np.float32)
    for i, t in enumerate(TOES):
        p, nn = NAILS[i]
        fwd = np.array([-math.sin(t['yaw']), math.cos(t['yaw']), 0.0])
        v = (co - p) @ fwd
        near = np.linalg.norm(co - p, axis=1) < t['r'][0] * 1.2
        edge = np.clip((v / (t['r'][1] * 0.6) - 0.35) / 0.25, 0, 1)
        out[near] = out[near] * (1 - edge[near, None]) + np.array([1.0, 0.97, 0.93], np.float32) * edge[near, None]
    return out

# ================================================================== build
shared = empty('shared')
toe_meta = []
for t in TOES:
    d = t['tip'] - t['base']
    toe_meta.append(dict(base=[float(t['base'][0]), float(t['base'][1]), float(t['base'][2])],
                         tip=[float(t['tip'][0]), float(t['tip'][1]), float(t['tip'][2])],
                         r=float(t['r'][0])))
shared['toes'] = json.dumps(toe_meta)
shared['leg'] = json.dumps(dict(ank=[float(ANK[0]), float(ANK[1])], rx=SHIN_RX, ry=SHIN_RY, z0=LEG_Z0, top=TOP))

material('skin', '#ffb48e', 0.5)
material('nail', '#ffe2dc', 0.2)

if want('bare'):
    print('foot')
    FB = ((-0.46, -0.66, -0.02), (0.48, 0.74, TOP + 0.02))
    mesh_from_field('foot', foot_cut, *FB, S, 'skin', shared, faces=7000, tint=skin_tint, ao=1.0)
    mesh_from_field('nails', lambda P: nails_sdf(P, range(5)), (-0.42, 0.3, 0.04), (0.48, 0.72, 0.3), 0.003,
                    'nail', shared, faces=1200, tint=nail_tint, ao=0.0, quad=False)

if want('shin'):
    print('shin')
    shin_f = lambda P: smax(foot_cut(P) - 0.0, 0.42 - P[2], 0.0)
    mesh_from_field('shin', shin_f, (-0.3, -0.56, 0.38), (0.3, 0.0, TOP + 0.02), S * 1.2, 'skin', shared, faces=1400,
                    tint=skin_tint, ao=0.6)

# ================================================================== footwear helpers
def plane_field(sdf, z, step=0.005, box=((-0.75, 0.75), (-0.95, 1.0))):
    """2D distance field of a 3D field's slice at height z, as a smooth (cubic spline) lookup."""
    from scipy.ndimage import map_coordinates, gaussian_filter
    fx = np.arange(box[0][0], box[0][1], step, dtype=np.float32); fy = np.arange(box[1][0], box[1][1], step, dtype=np.float32)
    FX, FY = np.meshgrid(fx, fy, indexing='ij')
    F = gaussian_filter(sdf((FX, FY, np.full_like(FX, z))).astype(np.float64), 1.2)
    def f(x, y):
        shp = np.shape(x)
        i = (np.ravel(x) - fx[0]) / step; j = (np.ravel(y) - fy[0]) / step
        return map_coordinates(F, [i, j], order=3, mode='nearest').astype(np.float32).reshape(shp)
    return f

FP = plane_field(lambda P: mitten_sdf(P, toes=False), 0.06)

def sole(P, z0, z1, grow, r, fp=FP):
    return extrude(fp(P[0], P[1]) - grow, P[2], z0, z1, r)

def cut_z(P, L, cz, slope):
    return cz + L - slope * (P[1] - ANK[1])

def upper_base(L, t, cz, slope=0.12, toes=False):
    def f(P):
        d = mitten_sdf(lift(P, L), toes) - t
        d = smax(d, P[2] - cut_z(P, L, cz, slope), 0.025)
        return smax(d, L * 0.5 - P[2], 0.0)
    return f

def collar(L, cz, R, r, slope=0.12, sx=1.0, sy=1.1):
    def f(P):
        zc = cut_z(P, L, cz, slope)
        x, y = P[0] - ANK[0], P[1] - ANK[1]
        q = np.sqrt((x / sx) ** 2 + (y / sy) ** 2) - R
        return np.sqrt(q * q + (P[2] - zc) ** 2) - r
    return f

def shell_on(base, region, thick, k=0.012):
    return lambda P: smax(base(P) - thick, region(P), k)

def lugs(P, depth=0.035):
    u = P[1] + 0.55 * np.abs(P[0])
    g = np.abs(np.mod(u, 0.14) - 0.07) - 0.024
    g2 = np.abs(P[0]) - 0.014
    return smax(np.minimum(g, g2), P[2] - depth, 0.008)

def lace_points(shoe, ys, half_w, off=0.01):
    pts = []
    for y in ys:
        row = []
        for sgn in (-1, 1):
            p = hit(shoe, V(sgn * half_w, y, 1.8), (0, 0, -1))
            row.append(p + grad1(shoe, p) * off)
        pts.append(row)
    return pts

def laces_sdf(pts, r, bow=True):
    def f(P):
        d = None
        for i in range(len(pts) - 1):
            for a, b in ((pts[i][0], pts[i + 1][1]), (pts[i][1], pts[i + 1][0])):
                c = capsule(P, a, b, r)
                d = c if d is None else np.minimum(d, c)
        # the straight bar across the first row
        d = np.minimum(d, capsule(P, pts[0][0], pts[0][1], r))
        if bow:
            a, b = pts[-1]
            m = (a + b) / 2 + V(0, -0.01, 0.025)
            for sgn in (-1, 1):
                loop = ellipsoid(P, m + V(sgn * 0.08, -0.025, 0.02), V(0.075, 0.04, 0.032), yaw=sgn * 0.4, roll=sgn * 0.3)
                hole = ellipsoid(P, m + V(sgn * 0.085, -0.025, 0.02), V(0.045, 0.018, 0.06), yaw=sgn * 0.4, roll=sgn * 0.3)
                d = np.minimum(d, smax(loop, -hole, 0.006))
                d = np.minimum(d, capsule(P, m, m + V(sgn * 0.05, -0.1, -0.06), r * 0.9, r * 0.8))
            d = smin(d, ellipsoid(P, m + V(0, 0, 0.01), V(0.032, 0.03, 0.03)), 0.01)
        return d
    return f

def bbox_of(pts, pad=0.18):
    a = np.array([p for row in pts for p in row])
    return tuple(a.min(0) - pad), tuple(a.max(0) + pad)

def hooks_sdf(pts, r=0.022):
    def f(P):
        d = None
        for row in pts:
            for p in row:
                e = ellipsoid(P, p, V(r, r, r * 0.8)); d = e if d is None else np.minimum(d, e)
        return d
    return f

def tint_flat(c):
    c = np.array([srgb2lin(x) for x in hexc(c)], np.float32)
    return lambda co, n: np.tile(c, (len(co), 1))

# materials (colour/roughness/metal live in the GLB; foot.js picks the shading model from the name prefix)
for name, col, rough, metal in [
    ('knit_sock', '#fff3df', 0.9, 0), ('knit_sneaker', '#ffffff', 0.9, 0),
    ('rubber_flip', '#21b8c4', 0.75, 0), ('rubber_fliptop', '#ffd447', 0.75, 0), ('gloss_strap', '#ff4f9a', 0.3, 0),
    ('gloss_petal', '#ffffff', 0.3, 0), ('gloss_center', '#ffcc2a', 0.3, 0),
    ('rubber_navy', '#27408b', 0.75, 0), ('rubber_white', '#f6f4ee', 0.75, 0), ('leather_white', '#fbfaf7', 0.45, 0),
    ('leather_red', '#ee3a3a', 0.4, 0), ('leather_blue', '#2f6fe0', 0.4, 0), ('fabric_red', '#e8383d', 0.85, 0),
    ('fabric_white', '#f7f5f0', 0.85, 0), ('fabric_bluelace', '#2f6fe0', 0.75, 0), ('gloss_badge', '#ffcc2a', 0.3, 0),
    ('leather_brown', '#a0602e', 0.5, 0), ('leather_darkbrown', '#6e3d1e', 0.5, 0), ('suede_tan', '#e3a35a', 0.9, 0),
    ('rubber_dark', '#3a2e2a', 0.8, 0), ('fabric_redlace', '#d8342a', 0.75, 0), ('metal_brass', '#e4b04a', 0.25, 1),
    ('leather_charcoal', '#3d4250', 0.45, 0), ('metal_steel', '#dfe4ea', 0.14, 1), ('rubber_black', '#26262c', 0.8, 0),
    ('gloss_hazard', '#ffc61a', 0.35, 0), ('fabric_yellow', '#ffc61a', 0.75, 0),
    ('metal_gold', '#ffc83d', 0.16, 1), ('metal_golddark', '#e9a21c', 0.24, 1), ('gem_ruby', '#ff2f6d', 0.05, 0),
    ('feather_white', '#ffffff', 0.6, 0),
]:
    material(name, col, rough, metal)

# ------------------------------------------------------------------ short sock worn under closed shoes
if want('anklesock'):
    print('anklesock')
    def anklesock(P):
        d = foot_cut(P) - 0.014
        ang = np.arctan2(P[1] - ANK[1], P[0] - ANK[0])
        d = d - 0.004 * np.sin(ang * 26) * np.clip((P[2] - 0.86) / 0.03, 0, 1)      # ribbed top
        d = smax(d, P[2] - 0.98, 0.02)
        return smax(d, 0.42 - P[2], 0.0)
    mesh_from_field('anklesock', anklesock, (-0.32, -0.58, 0.38), (0.32, 0.02, 1.02), S, 'knit_sneaker', shared, faces=1500, ao=0.5)

# ------------------------------------------------------------------ sock
if want('sock'):
    print('sock')
    g = empty('gear_sock', lift=0.0)
    def sock_sdf(P):
        d = smin(body_sdf(P), toes_sdf(P, 0.012, k=0.05), 0.09)
        d = smax(d, -P[2], 0.05) - 0.022
        ang = np.arctan2(P[1] - ANK[1], P[0] - ANK[0])
        rib = 0.006 * np.sin(ang * 30) * np.clip((P[2] - 0.8) / 0.04, 0, 1)
        d = d - rib - 0.008 * np.clip((P[2] - 0.84) / 0.06, 0, 1)                      # a softly flared cuff
        return smax(d, P[2] - 0.95, 0.025)
    mesh_from_field('sock', sock_sdf, (-0.5, -0.7, -0.03), (0.52, 0.76, 0.98), S, 'knit_sock', g, faces=5000, ao=0.8)

# ------------------------------------------------------------------ sandal (chunky flip-flop)
if want('sandal'):
    print('sandal')
    SL = 0.085
    g = empty('gear_sandal', lift=SL)
    def flip_outline(x, y):
        heel = (np.sqrt((x / 0.31) ** 2 + ((y + 0.36) / 0.33) ** 2) - 1) * 0.31
        xr, yr = rot_xy(x - 0.03, y - 0.3, -0.12)
        front = (np.sqrt((xr / 0.5) ** 2 + (yr / 0.43) ** 2) - 1) * 0.43
        return smin(heel, front, 0.25)
    mesh_from_field('sandal_sole', lambda P: extrude(flip_outline(P[0], P[1]), P[2], 0.0, SL - 0.035, 0.022),
                    (-0.62, -0.78, -0.01), (0.66, 0.8, 0.07), S, 'rubber_flip', g, faces=1600, ao=0.5)
    mesh_from_field('sandal_bed', lambda P: extrude(flip_outline(P[0], P[1]) + 0.006, P[2], SL - 0.045, SL, 0.02),
                    (-0.62, -0.78, 0.02), (0.66, 0.8, SL + 0.02), S, 'rubber_fliptop', g, faces=1600, ao=0.7)
    A = V(-0.112, 0.37)                       # the toe post, between the big toe and the 2nd toe
    TOPA = hit(lambda P: foot_sdf(lift(P, SL)), V(A[0], A[1] - 0.05, 1.0), (0, 0, -1))
    def strap(P):
        Q = lift(P, SL)
        F = foot_sdf(Q)
        shell = np.abs(F - 0.02) - 0.019
        w = np.minimum(seg2(P[0], P[1], A, (-0.40, 0.0)), seg2(P[0], P[1], A, (0.44, -0.03)))
        d = smax(shell, w - 0.06, 0.02)
        d = smax(d, SL + 0.005 - P[2], 0.01)
        post = capsule(P, (A[0], A[1], SL), (A[0], A[1] - 0.04, TOPA[2] - 0.02), 0.028)
        knot = ellipsoid(P, V(A[0], A[1] - 0.05, TOPA[2]), V(0.06, 0.055, 0.045))
        return smin(smin(d, post, 0.02), knot, 0.03)
    mesh_from_field('sandal_strap', strap, (-0.55, -0.15, SL - 0.01), (0.58, 0.5, 0.5), S * 0.8, 'gloss_strap', g, faces=2000, ao=0.6)
    FL = TOPA + V(0, 0, 0.045)                # a little daisy on top of the strap junction
    def petals(P):
        d = None
        for k in range(5):
            a = k * 2 * math.pi / 5 + 0.3
            c = FL + V(math.cos(a) * 0.058, math.sin(a) * 0.058, 0)
            e = ellipsoid(P, c, V(0.05, 0.036, 0.018), yaw=a + math.pi / 2)
            d = e if d is None else smin(d, e, 0.008)
        return d
    mesh_from_field('sandal_flower', petals, tuple(FL - 0.13), tuple(FL + 0.13), 0.0035, 'gloss_petal', g, faces=500, ao=0.4, quad=False)
    mesh_from_field('sandal_flower_mid', lambda P: ellipsoid(P, FL + V(0, 0, 0.012), V(0.03, 0.03, 0.022)),
                    tuple(FL - 0.06), tuple(FL + 0.06), 0.003, 'gloss_center', g, faces=150, ao=0, quad=False)

# ------------------------------------------------------------------ sneaker
if want('sneaker'):
    print('sneaker')
    L = 0.13
    g = empty('gear_sneaker', lift=L)
    up = upper_base(L, 0.038, 0.5)
    mesh_from_field('sneaker_upper', up, (-0.56, -0.76, 0.04), (0.58, 0.85, 0.85), S, 'leather_white', g, faces=3200, ao=0.9)
    mesh_from_field('sneaker_out', lambda P: sole(P, 0.0, 0.055, 0.075, 0.024),
                    (-0.66, -0.86, -0.01), (0.68, 0.95, 0.07), S, 'rubber_navy', g, faces=1400, ao=0.4)
    mesh_from_field('sneaker_mid', lambda P: sole(P, 0.04, L + 0.04, 0.066, 0.045),
                    (-0.66, -0.86, 0.03), (0.68, 0.95, L + 0.06), S, 'rubber_white', g, faces=1600, ao=0.6)
    toecap = lambda P: 0.43 - P[1] - 0.35 * P[0] ** 2
    mesh_from_field('sneaker_toe', shell_on(up, toecap, 0.016, k=0.005), (-0.58, 0.3, 0.05), (0.6, 0.92, 0.42), S * 0.75, 'leather_red', g, faces=900, ao=0.6, quad=False)
    heelc = lambda P: smax(P[1] + 0.47, P[2] - (L + 0.34) - 0.3 * (P[1] + 0.6), 0.05)
    mesh_from_field('sneaker_heel', shell_on(up, heelc, 0.016, k=0.005), (-0.52, -0.84, 0.05), (0.52, -0.3, 0.8), S * 0.75, 'leather_red', g, faces=900, ao=0.6, quad=False)
    def stripes(P):
        # a bold lightning bolt down each side
        pts = [(-0.36, L + 0.12), (-0.14, L + 0.27), (-0.1, L + 0.17), (0.16, L + 0.33)]
        d = None
        for a, b in zip(pts[:-1], pts[1:]):
            e = seg2(P[1], P[2], a, b); d = e if d is None else np.minimum(d, e)
        return smax(d - 0.03, 0.17 - np.abs(P[0]), 0.02)
    mesh_from_field('sneaker_stripes', shell_on(up, stripes, 0.013, k=0.005), (-0.6, -0.5, 0.1), (0.62, 0.45, 0.62), S * 0.7, 'leather_blue', g, faces=900, ao=0.5, quad=False)
    mesh_from_field('sneaker_collar', collar(L, 0.5, SHIN_RX + 0.05, 0.055), (-0.4, -0.66, 0.4), (0.4, 0.1, 0.82), S, 'fabric_red', g, faces=900, ao=0.6)
    TONG = V(0.0, 0.0, L + 0.47)
    tongue = lambda P: ellipsoid(P, TONG, V(0.14, 0.05, 0.17), pitch=0.58)
    mesh_from_field('sneaker_tongue', tongue, (-0.25, -0.3, 0.35), (0.25, 0.2, 0.95), S * 0.8, 'fabric_white', g, faces=700, ao=0.6)
    pts = lace_points(up, [0.25, 0.16, 0.07, -0.02], 0.12)
    mesh_from_field('sneaker_laces', laces_sdf(pts, 0.021), *bbox_of(pts), 0.0042, 'fabric_bluelace', g, faces=1400, ao=0.5, quad=False)

# ------------------------------------------------------------------ boots
def boot(id_, L, upper, sole_mat, collar_mat, thick=0.045, cz=0.76, lugged=True, faces=3400, toes=False, sole_faces=1800):
    g = empty('gear_' + id_, lift=L)
    up = upper_base(L, thick, cz, slope=0.1, toes=toes)
    mesh_from_field(id_ + '_upper', up, (-0.57, -0.78, 0.04), (0.59, 0.86, cz + L + 0.12), S, upper, g, faces=faces, ao=0.9)
    def s(P):
        d = sole(P, 0.0, L + 0.03, 0.074, 0.035)
        if lugged:
            wall = FP(P[0], P[1]) - 0.074                    # 2D distance to the sole's outline (<0 inside)
            d = smax(d, -smax(lugs(P), wall + 0.035, 0.01), 0.008)     # treads only underneath
            zm = (L + 0.03) * 0.5                            # one clean groove around the sidewall
            d = smax(d, -smax(np.abs(P[2] - zm) - 0.009, -wall - 0.014, 0.004), 0.005)
        return d
    mesh_from_field(id_ + '_sole', s, (-0.66, -0.88, -0.01), (0.68, 0.96, L + 0.06), S, sole_mat, g, faces=sole_faces, ao=0.5)
    if collar_mat:
        mesh_from_field(id_ + '_collar', collar(L, cz, SHIN_RX + thick * 0.75, 0.064, slope=0.1),
                        (-0.4, -0.68, cz + L - 0.15), (0.4, 0.12, cz + L + 0.15), S, collar_mat, g, faces=900, ao=0.6)
    return g, up

if want('boot'):
    print('boot')
    L = 0.13
    g, bup = boot('boot', L, 'leather_brown', 'rubber_dark', 'suede_tan')
    toe_b = lambda P: 0.41 - P[1] - 0.35 * P[0] ** 2
    mesh_from_field('boot_toe', shell_on(bup, toe_b, 0.016, k=0.005), (-0.6, 0.24, 0.05), (0.62, 0.93, 0.42), S * 0.75, 'leather_darkbrown', g, faces=1000, ao=0.6, quad=False)
    heel_b = lambda P: smax(P[1] + 0.46, P[2] - (L + 0.26), 0.05)
    mesh_from_field('boot_heel', shell_on(bup, heel_b, 0.016, k=0.005), (-0.52, -0.84, 0.05), (0.52, -0.3, 0.5), S * 0.75, 'leather_darkbrown', g, faces=800, ao=0.6, quad=False)
    mesh_from_field('boot_tongue', lambda P: ellipsoid(P, V(0.0, -0.11, L + 0.78), V(0.15, 0.06, 0.13), pitch=-0.3),
                    (-0.25, -0.3, 0.6), (0.25, 0.15, 1.1), S * 0.8, 'suede_tan', g, faces=600, ao=0.6)
    pts = lace_points(bup, [0.27, 0.16, 0.05, -0.05], 0.135)
    mesh_from_field('boot_laces', laces_sdf(pts, 0.021), *bbox_of(pts), 0.0042, 'fabric_redlace', g, faces=1400, ao=0.5, quad=False)
    mesh_from_field('boot_hooks', hooks_sdf(pts, 0.024), *bbox_of(pts, 0.06), 0.004, 'metal_brass', g, faces=500, ao=0, quad=False)

if want('steel'):
    print('steel')
    L = 0.14
    g, sup = boot('steel', L, 'leather_charcoal', 'rubber_black', None, cz=0.78)
    band = lambda P: extrude(FP(P[0], P[1]) - 0.086, P[2], L - 0.04, L + 0.012, 0.014)
    mesh_from_field('steel_band', band, (-0.68, -0.9, L - 0.05), (0.7, 0.98, L + 0.03), S, 'gloss_hazard', g, faces=1200, ao=0.4)
    cap = lambda P: smax(0.3 - P[1] - 0.04 * np.abs(P[0]) ** 2, L + 0.035 - P[2], 0.03)
    mesh_from_field('steel_cap', shell_on(sup, cap, 0.026, k=0.02), (-0.62, 0.15, 0.05), (0.64, 0.95, 0.56), S * 0.8, 'metal_steel', g, faces=1600, ao=0.6)
    heel_s = lambda P: smax(P[1] + 0.45, P[2] - (L + 0.3), 0.04)
    mesh_from_field('steel_heelcup', shell_on(sup, heel_s, 0.02, k=0.02), (-0.52, -0.84, 0.05), (0.52, -0.3, 0.6), S * 0.8, 'metal_steel', g, faces=900, ao=0.6)
    # rivets along the back edge of the toe cap
    riv = []
    for k in range(7):
        a = -1.25 + k * 2.5 / 6
        x, y = math.sin(a) * 0.4, 0.34 + (1 - math.cos(a)) * 0.08
        try:
            p = hit(sup, V(x, y, 1.5), (0, 0, -1)); n = grad1(sup, p); riv.append(p + n * 0.028)
        except RuntimeError: pass
    def rivets(P):
        d = None
        for p in riv:
            e = ellipsoid(P, p, V(0.022, 0.022, 0.022)); d = e if d is None else np.minimum(d, e)
        return d
    lo = np.min(riv, 0) - 0.05; hi = np.max(riv, 0) + 0.05
    mesh_from_field('steel_rivets', rivets, tuple(lo), tuple(hi), 0.003, 'metal_steel', g, faces=600, ao=0, quad=False)
    mesh_from_field('steel_ring', collar(L, 0.78, SHIN_RX + 0.045, 0.05, slope=0.1, sy=1.08),
                    (-0.4, -0.68, 0.75), (0.4, 0.12, 1.1), S, 'metal_steel', g, faces=900, ao=0.4)
    mesh_from_field('steel_tongue', lambda P: ellipsoid(P, V(0.0, -0.11, L + 0.79), V(0.15, 0.06, 0.13), pitch=-0.3),
                    (-0.25, -0.3, 0.6), (0.25, 0.15, 1.12), S * 0.8, 'leather_charcoal', g, faces=600, ao=0.6)
    pts = lace_points(sup, [0.2, 0.1, 0.0, -0.08], 0.135)
    mesh_from_field('steel_laces', laces_sdf(pts, 0.02), *bbox_of(pts), 0.0042, 'fabric_yellow', g, faces=1400, ao=0.5, quad=False)
    mesh_from_field('steel_hooks', hooks_sdf(pts, 0.024), *bbox_of(pts, 0.06), 0.004, 'metal_steel', g, faces=500, ao=0, quad=False)

if want('gold'):
    print('gold')
    L = 0.12
    g, gup = boot('gold', L, 'metal_gold', 'metal_golddark', 'metal_golddark', thick=0.04, cz=0.72, lugged=False, toes=False, sole_faces=2200)
    front = hit(gup, V(0.0, 0.5, L + 0.55), (0, -1, -0.1)); nrm = grad1(gup, front)
    GEM = front + nrm * 0.012
    def setting(P):
        r = np.sqrt((P[0] - GEM[0]) ** 2 + (P[2] - GEM[2]) ** 2)
        return smax(np.abs(r - 0.085) - 0.018, np.abs(P[1] - GEM[1]) - 0.026, 0.012)
    mesh_from_field('gold_setting', setting, tuple(GEM - 0.15), tuple(GEM + 0.15), 0.0035, 'metal_golddark', g, faces=700, ao=0.4, quad=False)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.088, location=tuple(GEM + nrm * 0.022))
    gem = bpy.context.active_object; gem.name = 'gold_gem'; gem.scale = (1, 0.55, 1)
    gem.data.materials.append(MATS['gem_ruby']); gem.parent = g
    def wings(P):
        d = None
        for sgn in (-1, 1):
            base = V(sgn * 0.26, ANK[1] - 0.04, L + 0.6)
            for k, (ang, ln, rr) in enumerate([(0.15, 0.44, 0.07), (0.55, 0.40, 0.065), (0.95, 0.33, 0.058), (1.3, 0.25, 0.05)]):
                dv = V(sgn * 0.8, -math.cos(ang) * 0.85, math.sin(ang)); dv /= np.linalg.norm(dv)
                mid = base + dv * (ln * 0.55)
                yaw = math.atan2(dv[0], dv[1])
                e = ellipsoid(P, mid, V(0.026, ln * 0.55, rr), yaw=-yaw, pitch=-math.atan2(dv[2], math.hypot(dv[0], dv[1])))
                d = e if d is None else smin(d, e, 0.012)
        return d
    mesh_from_field('gold_wings', wings, (-0.85, -0.95, 0.45), (0.85, 0.15, 1.3), 0.0042, 'feather_white', g, faces=1600, ao=0.6)

if __name__ == '__main__':
    export(OUT)
