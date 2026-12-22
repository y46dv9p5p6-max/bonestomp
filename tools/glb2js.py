# Turn .glb files into base64 ES modules (export default "<base64>") that the artifact host can serve.
# Usage: python3 tools/glb2js.py assets/blender/foot.glb [more.glb ...]   -> writes foot.glb.js next to each
import sys, base64, pathlib
for p in sys.argv[1:]:
    b = pathlib.Path(p).read_bytes()
    out = pathlib.Path(p + '.js')
    out.write_text('export default "' + base64.b64encode(b).decode() + '";\n')
    print(f'{out}  {len(b)/1024:.0f} KB glb')
