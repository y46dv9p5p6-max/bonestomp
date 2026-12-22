# Shrink a Blender-exported GLB with KHR_mesh_quantization (three.js GLTFLoader supports it):
#   POSITION -> int16 normalised (the mesh node gets the matching scale), NORMAL -> int8 normalised,
#   COLOR_0 -> uint8 normalised. About 35-40% smaller, visually identical. foot.js turns positions
#   back into floats after loading (so its object-space shader effects keep working in foot units).
# Usage: python3 blender/foot2_pack.py assets/blender/foot2.glb   (rewrites the file in place)
import sys, json, struct
import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def main(path):
    b = open(path, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    J = json.loads(b[20:20 + jl])
    bo = 20 + jl
    bl = struct.unpack('<I', b[bo:bo + 4])[0]
    BIN = b[bo + 8:bo + 8 + bl]

    def read(ai):
        a = J['accessors'][ai]; bv = J['bufferViews'][a['bufferView']]
        dt = CT[a['componentType']]; n = NC[a['type']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = bv.get('byteStride', 0)
        isz = np.dtype(dt).itemsize * n
        if stride and stride != isz:
            raw = np.frombuffer(BIN, np.uint8, a['count'] * stride, off).reshape(a['count'], stride)[:, :isz]
            arr = np.frombuffer(raw.tobytes(), dt).reshape(a['count'], n)
        else:
            arr = np.frombuffer(BIN, dt, a['count'] * n, off).reshape(a['count'], n)
        if a.get('normalized'):
            arr = arr.astype(np.float32) / np.iinfo(dt).max
        return arr

    out = bytearray(); views = []; accs = []
    def add(arr, ctype, typ, normalized=False, stride=None, target=34962, minmax=False):
        nonlocal out
        while len(out) % 4: out.append(0)
        data = np.ascontiguousarray(arr)
        if stride:
            n = data.shape[0]; isz = data.dtype.itemsize * data.shape[1]
            buf = np.zeros((n, stride), np.uint8); buf[:, :isz] = np.frombuffer(data.tobytes(), np.uint8).reshape(n, isz)
            raw = buf.tobytes()
        else:
            raw = data.tobytes()
        bv = {'buffer': 0, 'byteOffset': len(out), 'byteLength': len(raw)}
        if stride: bv['byteStride'] = stride
        if target: bv['target'] = target
        views.append(bv); out += raw
        acc = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': int(data.shape[0]), 'type': typ}
        if normalized: acc['normalized'] = True
        if minmax:
            acc['min'] = [int(v) if ctype != 5126 else float(v) for v in data.min(0)]
            acc['max'] = [int(v) if ctype != 5126 else float(v) for v in data.max(0)]
        accs.append(acc)
        return len(accs) - 1

    mesh_scale = {}
    for mi, m in enumerate(J['meshes']):
        smax = 1e-6
        for p in m['primitives']:
            smax = max(smax, float(np.abs(read(p['attributes']['POSITION'])).max()))
        s = smax * 1.0001
        mesh_scale[mi] = s
        for p in m['primitives']:
            at = p['attributes']; na = {}
            pos = read(at['POSITION'])
            q = np.round(pos / s * 32767).astype(np.int16)
            na['POSITION'] = add(q, 5122, 'VEC3', True, stride=8, minmax=True)
            if 'NORMAL' in at:
                nrm = read(at['NORMAL']); nrm = nrm / (np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9)
                na['NORMAL'] = add(np.round(nrm * 127).astype(np.int8), 5120, 'VEC3', True, stride=4)
            if 'COLOR_0' in at:
                c = read(at['COLOR_0'])
                if c.shape[1] == 3: c = np.concatenate([c, np.ones((len(c), 1), np.float32)], 1)
                na['COLOR_0'] = add(np.round(np.clip(c, 0, 1) * 255).astype(np.uint8), 5121, 'VEC4', True)
            for k, v in at.items():
                if k not in na:
                    arr = read(v); a = J['accessors'][v]
                    na[k] = add(arr.astype(np.float32), 5126, a['type'])
            p['attributes'] = na
            if 'indices' in p:
                idx = read(p['indices'])
                if idx.max() < 65536: p['indices'] = add(idx.astype(np.uint16).reshape(-1, 1), 5123, 'SCALAR', target=34963)
                else: p['indices'] = add(idx.astype(np.uint32).reshape(-1, 1), 5125, 'SCALAR', target=34963)
    for nd in J['nodes']:
        if 'mesh' in nd:
            s = mesh_scale[nd['mesh']]
            sc = nd.get('scale', [1, 1, 1])
            nd['scale'] = [sc[0] * s, sc[1] * s, sc[2] * s]
    for a in accs:
        if a['type'] == 'SCALAR': a.pop('normalized', None)
    J['accessors'] = accs; J['bufferViews'] = views
    while len(out) % 4: out.append(0)
    J['buffers'] = [{'byteLength': len(out)}]
    for k in ('extensionsUsed', 'extensionsRequired'):
        J[k] = sorted(set(J.get(k, []) + ['KHR_mesh_quantization']))
    js = json.dumps(J, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    total = 12 + 8 + len(js) + 8 + len(out)
    res = struct.pack('<III', 0x46546C67, 2, total) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(out), 0x004E4942) + bytes(out)
    open(path, 'wb').write(res)
    print(f'{path}: {len(b) / 1024:.0f} KB -> {len(res) / 1024:.0f} KB')

if __name__ == '__main__':
    for p in sys.argv[1:]: main(p)
