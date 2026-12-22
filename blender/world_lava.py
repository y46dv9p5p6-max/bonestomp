# Bonestomp v8 lava map scenery: far-away volcano silhouettes and basalt shore rocks for the lava sea.
# Run: /home/user/bpyenv/bin/python blender/world_lava.py  -> assets/blender/world_lava.glb
# then: python3 tools/glb2js.py assets/blender/world_lava.glb
# Same conventions as world_props.py (Empty per prop, single-colour clay children; 'glow*' materials glow in the game).
#   volcano_a, volcano_b   distant volcanoes (unit scale: base radius ~1; the game scales them up ~20x), glowing lava
#                          rivers running down from the crater, a glowing crater lip
import sys, os, math, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from world_lib import *

reset()
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets', 'blender', 'world_lava.glb')
ROCK, ROCK2, ROCK3, EMBER, HOT = '#2b2629', '#3a3236', '#1d1a1c', '#ff6a14', '#ffb040'


def volcano(name, seed, h=0.62, crater=0.16, lean=0.0):
    rs = random.Random(seed)
    p = prop(name)
    prims = [cyl((0, 0, h * 0.5), 1.0, crater * 1.6, h, seg=40)]
    # shoulders and lumpy ridges round the flanks
    for k in range(9):
        a = k * 0.698 + rs.uniform(-0.2, 0.2)
        r = rs.uniform(0.55, 0.8)
        prims.append(sphere((math.cos(a) * r, math.sin(a) * r, rs.uniform(0.06, 0.16)), (rs.uniform(0.3, 0.42), rs.uniform(0.25, 0.35), rs.uniform(0.14, 0.24)), rot=(0, 0, a), seg=14))
    for k in range(6):
        a = k * 1.047 + rs.uniform(-0.3, 0.3)
        prims += capsule((math.cos(a) * 0.95, math.sin(a) * 0.95, 0.02), (math.cos(a) * crater * 1.9 + lean, math.sin(a) * crater * 1.9, h * 0.97), 0.1, 0.03, seg=8)
    part(p, ROCK, prims, voxel=0.018, smooth=3, lump=0.04, lump_scale=0.18, tris=3200, cut_below=0.0)
    # dark crater bowl and a hot glowing lip
    part(p, ROCK3, [sphere((lean, 0, h + 0.01), (crater * 1.25, crater * 1.25, 0.05), seg=20)], voxel=0.012, smooth=2, lump=0.008, tris=300)
    part(p, HOT, [sphere((lean, 0, h + 0.02), (crater * 1.0, crater * 1.0, 0.03), seg=20)], voxel=0.012, smooth=2, lump=0.004, tris=200, matname='glow_hot')
    # lava rivers: wiggly tubes from the crater down the front-facing flanks
    rivers = []
    for k in range(4):
        a = -math.pi / 2 + rs.uniform(-1.1, 1.1)
        pts = []
        for j in range(7):
            t = j / 6
            rr = crater * 1.3 + (0.92 - crater * 1.3) * t
            aa = a + math.sin(t * 5 + k) * 0.12
            pts.append((math.cos(aa) * rr + lean * (1 - t), math.sin(aa) * rr, h * (1 - t) ** 1.15 + 0.012))
        for j in range(6):
            rivers += capsule(pts[j], pts[j + 1], 0.022 * (1 - j / 9), 0.02 * (1 - (j + 1) / 9), seg=6)
    part(p, EMBER, rivers, voxel=0.01, smooth=1, lump=0.004, tris=900, matname='glow_ember')
    return p


volcano('volcano_a', 1, h=0.62, crater=0.15)
volcano('volcano_b', 2, h=0.48, crater=0.2, lean=0.05)


tri_report()
export(OUT)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')
