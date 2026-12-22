# Bonestomp: the cartoon leg above the foot (v2 foot, same soft vinyl-toy style).
# Run:  /home/user/bpyenv/bin/python blender/foot2_leg.py [--fast]
#   -> assets/blender/foot2_leg.glb  (then: python3 blender/foot2_pack.py ... && python3 tools/glb2js.py ...)
#
# Same coordinates as blender/foot2.py (Z up, toes +Y, big toe -X). The leg starts at z = LEG_Z0 on the
# foot's shin with exactly the shin's elliptic cross-section (it is tucked a hair inside below LEG_Z0, a
# hair outside above), so foot and leg meet without a seam. Pieces:
#   leg_skin    ankle -> shapely calf -> knee hint -> thigh (the thigh hides inside the shorts)
#   leg_shorts  denim shorts leg with soft folds; exactly elliptic near its top, where foot.js continues
#               it with a long tube that leaves the top of the screen
#   leg_cuff    chunky double roll (the lighter inside of the denim)
#   leg_stitch  orange top-stitching above the cuff
# custom property "legmeta" (JSON) on the root empty: shorts tube radii / start height for foot.js
import sys, os, math, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from foot2_lib import *

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'assets', 'blender', 'foot2_leg.glb')

reset()
FACE_K['*'] = 1.0

ANK = V(0.0, -0.30)               # must match blender/foot2.py
SHIN_RX, SHIN_RY = 0.200, 0.218
LEG_Z0 = 1.05
SH_RX, SH_RY = 0.445, 0.465       # shorts leg cross-section (exact near its top)
SH_TOP = 4.45                     # shorts are exactly elliptic up to here; foot.js's tube starts just below
HEM = 3.02                        # bottom of the shorts / cuff

def ring_sdf(P, zc, rx, ry, r, rz=None):
    """Torus around the leg axis with an elliptic major radius."""
    x, y = P[0] - ANK[0], P[1] - ANK[1]
    e = (np.sqrt((x / rx) ** 2 + (y / ry) ** 2) - 1.0) * min(rx, ry)
    rz = rz or r
    return np.sqrt(e * e + ((P[2] - zc) * r / rz) ** 2) - r

# ------------------------------------------------------------------ skin
def leg_skin(P):
    z = P[2]
    # junction: the shin's own ellipse, tucked 3% inside the foot below LEG_Z0, exact above it (foot.js
    # discards the foot's skin above LEG_Z0, so the two surfaces meet edge to edge)
    s = 0.97 + 0.03 * np.clip((z - 1.028) / 0.017, 0, 1)
    d = ellcyl(P, ANK, SHIN_RX * s, SHIN_RY * s)
    d = smax(d, 0.97 - z, 0.0)
    core = capsule(P, (0.0, -0.285, 1.38), (0.0, -0.275, 2.45), 0.205, 0.228)
    calf_m = ellipsoid(P, V(-0.055, -0.375, 1.78), V(0.19, 0.205, 0.50))      # inner calf head (bigger, lower)
    calf_l = ellipsoid(P, V(0.075, -0.365, 1.9), V(0.165, 0.19, 0.44))        # outer calf head
    knee = ellipsoid(P, V(0.0, -0.285, 2.64), V(0.245, 0.245, 0.27))
    cap = ellipsoid(P, V(0.0, -0.10, 2.63), V(0.115, 0.07, 0.115))           # kneecap: a soft bump in front
    thigh = capsule(P, (0.0, -0.29, 2.75), (0.0, -0.29, 3.5), 0.28, 0.315)
    u = smin(core, calf_m, 0.14)
    u = smin(u, calf_l, 0.12)
    u = smin(u, knee, 0.16)
    u = smin(u, cap, 0.06)
    u = smin(u, thigh, 0.14)
    d = smin(d, u, 0.16)
    return smax(d, z - 3.55, 0.05)

def skin_tint(co, n):
    def blob(c, r):
        q = ((co - np.array(c, np.float32)) / np.array(r, np.float32)) ** 2
        return np.exp(-q.sum(1) * 1.6)
    w = np.clip(blob((0.0, -0.06, 2.62), (0.16, 0.12, 0.16)) * 0.55, 0, 1)[:, None]   # rosy knee
    return 1 - w * (1 - np.array([1.0, 0.72, 0.68], np.float32))

