// Power-up bubbles: a glossy, iridescent 3D soap bubble with a toy item floating inside.
// It wobbles like jelly, squishes when the foot hovers over it, and when stomped it squashes,
// bursts into droplets, bubble shards, sparkles and a shockwave, and the item rockets out.
import * as THREE from 'three';

const rnd = (a, b) => a + Math.random() * (b - a);
const R0 = 0.5, SIZE = 1.3;            // modelled at radius 0.5, shown 30% bigger
export const BUBBLE_R = R0 * SIZE;

export const KINDS = {
  heart: { color: 0xff3d6e, name: 'Energy!' },
  magnet: { color: 0xff4b4b, name: 'Enemy magnet!' },
  freeze: { color: 0x5fd4ff, name: 'Freeze!' },
  mega: { color: 0xffc928, name: 'Mega stomps!' },
  bomb: { color: 0xff8a2a, name: 'Bomb!' },
  clock: { color: 0xb07dff, name: 'Slow motion!' },
  double: { color: 0xffd23f, name: 'Double coins!' },
  zap: { color: 0x5ab8ff, name: 'Thunder stomps!' },
};

// ------------------------------------------------------------------ shared stuff
let S = null;
function shared() {
  if (S) return S;
  const toy = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.08, ...o });
  // soft round sprite for sparkles and glow
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.25, 'rgba(255,255,255,.85)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
  const glowTex = new THREE.CanvasTexture(c);
  // four-point star sprite
  const c2 = document.createElement('canvas'); c2.width = c2.height = 64;
  const g2 = c2.getContext('2d');
  g2.translate(32, 32); g2.fillStyle = '#fff';
  g2.beginPath();
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 5 : 30; g2.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
  g2.fill();
  const starTex = new THREE.CanvasTexture(c2);
  // contact shadow
  const c3 = document.createElement('canvas'); c3.width = c3.height = 64;
  const g3 = c3.getContext('2d');
  const sg = g3.createRadialGradient(32, 32, 0, 32, 32, 32);
  sg.addColorStop(0, 'rgba(10,30,30,.45)'); sg.addColorStop(1, 'rgba(10,30,30,0)');
  g3.fillStyle = sg; g3.fillRect(0, 0, 64, 64);
  const shadowTex = new THREE.CanvasTexture(c3);

  S = {
    sphere: new THREE.SphereGeometry(R0, 40, 28),
    rimSphere: new THREE.SphereGeometry(R0 * 1.02, 40, 28),
    drop: new THREE.SphereGeometry(1, 10, 8),
    shard: new THREE.CircleGeometry(1, 7),
    ring: new THREE.RingGeometry(0.82, 1, 48),
    plane: new THREE.PlaneGeometry(1, 1),
    glowTex, starTex, shadowTex,
    film: new THREE.MeshPhysicalMaterial({
      color: 0xffffff, transparent: true, opacity: 0.15, roughness: 0.02, metalness: 0,
      iridescence: 1, iridescenceIOR: 1.33, iridescenceThicknessRange: [180, 820],
      clearcoat: 1, clearcoatRoughness: 0, specularIntensity: 1, envMapIntensity: 2.2, depthWrite: false,
    }),
    glint: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }),
    toy,
    gold: toy(0xffc928, { metalness: 0.75, roughness: 0.22, emissive: 0x5a3a00, emissiveIntensity: 0.25 }),
    silver: toy(0xe8eef5, { metalness: 0.8, roughness: 0.18 }),
  };
  return S;
}

