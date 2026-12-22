// Load a Blender-made model that ships as a base64 ES module (see tools/glb2js.py).
// The artifact host blocks fetches of data:/blob: URLs, so we decode and parse in memory.
// GLBs must not embed image textures (GLTFLoader would load those through blob: URLs):
// use material colours, vertex colours, or canvas textures made at runtime.
//   const gltf = await loadGLB(import('../assets/blender/foot.glb.js'));
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const loader = new GLTFLoader();
export async function loadGLB(modulePromise) {
  const m = await modulePromise;
  const bytes = Uint8Array.from(atob(m.default), c => c.charCodeAt(0));
  return loader.parseAsync(bytes.buffer, '');
}