# ------------------------------------------------------------------ shorts
def shorts(P):
    z = P[2]
    x, y = P[0] - ANK[0], P[1] - ANK[1]
    ang = np.arctan2(y, x)
    # soft fabric folds that fade out toward the top (the top must be an exact ellipse)
    fade = np.clip((4.05 - z) / 0.6, 0, 1) * np.clip((z - HEM) / 0.12, 0, 1)
    fold = 0.012 * np.sin(ang * 3.0 + 0.7 + z * 2.2) * np.sin((z - HEM) * 6.0 + ang) * fade
    flare = 1.0 + 0.035 * np.clip((3.5 - z) / 0.45, 0, 1)                        # a touch wider at the hem
    tuck = 1.0 - 0.06 * np.clip((z - SH_TOP) / 0.06, 0, 1)                       # hidden inside foot.js's tube
    d = ellcyl(P, ANK, SH_RX * flare * tuck, SH_RY * flare * tuck) - fold
    d = smax(d, HEM - z, 0.03)
    return smax(d, z - (SH_TOP + 0.12), 0.0)

def cuff(P):
    a = ring_sdf(P, HEM + 0.035, SH_RX * 1.05, SH_RY * 1.05, 0.082, 0.07)
    b = ring_sdf(P, HEM + 0.165, SH_RX * 1.035, SH_RY * 1.035, 0.068, 0.06)
    return smin(a, b, 0.012)

ST_Z = HEM + 0.30
def stitch_points():
    pts = []
    n = 44
    for k in range(n):
        a0 = (k + 0.0) / n * 2 * math.pi; a1 = (k + 0.55) / n * 2 * math.pi
        seg = []
        for a in (a0, a1):
            d = V(math.cos(a), math.sin(a), 0)
            p = hit(shorts, V(ANK[0], ANK[1], ST_Z) + d * 0.9, -d)
            seg.append(p + d * 0.004)
        pts.append(seg)
    return pts
STP = stitch_points()
def stitches(P):
    d = None
    for a, b in STP:
        c = capsule(P, a, b, 0.0075)
        d = c if d is None else np.minimum(d, c)
    return d

def shorts_tint(co, n):
    # slightly darker denim toward the bottom (worn look), lighter at the folds' crests
    t = np.clip((co[:, 2] - HEM) / 0.6, 0, 1)
    return np.stack([0.9 + 0.1 * t, 0.92 + 0.08 * t, 0.95 + 0.05 * t], 1).astype(np.float32)

# ------------------------------------------------------------------ build
material('skin', '#ffb48e', 0.5)
material('fabric_denim', '#3f6fc4', 0.85)
material('fabric_denimlight', '#86aee8', 0.85)
material('fabric_stitch', '#ffa22e', 0.7)

root = empty('leg')
root['legmeta'] = json.dumps(dict(ank=[float(ANK[0]), float(ANK[1])], z0=LEG_Z0, rx=SH_RX, ry=SH_RY,
                                  tube=SH_TOP - 0.07, hem=HEM))
print('leg')
mesh_from_field('leg_skin', leg_skin, (-0.38, -0.72, 0.96), (0.38, 0.12, 3.6), 0.0075, 'skin', root,
                faces=2600, tint=skin_tint, ao=0.7)
mesh_from_field('leg_shorts', shorts, (-0.56, -0.83, HEM - 0.04), (0.56, 0.24, SH_TOP + 0.14), 0.008, 'fabric_denim', root,
                faces=1700, tint=shorts_tint, ao=0.6)
mesh_from_field('leg_cuff', cuff, (-0.62, -0.88, HEM - 0.08), (0.62, 0.3, HEM + 0.26), 0.0055, 'fabric_denimlight', root,
                faces=1300, ao=0.8)
mesh_from_field('leg_stitch', stitches, (-0.52, -0.8, ST_Z - 0.04), (0.52, 0.2, ST_Z + 0.04), 0.0032, 'fabric_stitch', root,
                faces=700, ao=0, quad=False)
export(OUT)