// a fresnel rim so the bubble edge glows in its colour (the classic soap-bubble outline)
function rimMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { col: { value: new THREE.Color(color) }, k: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 col; uniform float k; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6); vec3 c = mix(col, vec3(1.0), 0.25) * (0.35 + 1.6 * f); gl_FragColor = vec4(c, f * 0.95 * k); }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// ------------------------------------------------------------------ the toy items inside
function heartShape(s) {
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.9 * s);
  sh.bezierCurveTo(-0.35 * s, -0.55 * s, -1.0 * s, -0.25 * s, -1.0 * s, 0.22 * s);
  sh.bezierCurveTo(-1.0 * s, 0.75 * s, -0.4 * s, 0.95 * s, 0, 0.5 * s);
  sh.bezierCurveTo(0.4 * s, 0.95 * s, 1.0 * s, 0.75 * s, 1.0 * s, 0.22 * s);
  sh.bezierCurveTo(1.0 * s, -0.25 * s, 0.35 * s, -0.55 * s, 0, -0.9 * s);
  return sh;
}
const extrude = (shape, depth, bevel) => {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 5, curveSegments: 24 });
  g.center();
  return g;
};
function buildItem(kind) {
  const s = shared(), grp = new THREE.Group();
  const add = (geo, mat, p = [0, 0, 0], r = [0, 0, 0]) => { const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.rotation.set(...r); grp.add(m); return m; };
  let spin = null;
  switch (kind) {
    case 'heart':
      add(extrude(heartShape(0.24), 0.08, 0.06), s.toy(0xff3d6e, { sheen: 0.6, sheenColor: 0xffb3c8 }));
      break;
    case 'magnet': {
      const red = s.toy(0xff3b3b);
      add(new THREE.TorusGeometry(0.15, 0.065, 14, 32, Math.PI), red, [0, 0.05, 0]);
      for (const x of [-0.15, 0.15]) {
        add(new THREE.CylinderGeometry(0.065, 0.065, 0.12, 16), red, [x, -0.01, 0]);
        add(new THREE.CylinderGeometry(0.066, 0.066, 0.09, 16), s.silver, [x, -0.115, 0]);
      }
      break;
    }
    case 'freeze': {
      const ice = s.toy(0xa9ecff, { roughness: 0.06, emissive: 0x2a8fc0, emissiveIntensity: 0.35, transparent: true, opacity: 0.92, flatShading: true });
      const g = new THREE.OctahedronGeometry(0.1, 0);
      for (let i = 0; i < 3; i++) { const m = add(g, ice, [0, 0, 0], [0, 0, i * Math.PI / 3]); m.scale.set(0.7, 2.6, 0.7); }
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; const m = add(g, ice, [Math.sin(a) * 0.17, Math.cos(a) * 0.17, 0], [0, 0, -a]); m.scale.set(0.45, 0.9, 0.45); }
      break;
    }
    case 'mega': {
      const bolt = new THREE.Shape();
      [[0.05, 0.32], [-0.16, -0.02], [-0.01, -0.02], [-0.07, -0.32], [0.17, 0.06], [0.02, 0.06], [0.1, 0.32]].forEach(([x, y], i) => (i ? bolt.lineTo(x, y) : bolt.moveTo(x, y)));
      add(extrude(bolt, 0.07, 0.04), s.toy(0xffd21f, { emissive: 0x7a5200, emissiveIntensity: 0.35 }));
      break;
    }
    case 'bomb': {
      add(new THREE.SphereGeometry(0.19, 24, 18), s.toy(0x2a2d3a, { roughness: 0.2 }), [0, -0.03, 0]);
      add(new THREE.CylinderGeometry(0.07, 0.08, 0.07, 16), s.silver, [0, 0.17, 0]);
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.2, 0), new THREE.Vector3(0.03, 0.27, 0), new THREE.Vector3(0.09, 0.29, 0.02), new THREE.Vector3(0.12, 0.25, 0.03)]);
      add(new THREE.TubeGeometry(curve, 12, 0.018, 8), s.toy(0xd9b48a, { roughness: 0.6, clearcoat: 0 }));
      add(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), [-0.07, 0.04, 0.15]).scale.set(0.6, 1, 0.4);
      const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: s.starTex, color: 0xffd36b, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      spark.position.set(0.13, 0.26, 0.03); spark.scale.setScalar(0.16); grp.add(spark);
      spin = t => { spark.scale.setScalar(0.12 + 0.07 * Math.abs(Math.sin(t * 23))); spark.material.rotation = t * 6; };
      break;
    }
    case 'clock': {
      add(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 32), s.toy(0xffffff, { roughness: 0.3 }), [0, 0, 0], [Math.PI / 2, 0, 0]);
      add(new THREE.TorusGeometry(0.2, 0.035, 12, 40), s.toy(0xb07dff), [0, 0, 0]);
      add(new THREE.CylinderGeometry(0.035, 0.035, 0.07, 12), s.toy(0xb07dff), [0, 0.26, 0]);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 16), s.toy(0xb07dff), [0, 0.3, 0]);
      const hand = s.toy(0x2a2d3a);
      const h1 = add(new THREE.BoxGeometry(0.025, 0.14, 0.02), hand, [0, 0.05, 0.045]);
      const h2 = add(new THREE.BoxGeometry(0.025, 0.1, 0.02), hand, [0, 0.035, 0.05]);
      h1.geometry.translate(0, 0.02, 0);
      spin = t => { h1.rotation.z = -t * 6; h2.rotation.z = -t * 0.5; h1.position.set(0, 0, 0.045); h2.position.set(0, 0, 0.05); };
      break;
    }
    case 'zap': {        // v8h: a little storm cloud with a lightning bolt hanging under it
      const cloud = s.toy(0xeef4ff, { roughness: 0.35, sheen: 0.5, sheenColor: 0xbfd8ff }), dark = s.toy(0x9fb0d0, { roughness: 0.45 });
      for (const [x, y, r] of [[-0.12, 0.06, 0.09], [0, 0.11, 0.12], [0.12, 0.06, 0.09], [-0.05, 0.02, 0.09], [0.06, 0.02, 0.09]]) add(new THREE.SphereGeometry(r, 18, 14), y < 0.05 ? dark : cloud, [x, y, 0]);
      const bolt = new THREE.Shape();
      [[0.03, -0.02], [-0.07, -0.16], [0.0, -0.16], [-0.04, -0.3], [0.08, -0.12], [0.01, -0.12], [0.06, -0.02]].forEach(([x, y], i) => (i ? bolt.lineTo(x, y) : bolt.moveTo(x, y)));
      const bm = add(extrude(bolt, 0.05, 0.02), s.toy(0xffd21f, { emissive: 0xffa200, emissiveIntensity: 0.6 }));
      spin = t => { bm.visible = Math.sin(t * 9) > -0.7; bm.scale.setScalar(1 + 0.08 * Math.sin(t * 17)); };
      break;
    }
    case 'double': {
      const coinG = new THREE.CylinderGeometry(0.15, 0.15, 0.045, 32);
      const rimG = new THREE.TorusGeometry(0.15, 0.018, 8, 36);
      for (const [x, y, rz] of [[-0.06, -0.06, 0.25], [0.07, 0.07, -0.2]]) {
        const c = new THREE.Group();
        const disc = new THREE.Mesh(coinG, s.gold); disc.rotation.x = Math.PI / 2; c.add(disc);
        c.add(new THREE.Mesh(rimG, s.gold));
        const star = new THREE.Shape();
        for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.035 : 0.08; i ? star.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
        const st = new THREE.Mesh(extrude(star, 0.01, 0.01), s.toy(0xfff0a0, { metalness: 0.6, roughness: 0.25 })); st.position.z = 0.03; c.add(st);
        c.position.set(x, y, x * 0.5); c.rotation.z = rz; grp.add(c);
      }
      break;
    }
  }
  grp.traverse(o => { if (o.isMesh) o.castShadow = false; });
  return { root: grp, spin };
}

