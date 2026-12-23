// Renders an icon of every enemy from the game's own three.js models: assets/icons3d/e_<type>.png
// (then run python3 tools/icons3d_pack.py to put them into src/icons3d.js).
// Usage: node tools/enemy-icons.js [type ...]
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'assets', 'icons3d');
const only = process.argv.slice(2);
const TYPES = ['skeleton', 'boneling', 'knight', 'archer', 'hound', 'bomber', 'big', 'digger', 'mage', 'rider', 'golden', 'brute', 'king',
  'balloon', 'viking', 'priest', 'barrel', 'pogo', 'ninja', 'drummer', 'totem', 'cannon', 'frost', 'halfbones', 'magma', 'twin', 'titan', 'spook', 'stilts', 'trick', 'ruby', 'emerald', 'sapphire', 'amethyst', 'diamond', 'grappler', 'tyrant', 'warden', 'ringer', 'umbrella', 'rocket', 'shadow', 'shrinker', 'lodestone'].filter(t => !only.length || only.includes(t));

const page = `<!doctype html><html><body style="margin:0;background:transparent">
<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { TYPES, loadModels, dress } from '/src/enemies.js';
const S = 256;
const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setSize(S, S); r.setPixelRatio(1); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05; r.outputColorSpace = THREE.SRGBColorSpace;
r.setClearColor(0x000000, 0); document.body.appendChild(r.domElement);
const LO = { skeleton: '/src/models/skeleton.js', hopper: '/src/models/hopper.js', dog: '/src/models/dog.js', brute: '/src/models/brute.js', king: '/src/models/king.js', crew: '/src/models/crew.js' };
window.shoot = async (type) => {
  const T = TYPES[type], name = T.model || type;
  const mod = await import(LO[name] || '/src/models/' + name + '.js');
  const m = mod.build(T.opts || {});
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xeaf4ff, 0x8a7a60, 1.4));
  const key = new THREE.DirectionalLight(0xfff2e0, 2.6); key.position.set(-2, 4, 4); sc.add(key);
  const rim = new THREE.DirectionalLight(0xbfe0ff, 1.6); rim.position.set(3, 2, -4); sc.add(rim);
  if (T.golden) m.root.traverse(o => { if (o.isMesh && o.material) { o.material = o.material.clone(); o.material.color?.set?.(0xffc61a); if ('metalness' in o.material) { o.material.metalness = 0.6; o.material.roughness = 0.3; } } });
  // v8f: the newer kinds share the skeleton model and only differ in skin or pose
  const skin = mat => m.root.traverse(o => { if (o.isMesh && !/eye|pupil|socket|glint/i.test(o.name)) o.material = mat; });
  if (type === 'magma' || type === 'titan') skin(new THREE.MeshPhysicalMaterial({ color: 0xffa020, roughness: 0.35, clearcoat: 0.6, emissive: 0xff6a00, emissiveIntensity: 0.9 }));
  if (type === 'twin') skin(new THREE.MeshPhysicalMaterial({ color: 0xe9dcff, roughness: 0.45, clearcoat: 0.5, emissive: 0x6a2aa8, emissiveIntensity: 0.28 }));
  dress(type, m);   // v8g: ghost skin, stilts, jester hat
  sc.add(m.root);
  try { m.setWalk?.(1.1, 1); m.setAngry?.(0.35); m.update?.(0.016, 1.3); m.setWalk?.(1.1, 1); } catch (e) { /* not every model has every pose */ }
  if (type === 'halfbones') { m.setHalf?.('torso'); m.setWalk?.(0.6, 1); }
  m.root.rotation.y = -0.45;
  m.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m.root), c = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const cam = new THREE.PerspectiveCamera(22, 1, 0.1, 100);
  const dist = Math.max(sz.x, sz.y, sz.z) * 1.05 / Math.tan(THREE.MathUtils.degToRad(11)) * 0.62;
  cam.position.set(c.x + dist * 0.15, c.y + dist * 0.38, c.z + dist * 0.92); cam.lookAt(c);
  r.render(sc, cam);
  return r.domElement.toDataURL('image/png');
};
await loadModels();
window.ready = true;
</script></body></html>`;

const srv = http.createServer((q, res) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/' || u === '/icons.html') { res.setHeader('content-type', 'text/html'); return res.end(page); }
  const f = path.join(root, u);
  fs.readFile(f, (e, d) => { if (e) { res.statusCode = 404; return res.end(); } res.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream'); res.end(d); });
}).listen(0, async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader'] });
  const pg = await b.newPage({ viewport: { width: 300, height: 300 } });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => r.fulfill({ path: path.join(root, 'node_modules/three', r.request().url().split('three@0.170.0/')[1]), contentType: 'text/javascript' }));
  await pg.goto(`http://localhost:${srv.address().port}/icons.html`);
  await pg.waitForFunction(() => window.ready, null, { timeout: 120000 });
  fs.mkdirSync(outDir, { recursive: true });
  for (const t of TYPES) {
    try {
      const url = await pg.evaluate(t => window.shoot(t), t);
      fs.writeFileSync(path.join(outDir, `e_${t}.png`), Buffer.from(url.split(',')[1], 'base64'));
      console.log('ok', t);
    } catch (e) { console.log('FAIL', t, e.message.split('\n')[0]); }
  }
  if (errs.length) console.log(errs.slice(0, 3));
  await b.close(); srv.close();
});