// ------------------------------------------------------------------ one bubble
export function makeBubble(kind, scene) {
  const s = shared(), K = KINDS[kind];
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);       // squash and stretch happen on this
  const film = new THREE.Mesh(s.sphere, s.film.clone());
  film.material.color.set(K.color).lerp(new THREE.Color(0xffffff), 0.78);
  film.renderOrder = 3;
  const rim = new THREE.Mesh(s.rimSphere, rimMaterial(K.color)); rim.renderOrder = 4;
  // cartoon shine: a big soft glint and a small dot, top left, facing the camera
  const glint = new THREE.Mesh(s.sphere, s.glint); glint.scale.set(0.24, 0.13, 0.05); glint.position.set(-0.2, 0.27, 0.36); glint.rotation.z = 0.6; glint.renderOrder = 5;
  const dot = new THREE.Mesh(s.sphere, s.glint); dot.scale.setScalar(0.06); dot.position.set(-0.32, 0.1, 0.33); dot.renderOrder = 5;
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: s.glowTex, color: K.color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.scale.setScalar(0.85);
  const item = buildItem(kind);
  item.root.scale.setScalar(1.3); const ITEM_S = 1.3;
  body.add(glow, item.root, film, rim, glint, dot);
  // a few sparkles orbit the bubble
  const sparks = [];
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: s.starTex, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.scale.setScalar(0.12); root.add(sp); sparks.push({ sp, a: i / 3 * Math.PI * 2, y: rnd(0.2, 0.9) });
  }
  const shadow = new THREE.Mesh(s.plane, new THREE.MeshBasicMaterial({ map: s.shadowTex, transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.015; shadow.scale.setScalar(1.1 * SIZE);
  scene.add(shadow);
  root.scale.setScalar(SIZE);
  scene.add(root);

  // jelly spring: v = squash velocity, q = squash amount (+ flattens, - stretches)
  // v8g: it drops in from above and bounces: y = height above its resting spot, vy = fall speed
  const st = { t: 0, q: -0.3, v: 0, hover: 0, popT: -1, burst: false, done: false, x: 0, z: 0, life: 9, parts: [], mats: [], y: 2.8, vy: -1, landed: false, bounces: 0 };
  const api = {
    root, kind, st,
    get done() { return st.done; },
    place(x, z) { st.x = x; st.z = z; root.position.set(x, 0, z); shadow.position.set(x, 0.015, z); },
    poke(k = 0.5) { st.v += k * 9; },
    // the foot stomped it
    pop(onBurst) { if (st.popT >= 0) return; st.popT = 0; st.onBurst = onBurst; st.v = 0; },
    update(dt, t, foot) {
      st.t += dt;
      if (st.popT >= 0) return popUpdate(dt);
      // spring toward rest, plus a little idle wobble and the hover squish
      const fd = foot ? Math.hypot(foot.x - st.x, foot.z - st.z) : 9;
      const near = foot && fd < 1.3 ? THREE.MathUtils.clamp((2.4 - foot.y) / 1.7, 0, 1) * (1 - fd / 1.3) : 0;
      if (near > 0.15 && st.hover <= 0.15) st.onHover?.();
      st.hover += (near - st.hover) * Math.min(1, dt * 10);
      // v8g: fall, splat on the ground (squash), bounce lower each time, then settle
      if (!st.landed) {
        st.vy -= 15 * dt; st.y += st.vy * dt;
        if (st.y <= 0) {
          st.y = 0; const imp = -st.vy;
          st.v += imp * 2.6;                                   // the jelly squashes on impact
          st.bounces++; st.onBounce?.(Math.min(1, imp / 7));
          if (imp > 1.6 && st.bounces < 4) st.vy = imp * 0.48; else { st.vy = 0; st.landed = true; }
        }
      }
      const air = st.landed ? 0 : Math.min(1, Math.abs(st.vy) / 7);
      const target = 0.22 * st.hover - 0.16 * air * (st.y > 0.05 ? 1 : 0);   // stretched tall while it flies
      st.v += ((target - st.q) * 160 - st.v * 9) * dt;
      st.q += st.v * dt;
      const grow = Math.min(1, st.t / 0.2), pop = grow < 1 ? 1 - Math.pow(1 - grow, 3) : 1;
      const q = THREE.MathUtils.clamp(st.q, -0.45, 0.55) + 0.03 * Math.sin(st.t * 5.3);
      const sy = 1 - q, sxz = 1 + q * 0.55;
      body.scale.set(sxz * pop, sy * pop, sxz * pop);
      body.position.y = R0 * sy * pop + 0.05 + (st.landed ? 0.06 * Math.sin(st.t * 2.4) * (1 - st.hover) : 0) + st.y / SIZE;
      item.root.rotation.y += dt * (1.6 + 5 * st.hover);
      item.root.position.y = 0.03 * Math.sin(st.t * 3.1);
      item.spin?.(st.t);
      rim.material.uniforms.k.value = 0.85 + 0.15 * Math.sin(st.t * 4) + st.hover * 0.6;
      glow.material.opacity = 0.45 + 0.25 * st.hover + 0.1 * Math.sin(st.t * 3);
      for (const p of sparks) {
        p.a += dt * 1.6;
        p.sp.position.set(Math.cos(p.a) * 0.68, p.y + 0.1 * Math.sin(st.t * 2 + p.a), Math.sin(p.a) * 0.68);
        p.sp.material.opacity = 0.5 + 0.5 * Math.sin(st.t * 6 + p.a * 3);
        p.sp.material.rotation = st.t * 2;
      }
      shadow.scale.setScalar(1.1 * SIZE * pop * (1 + q * 0.4) * (1 - Math.min(0.55, st.y * 0.2))); shadow.material.opacity = 1 - Math.min(0.6, st.y * 0.22);
      // blink before it expires
      const left = st.life - st.t;
      root.visible = left > 2 || ((st.t * 9) | 0) % 2 === 0;
      if (left <= 0) { api.dispose(); }
    },
    dispose() {
      st.done = true;
      scene.remove(root); scene.remove(shadow);
      for (const p of st.parts) scene.remove(p.m);
      st.parts.length = 0;
      film.material.dispose(); rim.material.dispose(); glow.material.dispose(); shadow.material.dispose();
      for (const m of st.mats) m.dispose(); st.mats.length = 0;
      for (const p of sparks) p.sp.material.dispose();
    },
  };

  // ------------------------------------------------ the pop
  function part(m, v, o) { m.position.multiplyScalar(SIZE).add(root.position); m.scale.multiplyScalar(SIZE); scene.add(m); st.parts.push({ m, v, life: 0, ...o }); return m; }
  function burst() {
    st.burst = true;
    const c = new THREE.Color(K.color), cy = body.position.y;
    film.visible = rim.visible = glint.visible = dot.visible = false;
    for (const p of sparks) p.sp.visible = false;
    shadow.visible = false;
    // droplets of soapy film
    const dropMat = s.film.clone(); dropMat.opacity = 0.75; dropMat.color.copy(c).lerp(new THREE.Color(0xffffff), 0.5); dropMat.depthWrite = true;
    for (let i = 0; i < 26; i++) {
      const d = new THREE.Vector3(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize();
      const m = new THREE.Mesh(s.drop, dropMat); m.scale.setScalar(rnd(0.03, 0.07));
      m.position.copy(d).multiplyScalar(R0 * 0.9).setY(cy + d.y * R0);
      part(m, d.multiplyScalar(rnd(3.5, 7)), { grav: 14, shrink: 1.1, ttl: rnd(0.5, 0.9) });
    }
    // curved shards of bubble skin that flutter away
    const shardMat = new THREE.MeshBasicMaterial({ color: c.clone().lerp(new THREE.Color(0xffffff), 0.55), transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending });
    for (let i = 0; i < 14; i++) {
      const d = new THREE.Vector3(rnd(-1, 1), rnd(-0.1, 1), rnd(-1, 1)).normalize();
      const m = new THREE.Mesh(s.shard, shardMat); m.scale.setScalar(rnd(0.06, 0.12));
      m.position.copy(d).multiplyScalar(R0).setY(cy + d.y * R0);
      m.lookAt(m.position.clone().add(d));
      part(m, d.multiplyScalar(rnd(2.5, 4.5)), { grav: 3, drag: 2.5, spin: new THREE.Vector3(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)), fade: true, ttl: rnd(0.5, 0.8) });
    }
    // sparkles that shoot up and twinkle
    for (let i = 0; i < 16; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: s.starTex, color: i % 3 ? 0xffffff : c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      sp.scale.setScalar(rnd(0.14, 0.28)); sp.position.set(rnd(-0.2, 0.2), cy + rnd(-0.2, 0.2), rnd(-0.2, 0.2));
      part(sp, new THREE.Vector3(rnd(-3, 3), rnd(3, 7), rnd(-3, 3)), { grav: 8, drag: 1.5, fade: true, twinkle: true, ttl: rnd(0.6, 1.0) });
    }
    // flash and shockwave rings
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: s.glowTex, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    flash.position.set(0, cy, 0); flash.scale.setScalar(0.6);
    part(flash, new THREE.Vector3(), { grow: 9, fade: true, ttl: 0.22, grav: 0 });
    for (let i = 0; i < 2; i++) {
      const ring = new THREE.Mesh(s.ring, new THREE.MeshBasicMaterial({ color: i ? 0xffffff : c, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.04 + i * 0.02, 0); ring.scale.setScalar(0.4);
      part(ring, new THREE.Vector3(), { grow: i ? 7 : 11, fade: true, ttl: i ? 0.35 : 0.5, grav: 0 });
    }
    // v8g: soap everywhere for a second: foamy suds splat on the ground around it ...
    const foamMat = new THREE.MeshStandardMaterial({ color: c.clone().lerp(new THREE.Color(0xffffff), 0.9), roughness: 0.3, transparent: true, opacity: 0.95, depthWrite: false });
    st.mats.push(foamMat, dropMat, shardMat);
    for (let i = 0; i < 9; i++) {                          // clumps of round suds, each a few blobs
      const a = rnd(0, 6.283), d = i < 3 ? rnd(0, 0.3) : rnd(0.45, 1.2), big = i < 3, ttl = rnd(1.5, 2.3);
      for (let j = 0; j < (big ? 5 : 3); j++) {
        const m = new THREE.Mesh(s.sphere, foamMat), r = (big ? rnd(0.11, 0.2) : rnd(0.05, 0.1));
        m.scale.set(r, r * 0.55, r); m.position.set(Math.cos(a) * d + rnd(-1, 1) * r * 1.3, 0.02, Math.sin(a) * d + rnd(-1, 1) * r * 1.3);
        part(m, new THREE.Vector3(), { grav: 0, foam: true, delay: d * 0.12 + j * 0.02, ttl: ttl * rnd(0.85, 1) });
      }
    }
    // ... and a cloud of little soap bubbles drifts up, wobbling, and pops one by one
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(s.sphere, s.film.clone()); m.material.color.copy(c).lerp(new THREE.Color(0xffffff), 0.7); m.renderOrder = 3; st.mats.push(m.material);
      m.scale.setScalar(rnd(0.05, 0.13)); m.position.set(rnd(-0.35, 0.35), cy + rnd(-0.25, 0.25), rnd(-0.35, 0.35));
      part(m, new THREE.Vector3(rnd(-1.4, 1.4), rnd(0.6, 2.2), rnd(-1.4, 1.4)), { grav: -0.5, drag: 2.2, wob: rnd(0, 6), popEnd: true, ttl: rnd(0.7, 1.8) });
    }
    // the item rockets out, spinning
    st.itemV = new THREE.Vector3(0, 6.5, 0);
    st.onBurst?.();
  }
  function popUpdate(dt) {
    st.popT += dt;
    const p = st.popT;
    if (!st.burst) {
      // squash flat under the foot, bulging out the sides, then burst
      const k = Math.min(1, p / 0.07);
      body.scale.set(1 + 0.45 * k, 1 - 0.5 * k, 1 + 0.45 * k);
      body.position.y = R0 * (1 - 0.5 * k) + 0.05;
      rim.material.uniforms.k.value = 1 + 2 * k;
      glow.material.opacity = 0.6 + 0.4 * k;
      if (p >= 0.07) burst();
    } else {
      const it = item.root;
      st.itemV.y -= 9 * dt;
      it.position.addScaledVector(st.itemV, dt);
      it.rotation.y += dt * 18;
      const q = p - 0.07;
      const sc = q < 0.12 ? 1 + q / 0.12 * 0.9 : Math.max(0, 1.9 - (q - 0.12) * 2.6);
      it.scale.setScalar(sc * ITEM_S);
      item.spin?.(st.t);
      glow.scale.setScalar(0.85 + q * 4); glow.material.opacity = Math.max(0, 0.9 - q * 2);
    }
    for (let i = st.parts.length - 1; i >= 0; i--) {
      const o = st.parts[i], m = o.m;
      if (o.delay > 0) { o.delay -= dt; m.visible = false; continue; }
      m.visible = true;
      o.life += dt;
      if (o.foam) {                                         // suds: puff out fast, sit there, then shrink away
        const k = o.life / o.ttl, s0 = (m.userData.f0 ??= m.scale.clone());
        const g = k < 0.12 ? 1 - Math.pow(1 - k / 0.12, 3) : k > 0.6 ? Math.max(0, 1 - (k - 0.6) / 0.4) : 1;
        m.scale.set(s0.x * (0.2 + 0.8 * g) * (1 + 0.08 * Math.sin(o.life * 9 + i)), s0.y * g, s0.z * (0.2 + 0.8 * g));
        if (k >= 1) { scene.remove(m); st.parts.splice(i, 1); }
        continue;
      }
      if (o.wob !== undefined) { o.v.x += Math.sin(o.life * 7 + o.wob) * dt * 2; o.v.z += Math.cos(o.life * 6 + o.wob) * dt * 2; }
      if (o.popEnd) {                                       // mini bubble: swells a touch, then pops with a tiny sparkle
        const k = o.life / o.ttl, s0 = (m.userData.p0 ??= m.scale.x);
        m.scale.setScalar(s0 * (k < 0.15 ? k / 0.15 : k > 0.9 ? 1 + (k - 0.9) * 6 : 1));
        if (k >= 1) {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: s.starTex, color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
          sp.scale.setScalar(s0 * 1.6); sp.position.copy(m.position); scene.add(sp); st.mats.push(sp.material);
          st.parts.push({ m: sp, v: new THREE.Vector3(), life: 0, grav: 0, grow: 2, fade: true, ttl: 0.18 });
          st.onMiniPop?.();
          scene.remove(m); st.parts.splice(i, 1); continue;
        }
      }
      if (o.drag) o.v.multiplyScalar(Math.max(0, 1 - o.drag * dt));
      o.v.y -= (o.grav ?? 10) * dt;
      m.position.addScaledVector(o.v, dt);
      if (m.position.y < 0.03 && o.v.y < 0) { m.position.y = 0.03; o.v.set(o.v.x * 0.4, -o.v.y * 0.25, o.v.z * 0.4); }
      if (o.spin) { m.rotation.x += o.spin.x * dt; m.rotation.y += o.spin.y * dt; m.rotation.z += o.spin.z * dt; }
      const k = o.life / o.ttl;
      if (o.grow) m.scale.setScalar((m.userData.s0 ??= m.scale.x) * (1 + o.grow * k));
      if (o.shrink) m.scale.multiplyScalar(Math.max(0, 1 - o.shrink * dt * 2));
      if (o.fade && m.material) m.material.opacity = Math.max(0, 1 - k) * (o.twinkle ? 0.6 + 0.4 * Math.sin(o.life * 40) : 1);
      if (o.twinkle) m.material.rotation += dt * 5;
      if (k >= 1) { scene.remove(m); st.parts.splice(i, 1); }
    }
    if (st.burst && p > 1.1 && !st.parts.length) api.dispose();
  }
  return api;
}
