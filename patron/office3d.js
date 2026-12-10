// L'Œil du Patron — vue 3D du bureau, façon maquette posée sur un tapis de découpe
// (même esprit que l'Office Designer & Seating Planner).
// Le jeu reste en 2D (unités du plan) : ce module ne fait que dessiner son état.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const S = 0.02;            // 1 unité du plan = 2 cm
const TAU = Math.PI * 2;

const PAL = {
  bg: '#e4e8e5', mat: '#2b6a5a', matLine: '#3b7a69', matMajor: '#4f8c7b',
  slab: '#e7e8e4', slabEdge: '#cfd3ce', concrete: '#d6d9d5', corridor: '#dfe1dc',
  zoneA: '#efd9d4', zoneAline: '#d9776f', zoneB: '#e2dbeb', zoneBline: '#8f72b5',
  cafe: '#d2ad82', cafeLine: '#b58c5f', meet: '#d8e8e2', meetLine: '#7fb3a4', boss: '#d9e3ec', bossLine: '#7f9fc0',
  wall: '#f7f6f2', wallTop: '#e3e2dc', glass: '#6c8c99', frame: '#f4f4f1',
  oak: '#e2c49c', oakDark: '#c9a57a', white: '#f6f6f3', grey: '#c9cdd0', dark: '#2a2f35', black: '#1d2126',
  sage: '#a8c6ab', sageDark: '#8fb294', felt: '#93b5a0', walnut: '#6d4630', walnutLight: '#83583d',
  leaf: '#4f9e5c', leaf2: '#3d8a4c', leaf3: '#69b36f', pot: '#f0ebe3', terracotta: '#c8774f',
  sofa: '#3a8d84', sofaLight: '#4fa59b', blueChair: '#2f5aa8', rug: '#a63a46', gold: '#d6b25b', mustard: '#e0b44c',
  cardboard: '#c49a64', cardboardDark: '#9c7446', pants: ['#2f3540', '#3b4a5e', '#5a4b3c', '#26303b', '#4a4f57'],
};

export function createOffice3D(o) {
  const { canvas, W, H, WALLS, FURN, CUBES, ZONES } = o;
  const X = x => (x - W / 2) * S, Z = y => (y - H / 2) * S;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PAL.bg);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.5, 500);

  // ---------- lumières ----------
  scene.add(new THREE.HemisphereLight('#ffffff', '#aeb8b2', 1.9));
  const sun = new THREE.DirectionalLight('#fffaf0', 2.3);
  sun.position.set(-9, 22, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 13, bottom: -13, near: 1, far: 60 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const fill = new THREE.DirectionalLight('#dfe9ff', 0.55); fill.position.set(10, 8, -6); scene.add(fill);

  // ---------- matériaux & géométries ----------
  const mats = new Map();
  function mat(color, opt = {}) {
    const k = color + '|' + (opt.r ?? '') + '|' + (opt.m ?? '') + '|' + (opt.t ?? '') + '|' + (opt.e ?? '');
    if (!mats.has(k)) mats.set(k, new THREE.MeshStandardMaterial({
      color, roughness: opt.r ?? 0.82, metalness: opt.m ?? 0, transparent: opt.t !== undefined, opacity: opt.t ?? 1,
      emissive: opt.e || '#000000', depthWrite: opt.t === undefined,
    }));
    return mats.get(k);
  }
  const geoCache = new Map();
  const cached = (k, f) => { if (!geoCache.has(k)) geoCache.set(k, f()); return geoCache.get(k); };
  const BOX = new THREE.BoxGeometry(1, 1, 1);
  const rboxGeo = (w, h, d, r) => cached(`rb${w.toFixed(3)},${h.toFixed(3)},${d.toFixed(3)},${r}`, () => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2) * 0.999));
  const cylGeo = (rt, rb, h, seg = 18) => cached(`cy${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
  const sphGeo = (r, seg = 14) => cached(`sp${r},${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(8, seg - 4)));

  // Le décor fixe est fusionné par matériau : quelques dizaines d'appels de dessin au lieu de centaines.
  const batches = new Map();
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
  function put(geo, material, x, y, z, ry = 0, opt = {}) {
    _e.set(opt.rx || 0, ry, opt.rz || 0); _q.setFromEuler(_e);
    _m.compose(_v.set(x, y, z), _q, _s.set(opt.sx || 1, opt.sy || 1, opt.sz || 1));
    const g = (geo.index ? geo.toNonIndexed() : geo.clone());
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    g.applyMatrix4(_m);
    const key = material.uuid + (opt.noShadow ? '-ns' : '');
    if (!batches.has(key)) batches.set(key, { material, geos: [], cast: !opt.noShadow });
    batches.get(key).geos.push(g);
  }
  const box = (m, w, h, d, x, y, z, ry = 0, opt = {}) => put(BOX, m, x, y, z, ry, { ...opt, sx: w, sy: h, sz: d });
  const rbox = (m, w, h, d, r, x, y, z, ry = 0, opt = {}) => put(rboxGeo(w, h, d, r), m, x, y, z, ry, opt);
  const cyl = (m, rt, rb, h, x, y, z, opt = {}) => put(cylGeo(rt, rb, h, opt.seg || 18), m, x, y, z, opt.ry || 0, opt);
  const sph = (m, r, x, y, z, opt = {}) => put(sphGeo(r, opt.seg || 14), m, x, y, z, opt.ry || 0, opt);
  function flush() {
    for (const b of batches.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(b.geos, false), b.material);
      mesh.castShadow = b.cast; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      b.geos.forEach(g => g.dispose());
    }
    batches.clear();
  }
  function mesh(geo, m, parent, x = 0, y = 0, z = 0, cast = true) {
    const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = cast; me.receiveShadow = true;
    if (parent) parent.add(me); return me;
  }
  // rectangle du plan -> boîte posée au sol
  const rectBox = (m, r, h, y0 = 0, opt) => box(m, r.w * S, h, r.h * S, X(r.x + r.w / 2), y0 + h / 2, Z(r.y + r.h / 2), 0, opt);

  // ---------- textures ----------
  function canvasTex(w, h, draw, repeat) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    return t;
  }
  // tapis de découpe : carreaux de 1 m, trait plus marqué tous les 5 m
  const MAT_W = 74, MAT_D = 52;
  const matTex = canvasTex(1024, 1024, (c, w) => {
    c.fillStyle = PAL.mat; c.fillRect(0, 0, w, w);
    const step = w / 10;
    for (let i = 0; i <= 10; i++) {
      const major = i % 5 === 0;
      c.fillStyle = major ? PAL.matMajor : PAL.matLine;
      const lw = major ? 5 : 2.4;
      c.fillRect(i * step - lw / 2, 0, lw, w); c.fillRect(0, i * step - lw / 2, w, lw);
    }
  }, [MAT_W / 10, MAT_D / 10]);
  const planks = canvasTex(512, 512, (c, w) => {
    c.fillStyle = PAL.cafe; c.fillRect(0, 0, w, w);
    const ph = w / 8;
    for (let r = 0; r < 8; r++) {
      const off = (r % 2) * w / 3;
      c.fillStyle = r % 3 === 0 ? 'rgba(255,255,255,.05)' : r % 3 === 1 ? 'rgba(0,0,0,.035)' : 'rgba(0,0,0,0)';
      c.fillRect(0, r * ph, w, ph);
      c.fillStyle = PAL.cafeLine; c.globalAlpha = .45; c.fillRect(0, r * ph, w, 2);
      for (let x = off; x < w + w; x += w / 1.5) c.fillRect(x % w, r * ph, 2, ph);
      c.globalAlpha = 1;
    }
  }, [3, 3]);
  const carpet = (base, line) => canvasTex(256, 256, (c, w) => {
    c.fillStyle = base; c.fillRect(0, 0, w, w);
    c.strokeStyle = line; c.globalAlpha = .18; c.lineWidth = 2;
    for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * w / 4, 0); c.lineTo(i * w / 4, w); c.moveTo(0, i * w / 4); c.lineTo(w, i * w / 4); c.stroke(); }
  }, [4, 3]);

  // ---------- sol : tapis + dalle du bâtiment ----------
  {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(MAT_W, MAT_D), new THREE.MeshStandardMaterial({ map: matTex, roughness: .95 }));
    m.rotation.x = -Math.PI / 2; m.position.y = -0.26; m.receiveShadow = true; scene.add(m);
    box(mat(PAL.slabEdge), W * S + 0.24, 0.24, H * S + 0.24, 0, -0.13, 0);
    box(mat(PAL.slab), W * S + 0.12, 0.02, H * S + 0.12, 0, -0.005, 0, 0, { noShadow: true });
  }
  // sols des pièces
  const floor = (m, x0, y0, x1, y1, y = 0.012) => box(m, (x1 - x0) * S, 0.012, (y1 - y0) * S, X((x0 + x1) / 2), y, Z((y0 + y1) / 2), 0, { noShadow: true });
  floor(mat(PAL.concrete), 24, 24, W - 24, 456);
  floor(mat(PAL.corridor), 24, 404, W - 24, 456, 0.014);
  {
    const cafeM = new THREE.MeshStandardMaterial({ map: planks, roughness: .8 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(416 * S, 0.012, 304 * S), cafeM);
    m.position.set(X(24 + 208), 0.013, Z(472 + 152)); m.receiveShadow = true; scene.add(m);
    const meetM = new THREE.MeshStandardMaterial({ map: carpet(PAL.meet, PAL.meetLine), roughness: .95 });
    const m2 = new THREE.Mesh(new THREE.BoxGeometry(368 * S, 0.012, 304 * S), meetM);
    m2.position.set(X(456 + 184), 0.013, Z(472 + 152)); m2.receiveShadow = true; scene.add(m2);
    const bossM = new THREE.MeshStandardMaterial({ map: carpet(PAL.boss, PAL.bossLine), roughness: .95 });
    const m3 = new THREE.Mesh(new THREE.BoxGeometry(416 * S, 0.012, 304 * S), bossM);
    m3.position.set(X(840 + 208), 0.013, Z(472 + 152)); m3.receiveShadow = true; scene.add(m3);
  }
  // zones des open spaces, teintées et bordées de pointillés comme les équipes du planner
  function dashRect(m, x0, y0, x1, y1, y = 0.03) {
    const dash = 0.26, gap = 0.16, th = 0.06;
    const edge = (ax, az, bx, bz) => {
      const L = Math.hypot(bx - ax, bz - az), n = Math.floor((L + gap) / (dash + gap)), ux = (bx - ax) / L, uz = (bz - az) / L;
      const used = n * dash + (n - 1) * gap, s0 = (L - used) / 2;
      for (let i = 0; i < n; i++) {
        const c = s0 + i * (dash + gap) + dash / 2;
        box(m, Math.abs(ux) > .5 ? dash : th, 0.006, Math.abs(ux) > .5 ? th : dash, ax + ux * c, y, az + uz * c, 0, { noShadow: true });
      }
    };
    const a = X(x0), b = X(x1), c = Z(y0), d = Z(y1);
    edge(a, c, b, c); edge(a, d, b, d); edge(a, c, a, d); edge(b, c, b, d);
  }
  floor(mat(PAL.zoneA), 34, 32, 624, 396, 0.02);
  floor(mat(PAL.zoneB), 656, 32, 1246, 396, 0.02);
  dashRect(mat(PAL.zoneAline), 34, 32, 624, 396);
  dashRect(mat(PAL.zoneBline), 656, 32, 1246, 396);
  // tapis : rouge et or dans le bureau du patron, rond et moutarde au café
  box(mat(PAL.gold), 300 * S, 0.01, 190 * S, X(1050), 0.024, Z(655), 0, { noShadow: true });
  box(mat(PAL.rug), 284 * S, 0.012, 174 * S, X(1050), 0.026, Z(655), 0, { noShadow: true });
  cyl(mat(PAL.mustard), 1.5, 1.5, 0.012, X(150), 0.024, Z(668), { noShadow: true, seg: 40 });

  // ---------- murs ----------
  const wallM = mat(PAL.wall), wallTopM = mat(PAL.wallTop), glassM = mat(PAL.glass, { r: .25, m: .15 }), frameM = mat(PAL.frame);
  const INNER_H = 1.15, TALL_H = 2.75, LOW_H = 0.34;
  for (const r of WALLS.slice(4)) {
    rectBox(wallM, r, INNER_H);
    box(wallTopM, r.w * S + 0.004, 0.02, r.h * S + 0.004, X(r.x + r.w / 2), INNER_H + 0.01, Z(r.y + r.h / 2), 0, { noShadow: true });
  }
  // en vue patron, les murs intérieurs montent jusqu'au plafond : on ne voit pas par-dessus ce qui bloque le regard
  const innerTall = new THREE.Group(); innerTall.visible = false; scene.add(innerTall);
  for (const r of WALLS.slice(4)) {
    mesh(BOX, wallM, innerTall, X(r.x + r.w / 2), TALL_H / 2, Z(r.y + r.h / 2)).scale.set(r.w * S + .008, TALL_H, r.h * S + .008);
    mesh(BOX, wallTopM, innerTall, X(r.x + r.w / 2), TALL_H + .01, Z(r.y + r.h / 2), false).scale.set(r.w * S + .012, .02, r.h * S + .012);
  }
  // murs extérieurs : hauts (avec fenêtres) côté opposé à la caméra, coupés bas côté caméra
  const outer = WALLS.slice(0, 4).map((r, i) => {
    const n = [[0, -1], [0, 1], [-1, 0], [1, 0]][i];
    const mk = h => {
      const g = new THREE.Group();
      mesh(BOX, wallM, g, X(r.x + r.w / 2), h / 2, Z(r.y + r.h / 2)).scale.set(r.w * S, h, r.h * S);
      mesh(BOX, wallTopM, g, X(r.x + r.w / 2), h + 0.01, Z(r.y + r.h / 2), false).scale.set(r.w * S + .004, .02, r.h * S + .004);
      scene.add(g); return g;
    };
    const tall = mk(TALL_H), low = mk(LOW_H);
    // fenêtres sur la face intérieure du mur haut
    const horiz = r.w > r.h;
    const len = (horiz ? r.w : r.h) - 80, start = (horiz ? r.x : r.y) + 40;
    const pane = 1.5, gap = 0.42, count = Math.floor((len * S + gap) / (pane + gap));
    const used = count * pane + (count - 1) * gap, s0 = start * S + (len * S - used) / 2;
    const face = horiz ? (n[1] < 0 ? Z(r.y + r.h) + 0.02 : Z(r.y) - 0.02) : (n[0] < 0 ? X(r.x + r.w) + 0.02 : X(r.x) - 0.02);
    for (let k = 0; k < count; k++) {
      const c = s0 + k * (pane + gap) + pane / 2 - (horiz ? W : H) / 2 * S;
      const px = horiz ? c : face, pz = horiz ? face : c;
      const g = mesh(BOX, glassM, tall, px, 1.62, pz, false); g.scale.set(horiz ? pane : .03, 1.55, horiz ? .03 : pane);
      const mu = mesh(BOX, frameM, tall, px + (horiz ? 0 : (n[0] < 0 ? .012 : -.012)), 1.62, pz + (horiz ? (n[1] < 0 ? .012 : -.012) : 0), false);
      mu.scale.set(horiz ? .05 : .03, 1.55, horiz ? .03 : .05);
      const sill = mesh(BOX, frameM, tall, px, .82, pz, false); sill.scale.set(horiz ? pane + .08 : .07, .04, horiz ? .07 : pane + .08);
    }
    return { n, tall, low };
  });

  // ---------- mobilier ----------
  const oakM = mat(PAL.oak), whiteM = mat(PAL.white), darkM = mat(PAL.dark, { r: .5 }), blackM = mat(PAL.black, { r: .6 }),
    greyM = mat(PAL.grey, { r: .5, m: .3 }), sageM = mat(PAL.sage), metalM = mat('#b9bec4', { r: .35, m: .6 });
  function officeChair(x, y, face, m = blackM, big = false) { // x,y : centre de l'assise (plan), face : vers où l'on regarde
    const cx = X(x), cz = Z(y), bx = -Math.cos(face), bz = -Math.sin(face), ry = -face;
    const k = big ? 1.15 : 1;
    cyl(greyM, .26 * k, .28 * k, .04, cx, .06, cz, { seg: 5 });
    cyl(metalM, .025, .025, .32, cx, .24, cz, { seg: 8 });
    rbox(m, .46 * k, .08, .46 * k, .03, cx, .44, cz, ry);
    rbox(m, .07, (big ? .72 : .5), .44 * k, .03, cx + bx * .24 * k, (big ? .88 : .74), cz + bz * .24 * k, ry);
  }
  function plainChair(x, y, face, m) {
    const cx = X(x), cz = Z(y), ry = -face, bx = -Math.cos(face), bz = -Math.sin(face);
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const lx = a * .17, lz = b * .17, rx = lx * Math.cos(-ry) - lz * Math.sin(-ry), rz = lx * Math.sin(-ry) + lz * Math.cos(-ry);
      cyl(metalM, .015, .015, .44, cx + rx, .22, cz + rz, { seg: 6 });
    }
    rbox(m, .42, .06, .42, .025, cx, .46, cz, ry);
    rbox(m, .06, .36, .4, .025, cx + bx * .2, .68, cz + bz * .2, ry);
  }
  function plant(x, y, size = 1, kind = 0) {
    const cx = X(x), cz = Z(y);
    cyl(mat(kind === 1 ? PAL.terracotta : PAL.pot), .2 * size, .15 * size, .38 * size, cx, .19 * size, cz);
    cyl(mat('#5b4532'), .18 * size, .18 * size, .02, cx, .38 * size, cz, { noShadow: true });
    if (kind === 2) { // plante serpent : feuilles droites
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4, r = .05 + (i % 3) * .03, h = (.55 + (i * 37 % 5) * .08) * size;
        box(mat(i % 2 ? PAL.leaf : PAL.leaf2), .05, h, .015, cx + Math.cos(a) * r, .38 * size + h / 2, cz + Math.sin(a) * r, a, { rz: Math.cos(a) * .12 });
      }
      return;
    }
    const leaves = [[0, .78, 0, .26], [.14, .66, .08, .2], [-.13, .7, -.06, .21], [.04, .92, -.12, .18], [-.06, .58, .15, .17], [.1, .86, .12, .16]];
    leaves.forEach(([lx, ly, lz, r], i) => sph(mat(i % 3 === 0 ? PAL.leaf : i % 3 === 1 ? PAL.leaf2 : PAL.leaf3), r * size, cx + lx * size, ly * size, cz + lz * size, { seg: 10 }));
  }

  // postes de travail
  for (const c of CUBES) {
    const d = c.desk, dx = X(d.x + d.w / 2), dz = Z(d.y + d.h / 2), back = c.row === 1 ? -1 : 1; // côté mur du bureau
    rbox(oakM, d.w * S, .045, d.h * S, .012, dx, .735, dz);
    for (const sx of [-1, 1]) box(whiteM, .04, .71, d.h * S - .06, dx + sx * (d.w * S / 2 - .05), .355, dz);
    box(whiteM, d.w * S - .1, .05, .04, dx, .64, dz + back * (d.h * S / 2 - .05));
    // séparateur vert sur le bord arrière, comme les bureaux bench du planner
    rbox(sageM, d.w * S, .34, .035, .012, dx, .93, dz + back * (d.h * S / 2 + .005));
    // écran : pied, dos, cadre
    const m = c.mon, mx = X(m.x + m.w / 2), mz = Z(m.y + m.h / 2) + back * .04;
    box(darkM, .2, .015, .14, mx, .765, mz);
    box(darkM, .04, .2, .03, mx, .86, mz + back * .02);
    rbox(blackM, .66, .4, .035, .01, mx, 1.06, mz);
    const kb = c.kb; rbox(mat('#e4e6e8'), kb.w * S, .02, kb.h * S + .02, .006, X(kb.x + kb.w / 2), .77, Z(kb.y + kb.h / 2) - back * .02);
    rbox(mat('#e4e6e8'), .05, .02, .08, .01, X(kb.x + kb.w) + .14, .77, Z(kb.y + kb.h / 2));
    cyl(mat('#ffffff', { r: .3 }), .04, .035, .1, X(d.x + d.w - 10), .81, Z(d.y + d.h / 2));
    cyl(mat('#6b3b17'), .034, .034, .005, X(d.x + d.w - 10), .86, Z(d.y + d.h / 2), { noShadow: true });
    officeChair(c.seat.x, c.seat.y + (c.row === 1 ? 6 : -6), c.face);
  }
  // coin café
  for (const f of FURN) {
    const cx = X(f.x + f.w / 2), cz = Z(f.y + f.h / 2), w = f.w * S, dd = f.h * S;
    switch (f.t) {
      case 'coffee':
        rbox(mat('#9dbfa8'), w, .86, dd, .02, cx, .43, cz);
        box(whiteM, w + .02, .04, dd + .02, cx, .88, cz);
        rbox(mat('#30343a', { r: .4, m: .3 }), .42, .42, .34, .03, cx - .1, 1.11, cz + .02);
        box(metalM, .3, .08, .05, cx - .1, 1.0, cz + .2);
        sph(mat('#ff4d4d', { e: '#ff2020' }), .02, cx + .06, 1.24, cz + .19, { seg: 8 });
        cyl(mat('#ffffff', { r: .3 }), .04, .035, .09, cx + .26, .945, cz + .1);
        cyl(mat('#ffffff', { r: .3 }), .04, .035, .09, cx + .26, .945, cz - .08);
        break;
      case 'water':
        rbox(mat('#eceff1'), .36, .95, .36, .04, cx, .475, cz);
        cyl(mat('#7cc4ff', { r: .1, t: .75 }), .13, .13, .4, cx, 1.17, cz);
        box(mat('#5a6570'), .12, .06, .04, cx, .7, cz + .18);
        break;
      case 'sofa': {
        const base = mat(PAL.sofa), light = mat(PAL.sofaLight);
        rbox(base, w, .4, dd, .05, cx, .24, cz);
        rbox(base, w, .5, .22, .06, cx, .55, cz + dd / 2 - .11);
        rbox(base, .22, .56, dd, .06, cx - w / 2 + .11, .3, cz);
        rbox(base, .22, .56, dd, .06, cx + w / 2 - .11, .3, cz);
        for (let i = 0; i < 3; i++) rbox(light, (w - .5) / 3 - .04, .13, dd - .26, .05, cx - (w - .5) / 3 + i * (w - .5) / 3, .49, cz - .08);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(darkM, .03, .03, .06, cx + sx * (w / 2 - .1), .03, cz + sz * (dd / 2 - .1), { seg: 8 });
        break;
      }
      case 'table':
        rbox(oakM, w, .05, dd, .02, cx, .42, cz);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(whiteM, .025, .025, .4, cx + sx * (w / 2 - .1), .2, cz + sz * (dd / 2 - .08), { seg: 8 });
        cyl(mat('#ffffff', { r: .3 }), .04, .035, .09, X(f.x + 18), .49, cz);
        cyl(mat('#f0b429'), .12, .12, .03, X(f.x + f.w - 20), .46, cz - .06, { seg: 20 });
        break;
      case 'babyfoot': {
        const wood = mat('#7a4c2a');
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(wood, .08, .72, .08, cx + sx * (w / 2 - .12), .36, cz + sz * (dd / 2 - .1));
        rbox(wood, w, .26, dd, .03, cx, .84, cz);
        box(mat('#2e8b57'), w - .16, .01, dd - .16, cx, .975, cz, 0, { noShadow: true });
        box(mat('#ffffff'), .02, .012, dd - .2, cx, .98, cz, 0, { noShadow: true });
        for (let i = 1; i < 6; i++) {
          const rx = X(f.x + i * f.w / 6);
          cyl(metalM, .012, .012, dd + .5, rx, 1.02, cz, { rx: Math.PI / 2, seg: 6 });
          for (let p = -1; p <= 1; p += (i % 2 ? 1 : 2)) box(mat(i < 3 || i === 4 ? '#d64545' : '#3a6fd6'), .05, .14, .04, rx, .97, cz + p * .22);
          box(mat('#222'), .06, .06, .06, rx, 1.02, cz + (i % 2 ? 1 : -1) * (dd / 2 + .3));
        }
        break;
      }
      case 'plant': plant(f.x + f.w / 2, f.y + f.h / 2, 1.05, (Math.round(f.x) % 3)); break;
      case 'meeting': {
        rbox(oakM, w, .06, dd, .45, cx, .74, cz);
        for (const sx of [-1, 1]) box(whiteM, .1, .7, dd * .5, cx + sx * w * .3, .36, cz);
        box(whiteM, w * .62, .06, .1, cx, .5, cz);
        const bc = mat(PAL.blueChair);
        for (let i = 0; i < 5; i++) {
          plainChair(f.x + 30 + i * 45, f.y - 14, Math.PI / 2, bc);
          plainChair(f.x + 30 + i * 45, f.y + f.h + 14, -Math.PI / 2, bc);
        }
        plainChair(f.x - 14, f.y + f.h / 2, 0, bc); plainChair(f.x + f.w + 14, f.y + f.h / 2, Math.PI, bc);
        box(whiteM, .3, .01, .22, X(f.x + 53), .775, Z(f.y + 39)); box(whiteM, .3, .01, .22, X(f.x + 163), .775, Z(f.y + 61));
        rbox(blackM, .9, .03, .55, .02, cx, .785, cz + .02);
        break;
      }
      case 'bossdesk': {
        const wal = mat(PAL.walnut, { r: .55 }), wl = mat(PAL.walnutLight, { r: .55 });
        rbox(wal, w, .06, dd, .02, cx, .77, cz);
        box(wl, w - .1, .7, .06, cx, .38, cz - dd / 2 + .06);
        for (const sx of [-1, 1]) box(wl, .5, .72, dd - .06, cx + sx * (w / 2 - .27), .36, cz);
        box(darkM, .25, .015, .16, cx, .81, cz - .05); box(darkM, .04, .22, .03, cx, .92, cz - .05);
        rbox(blackM, .9, .46, .04, .012, cx, 1.14, cz - .07);
        box(mat(PAL.gold, { r: .35, m: .5 }), .55, .1, .06, cx, .85, cz - dd / 2 + .2, 0, { rx: -.5 });
        rbox(mat('#222'), .3, .07, .24, .02, X(f.x + 25), .83, Z(f.y + 37));
        officeChair(1050, 694, -Math.PI / 2, mat('#25282c', { r: .45 }), true);
        plant(1236, 760, .8, 0);
        break;
      }
      case 'assistdesk':
        rbox(oakM, w, .045, dd, .012, cx, .735, cz);
        for (const sx of [-1, 1]) box(whiteM, .04, .71, dd - .06, cx + sx * (w / 2 - .05), .355, cz);
        rbox(blackM, .56, .34, .03, .01, cx, 1.0, cz - .14);
        box(darkM, .04, .18, .03, cx, .83, cz - .16);
        rbox(mat('#e4e6e8'), .4, .02, .14, .006, cx, .77, cz + .08);
        officeChair(904, 552, -Math.PI / 2);
        break;
      case 'printer':
        rbox(mat('#e3e6e9', { r: .5 }), w, .95, dd, .04, cx, .475, cz);
        box(mat('#6f7780'), w - .12, .06, dd - .16, cx, .96, cz);
        box(whiteM, .4, .03, .3, cx, .76, cz + dd / 2 - .05, 0, { noShadow: true });
        sph(mat('#37d67a', { e: '#20c060' }), .02, cx + w / 2 - .08, .9, cz + dd / 2 - .01, { seg: 8 });
        break;
    }
  }
  // un peu de vie en plus : étagère et lampadaire au café, plantes aux angles des open spaces
  rbox(mat('#f1efe9'), .9, 1.7, .32, .03, X(410), .85, Z(492));
  for (let i = 0; i < 3; i++) box(oakM, .82, .03, .3, X(410), .4 + i * .5, Z(492));
  for (let i = 0; i < 6; i++) box(mat(['#d9776f', '#3a86ff', '#f0b429', '#2ec4b6', '#8f72b5', '#e4572e'][i]), .07, .26, .2, X(410) - .3 + i * .11, .56 + (i % 2) * .5, Z(492));
  plant(612, 46, .9, 2); plant(668, 46, .9, 2); plant(612, 386, .8, 0); plant(668, 386, .8, 0);
  flush();

  // ---------- éléments animés par poste ----------
  const SCREEN = (() => {
    const mk = (draw) => { const t = canvasTex(128, 80, draw); return new THREE.MeshBasicMaterial({ map: t }); };
    const work = mk((c, w, h) => {
      c.fillStyle = '#eef4ff'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#2f6fe0'; c.fillRect(8, 8, 70, 7);
      c.fillStyle = '#9db8ee'; for (let i = 0; i < 5; i++) c.fillRect(8, 22 + i * 10, 40 + (i * 37 % 60), 5);
      c.fillStyle = '#37d67a'; c.fillRect(w - 24, 8, 16, 12);
    });
    const gameCv = document.createElement('canvas'); gameCv.width = 128; gameCv.height = 80;
    const gameTex = new THREE.CanvasTexture(gameCv); gameTex.colorSpace = THREE.SRGBColorSpace;
    const game = new THREE.MeshBasicMaterial({ map: gameTex });
    const video = mk((c, w, h) => {
      c.fillStyle = '#0d0d0d'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#ff2d2d'; c.beginPath(); c.roundRect(w / 2 - 22, h / 2 - 15, 44, 30, 8); c.fill();
      c.fillStyle = '#fff'; c.beginPath(); c.moveTo(w / 2 - 7, h / 2 - 9); c.lineTo(w / 2 + 10, h / 2); c.lineTo(w / 2 - 7, h / 2 + 9); c.fill();
      c.fillStyle = '#444'; c.fillRect(6, h - 8, w - 12, 3); c.fillStyle = '#ff2d2d'; c.fillRect(6, h - 8, 50, 3);
    });
    const idle = mk((c, w, h) => { c.fillStyle = '#0c1a2e'; c.fillRect(0, 0, w, h); c.fillStyle = '#3a6ea5'; c.beginPath(); c.arc(70, 34, 6, 0, TAU); c.fill(); });
    const shield = mk((c, w, h) => {
      c.fillStyle = '#0b0d12'; c.fillRect(0, 0, w, h);
      c.font = '40px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('🛡️', w / 2, h / 2 + 2);
    });
    const off = new THREE.MeshBasicMaterial({ color: '#15181d' });
    let gT = 0;
    function tick(t) {
      if (t - gT < .09) return; gT = t;
      const c = gameCv.getContext('2d'); c.fillStyle = '#1b0f38'; c.fillRect(0, 0, 128, 80);
      for (let i = 0; i < 6; i++) { c.fillStyle = `hsl(${(t * 120 + i * 60) % 360},90%,60%)`; c.fillRect(10 + i * 19, 20 + (Math.sin(t * 7 + i) + 1) * 18, 13, 13); }
      c.fillStyle = '#7cff8c'; c.fillRect(0, 70, 128, 10);
      gameTex.needsUpdate = true;
    }
    return { work, game, video, idle, shield, off, tick };
  })();
  const glowM = new THREE.MeshBasicMaterial({ color: '#46dcff', transparent: true, opacity: 0, depthWrite: false });
  const feltM = mat(PAL.felt, { r: .95 }), feltTop = mat(PAL.sageDark, { r: .9 });
  const cardM = mat(PAL.cardboard, { r: .95 }), cardDark = mat(PAL.cardboardDark, { r: .95 });
  const mirrorM = mat('#cfe3ee', { r: .1, m: .7 }), mirrorFlash = mat('#ffffff', { e: '#ffffff' });
  const waM = mat('#25d366', { e: '#0d7a36' }), waFlash = mat('#9dffb9', { e: '#6dff99' });
  const cubeFx = CUBES.map(c => {
    const back = c.row === 1 ? -1 : 1, m = c.mon, mx = X(m.x + m.w / 2), mz = Z(m.y + m.h / 2) + back * .04;
    const front = -back; // l'écran regarde vers la chaise
    const screen = mesh(new THREE.PlaneGeometry(.6, .34), SCREEN.off, scene, mx, 1.065, mz + front * .019, false);
    screen.rotation.y = front > 0 ? 0 : Math.PI;
    const glow = mesh(new THREE.PlaneGeometry(.76, .5), glowM, scene, mx, 1.06, mz - front * .022, false);
    glow.rotation.y = screen.rotation.y; glow.renderOrder = 1;
    const mirror = new THREE.Group(); scene.add(mirror);
    mesh(cylGeo(.008, .008, .16, 6), metalM, mirror, mx + .4, 1.12, mz, false).rotation.z = Math.PI / 2;
    const mir = mesh(cylGeo(.075, .075, .02, 18), mirrorM, mirror, mx + .5, 1.12, mz + front * .02, false); mir.rotation.x = Math.PI / 2;
    const phone = new THREE.Group(); scene.add(phone);
    const d = c.desk;
    mesh(BOX, blackM, phone, X(d.x + 10), .765, Z(d.y + d.h / 2), false).scale.set(.08, .012, .15);
    const pScreen = mesh(BOX, waM, phone, X(d.x + 10), .772, Z(d.y + d.h / 2), false); pScreen.scale.set(.065, .004, .125);
    // parois en feutre achetées par l'employé : elles « poussent » du sol
    const paroi = new THREE.Group(); scene.add(paroi);
    for (const s of c.segs) {
      const L = Math.hypot(s[2] - s[0], s[3] - s[1]) * S, horiz = Math.abs(s[2] - s[0]) > Math.abs(s[3] - s[1]);
      const p = mesh(BOX, feltM, paroi, X((s[0] + s[2]) / 2), .68, Z((s[1] + s[3]) / 2));
      p.scale.set(horiz ? L + .06 : .06, 1.36, horiz ? .06 : L + .06);
      const tp = mesh(BOX, feltTop, paroi, p.position.x, 1.37, p.position.z, false);
      tp.scale.set(p.scale.x + .01, .025, p.scale.z + .01);
    }
    // leurre en carton assis sur la chaise
    const decoy = new THREE.Group(); scene.add(decoy);
    decoy.position.set(X(c.seat.x), 0, Z(c.seat.y)); decoy.rotation.y = -c.face;
    mesh(BOX, cardM, decoy, 0, .78, 0).scale.set(.04, .62, .4);
    const dh = mesh(cylGeo(.15, .15, .035, 20), cardM, decoy, 0, 1.24, 0); dh.rotation.z = Math.PI / 2;
    mesh(BOX, cardDark, decoy, -.03, .55, 0, false).scale.set(.12, .14, .04);
    return { screen, glow, mirror, mir, phone, pScreen, paroi, decoy };
  });

  // ---------- personnages ----------
  const PG = {
    torso: new THREE.CapsuleGeometry(.15, .26, 6, 14), arm: new THREE.CapsuleGeometry(.05, .27, 4, 8),
    thigh: new THREE.CapsuleGeometry(.07, .28, 4, 8), shin: new THREE.CapsuleGeometry(.062, .28, 4, 8),
    head: new THREE.SphereGeometry(.15, 22, 16), hair: new THREE.SphereGeometry(.16, 22, 12, 0, TAU, 0, Math.PI * .56),
    hand: new THREE.SphereGeometry(.047, 10, 8), shoe: new THREE.BoxGeometry(.17, .06, .1), eye: new THREE.SphereGeometry(.018, 8, 6),
    tie: new THREE.BoxGeometry(.02, .26, .055), collar: new THREE.BoxGeometry(.02, .1, .12),
    phone: new THREE.BoxGeometry(.025, .15, .08), cup: new THREE.CylinderGeometry(.04, .034, .1, 10),
    band: new THREE.TorusGeometry(.165, .02, 6, 18, Math.PI), cupEar: new THREE.CylinderGeometry(.065, .065, .06, 14),
    ring: new THREE.RingGeometry(.3, .36, 40),
  };
  const eyeM = mat('#1d2126', { r: .4 }), shoeM = mat('#202326'), collarM = mat('#f4f4f4');
  function makePerson(sp) {
    const root = new THREE.Group(), hips = new THREE.Group(), torso = new THREE.Group(), neck = new THREE.Group();
    root.add(hips); hips.add(torso);
    const shirt = mat(sp.shirt, { r: .9 }), skin = mat(sp.skin, { r: .75 }), hairM = mat(sp.hair, { r: .9 }), pants = mat(sp.pants || PAL.pants[0], { r: .9 });
    const body = mesh(PG.torso, shirt, torso, 0, .29, 0); body.scale.set(.8, 1, 1);
    if (sp.tie) { mesh(PG.collar, collarM, torso, .112, .45, 0, false); mesh(PG.tie, mat(sp.tie), torso, .124, .33, 0, false); }
    neck.position.y = .57; torso.add(neck);
    mesh(PG.head, skin, neck, 0, .14, 0);
    const hair = mesh(PG.hair, hairM, neck, -.014, .155, 0); hair.rotation.z = .32;
    mesh(PG.eye, eyeM, neck, .138, .16, -.05, false); mesh(PG.eye, eyeM, neck, .138, .16, .05, false);
    const arm = (side) => {
      const sh = new THREE.Group(); sh.position.set(0, .47, side * .2); torso.add(sh);
      mesh(PG.arm, shirt, sh, 0, -.17, 0); mesh(PG.hand, skin, sh, 0, -.36, 0);
      return sh;
    };
    const shL = arm(-1), shR = arm(1);
    const leg = (side) => {
      const hp = new THREE.Group(); hp.position.set(0, 0, side * .085); hips.add(hp);
      mesh(PG.thigh, pants, hp, 0, -.2, 0);
      const kn = new THREE.Group(); kn.position.y = -.4; hp.add(kn);
      mesh(PG.shin, pants, kn, 0, -.19, 0); mesh(PG.shoe, shoeM, kn, .035, -.4, 0);
      return { hp, kn };
    };
    const L = leg(-1), R = leg(1);
    const phone = mesh(PG.phone, blackM, shR, .06, -.4, 0, false);
    const cup = mesh(PG.cup, mat('#ffffff', { r: .3 }), shR, .06, -.4, 0, false);
    const phones = new THREE.Group(); neck.add(phones);
    const band = mesh(PG.band, mat('#2a2a2a'), phones, 0, .14, 0, false); band.rotation.y = Math.PI / 2;
    for (const s of [-1, 1]) { const ce = mesh(PG.cupEar, mat('#e23b3b'), phones, 0, .14, s * .16, false); ce.rotation.x = Math.PI / 2; }
    const ring = new THREE.Mesh(PG.ring, new THREE.MeshBasicMaterial({ color: '#ee8a1e', transparent: true, opacity: .95, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = .045; ring.renderOrder = 3; root.add(ring);
    root.scale.setScalar(sp.scale || 1);
    return { root, hips, torso, neck, shL, shR, L, R, phone, cup, phones, ring, last: null, walkPh: Math.random() * 10 };
  }
  function pose(P, mode, t, speed = 1) {
    let hipY = .84, lean = 0, head = 0, aL = .07, aR = .07, tL = 0, tR = 0, kL = 0, kR = 0, ph = false, cup = false;
    const sitting = mode !== 'stand' && mode !== 'walk' && mode !== 'coffee';
    if (sitting) { hipY = mode === 'sofa' ? .47 : .53; tL = tR = 1.5; kL = kR = -1.5; }
    switch (mode) {
      case 'type': { const s = Math.sin(t * 22) * .07; lean = -.08; aL = 1.22 + s; aR = 1.22 - s; head = -.08; break; }
      case 'game': { const s = Math.sin(t * 30) * .1; lean = -.2; aL = 1.3 + s; aR = 1.3 - s; head = -.05 + Math.sin(t * 9) * .05; break; }
      case 'video': lean = .24; aL = aR = .45; head = .12; break;
      case 'phone': lean = -.06; aL = .55; aR = 2.2; head = -.4; ph = true; break;
      case 'sleep': lean = -1.0 + Math.sin(t * 2) * .02; aL = aR = 1.75; head = -.15; break;
      case 'sofa': lean = .18; aL = .35; aR = 1.1; cup = true; break;
      case 'coffee': aR = 1.15; aL = .1 + Math.sin(t * 1.3) * .05; cup = true; head = Math.sin(t * .8) * .08; break;
      case 'walk': {
        P.walkPh += speed; const s = Math.sin(P.walkPh), amp = speed > .28 ? .72 : .5;
        tL = s * amp; tR = -s * amp; kL = -Math.max(0, -s) * .9; kR = -Math.max(0, s) * .9;
        aL = -s * amp * .9; aR = s * amp * .9; hipY = .84 + Math.abs(Math.cos(P.walkPh)) * .03; lean = speed > .28 ? -.12 : -.03;
        break;
      }
    }
    P.hips.position.y = hipY; P.torso.rotation.z = lean; P.neck.rotation.z = head;
    P.shL.rotation.z = aL; P.shR.rotation.z = aR;
    P.L.hp.rotation.z = tL; P.R.hp.rotation.z = tR; P.L.kn.rotation.z = kL; P.R.kn.rotation.z = kR;
    P.phone.visible = ph; P.cup.visible = cup;
  }
  const people = new Map();
  function person(key, spec) {
    let P = people.get(key);
    if (!P) { P = makePerson(spec); scene.add(P.root); people.set(key, P); }
    P.used = true; P.root.visible = true; return P;
  }
  const hashCol = s => { let h = 0; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) | 0; return PAL.pants[Math.abs(h) % PAL.pants.length]; };

  // ---------- caméras de surveillance ----------
  function makeCam(ghost, poleH = 2.05) {
    const m = ghost ? (c => mat(c, { t: .55 })) : (c => mat(c, { r: .45 }));
    const g = new THREE.Group(), head = new THREE.Group();
    mesh(cylGeo(.16, .2, .05, 16), m('#3a3f47'), g, 0, .025, 0, !ghost);
    mesh(cylGeo(.025, .025, poleH, 8), m('#c3c7cc'), g, 0, poleH / 2 + .03, 0, !ghost);
    head.position.y = poleH + .05; g.add(head);
    mesh(BOX, m('#f2f2f0'), head, .07, 0, 0, !ghost).scale.set(.3, .13, .14);
    const lens = mesh(cylGeo(.05, .055, .06, 14), m('#2a2f38'), head, .24, 0, 0, false); lens.rotation.z = Math.PI / 2;
    const glass = mesh(cylGeo(.035, .035, .01, 12), mat('#9fd3ff', { e: '#2a6a99' }), head, .275, 0, 0, false); glass.rotation.z = Math.PI / 2;
    const led = mesh(sphGeo(.022, 8), new THREE.MeshBasicMaterial({ color: '#ff3b3b' }), head, -.02, .08, 0, false);
    return { g, head, led };
  }
  const camPool = [];
  const ghostCam = makeCam(true); ghostCam.g.visible = false; scene.add(ghostCam.g);
  const xMark = new THREE.Group(); scene.add(xMark); xMark.visible = false;
  for (const r of [.78, -.78]) { const b = mesh(BOX, new THREE.MeshBasicMaterial({ color: '#ff3b3b' }), xMark, 0, .05, 0, false); b.scale.set(.6, .03, .08); b.rotation.y = r; }

  // brouilleur : boîtier + antenne + ondes au sol
  const jammer = new THREE.Group(); scene.add(jammer); jammer.position.set(X(640), 0, Z(266));
  mesh(cylGeo(.18, .18, .7, 14), whiteM, jammer, 0, .35, 0);
  mesh(BOX, mat('#2a2f38'), jammer, 0, .8, 0).scale.set(.32, .2, .22);
  mesh(cylGeo(.012, .012, .4, 6), mat('#2a2f38'), jammer, .1, 1.08, 0, false);
  const jamLed = mesh(sphGeo(.03, 8), new THREE.MeshBasicMaterial({ color: '#ff3b3b' }), jammer, -.08, .91, .11, false);
  const jamWaves = [0, 1, 2].map(() => { const r = new THREE.Mesh(new THREE.RingGeometry(.92, 1, 48), new THREE.MeshBasicMaterial({ color: '#ff5a5a', transparent: true, depthWrite: false })); r.rotation.x = -Math.PI / 2; r.position.y = .05; r.renderOrder = 3; jammer.add(r); return r; });

  // ---------- calques au sol : cônes de vision, cercles de tâches, coups de gueule ----------
  const CONE_N = 90;
  const coneVS = `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
  const coneFS = `uniform vec3 col; uniform float a0; uniform vec2 o; uniform float range; varying vec2 vP;
    void main(){ float d = clamp(length(vP - o) / range, 0.0, 1.0); float a = a0 * (1.0 - 0.72 * d * d);
      gl_FragColor = vec4(col, a);
      #include <colorspace_fragment>
    }`;
  function makeCone() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((CONE_N + 2) * 3), 3));
    const idx = []; for (let i = 1; i <= CONE_N; i++) idx.push(0, i + 1, i); g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: { col: { value: new THREE.Color() }, a0: { value: .3 }, o: { value: new THREE.Vector2() }, range: { value: 1 } },
      vertexShader: coneVS, fragmentShader: coneFS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = 2; scene.add(me); return me;
  }
  const conePool = [];
  function setCone(me, ob, col, a0) {
    const p = me.geometry.attributes.position.array, y = .05;
    p[0] = X(ob.x); p[1] = y; p[2] = Z(ob.y);
    for (let i = 0; i <= CONE_N; i++) {
      const a = ob.a - ob.half + 2 * ob.half * i / CONE_N, dx = Math.cos(a), dy = Math.sin(a), d = o.rayDist(ob.x, ob.y, dx, dy, ob.range);
      p[(i + 1) * 3] = X(ob.x + dx * d); p[(i + 1) * 3 + 1] = y; p[(i + 1) * 3 + 2] = Z(ob.y + dy * d);
    }
    me.geometry.attributes.position.needsUpdate = true;
    const u = me.material.uniforms; u.col.value.set(col); u.a0.value = a0; u.o.value.set(X(ob.x), Z(ob.y)); u.range.value = ob.range * S;
    me.visible = true;
  }
  const flatRing = (inner, color) => { const r = new THREE.Mesh(new THREE.RingGeometry(inner, 1, 64), new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false })); r.rotation.x = -Math.PI / 2; r.renderOrder = 3; scene.add(r); return r; };
  const ringPool = [];
  // cercles en pointillés autour des zones de tâches
  const dashedRingGeo = (() => {
    const parts = []; const n = 22;
    for (let i = 0; i < n; i++) parts.push(new THREE.RingGeometry(.9, 1, 6, 1, i * TAU / n, TAU / n * .6));
    return mergeGeometries(parts.map(p => p.toNonIndexed()));
  })();
  const zoneFx = {};
  for (const k of Object.keys(ZONES)) {
    const z = ZONES[k];
    const fillM = new THREE.MeshBasicMaterial({ color: '#5aa9ff', transparent: true, opacity: .16, depthWrite: false });
    const fillMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 48), fillM); fillMesh.rotation.x = -Math.PI / 2;
    const dashM = new THREE.MeshBasicMaterial({ color: '#2878e6', transparent: true, opacity: .9, depthWrite: false });
    const dash = new THREE.Mesh(dashedRingGeo, dashM); dash.rotation.x = -Math.PI / 2;
    const g = new THREE.Group(); g.add(fillMesh, dash); g.position.set(X(z.x), .06, Z(z.y)); g.scale.setScalar(z.r * S);
    fillMesh.renderOrder = dash.renderOrder = 3; g.visible = false; scene.add(g);
    zoneFx[k] = { g, fillM, dashM, dash };
  }
  // anneau de progression quand le patron fait une tâche
  const progGeoCache = [];
  const progRing = new THREE.Mesh(new THREE.RingGeometry(.5, .6, 48), new THREE.MeshBasicMaterial({ color: '#2fbf6b', transparent: true, depthWrite: false }));
  progRing.rotation.x = -Math.PI / 2; progRing.renderOrder = 4; scene.add(progRing); progRing.visible = false;
  const progBg = new THREE.Mesh(new THREE.RingGeometry(.5, .6, 48), new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity: .2, depthWrite: false }));
  progBg.rotation.x = -Math.PI / 2; progBg.renderOrder = 3; scene.add(progBg); progBg.visible = false;

  // ---------- caméra de la vue ----------
  const DEF = { yaw: .36, pitch: .98 };
  const view = { yaw: DEF.yaw, pitch: DEF.pitch, zoom: 1, fit: 30, tx: 0, tz: .5, w: 1, h: 1, mode: '3d', hfov: 1.6 };
  const fpsCam = new THREE.PerspectiveCamera(60, 1, .05, 300);
  const fog = new THREE.Fog(PAL.bg, 8, 30);
  const activeCam = () => view.mode === 'fps' ? fpsCam : camera;
  // champ de vision horizontal de la vue patron : un peu plus large que le regard, pour voir ce qui arrive sur les côtés
  const fpsHFov = half => Math.min(112, Math.max(84, (2 * half) * 180 / Math.PI + 34)) * Math.PI / 180;
  const center = { x: 0, z: .5 };
  const corners = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, 1.2]) corners.push(new THREE.Vector3(sx * (W * S / 2 + .3), y, sz * (H * S / 2 + .3)));
  const _p = new THREE.Vector3();
  function place(dist, tx, tz) {
    const cp = Math.cos(view.pitch);
    camera.position.set(tx + dist * cp * Math.sin(view.yaw), dist * Math.sin(view.pitch), tz + dist * cp * Math.cos(view.yaw));
    camera.lookAt(tx, 0, tz); camera.updateMatrixWorld();
  }
  function computeFit() {
    let lo = 5, hi = 200;
    for (let i = 0; i < 26; i++) {
      const d = (lo + hi) / 2; place(d, center.x, center.z);
      let ok = true;
      for (const c of corners) { _p.copy(c).project(camera); if (Math.abs(_p.x) > .9 || Math.abs(_p.y) > .86) { ok = false; break; } }
      if (ok) hi = d; else lo = d;
    }
    view.fit = hi;
  }
  function updCamera(focus) {
    const follow = view.zoom > 1.2 && focus;
    const tx = follow ? X(focus.x) : center.x, tz = follow ? Z(focus.y) : center.z;
    const k = view.snap ? 1 : .12; view.snap = false;
    view.tx += (tx - view.tx) * k; view.tz += (tz - view.tz) * k;
    place(view.fit / view.zoom, view.tx, view.tz);
  }
  let backWalls = '';
  function updWalls() {
    const cx = Math.sin(view.yaw), cz = Math.cos(view.yaw);
    let key = '';
    const fps = view.mode === 'fps';
    for (const w of outer) { const back = fps || w.n[0] * cx + w.n[1] * cz < -.05; w.tall.visible = back; w.low.visible = !back; key += back ? 1 : 0; }
    innerTall.visible = fps;
    backWalls = key;
  }

  // ---------- rendu ----------
  const _ray = new THREE.Raycaster(), _ndc = new THREE.Vector2(), _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _hit = new THREE.Vector3();
  const sofaSpot = p => p.y > 735 && p.x < 260;
  const LOOK = [{ x: 62, y: 499 }, { x: 114, y: 498 }, { x: 110, y: 656 }, { x: 345, y: 665 }, { x: 345, y: 665 }];
  function coffeeFacing(e) {
    if (sofaSpot(e)) return -Math.PI / 2;
    let best = null, bd = 1e9;
    for (const p of LOOK) { const d = Math.hypot(p.x - e.x, p.y - e.y); if (d < bd) { bd = d; best = p; } }
    return bd < 160 ? Math.atan2(best.y - e.y, best.x - e.x) : e.a;
  }
  function placePerson(P, x, y, a) { P.root.position.set(X(x), 0, Z(y)); P.root.rotation.y = -a; }
  function movedBy(P, x, y) { const l = P.last; P.last = { x, y }; return l ? Math.min(12, Math.hypot(x - l.x, y - l.y)) : 0; }

  function frame(t, st) {
    const { G, B, ME, evActive, atDesk, hoverE } = st;
    SCREEN.tick(t);
    for (const P of people.values()) P.used = false;
    updWalls();
    // postes
    CUBES.forEach((c, i) => {
      const fx = cubeFx[i], e = c.emp;
      let m = SCREEN.off;
      if (e) {
        if (e.prot && e.prot.ecran) m = SCREEN.shield;
        else if (e.state === 'work') m = SCREEN.work;
        else if (e.state === 'slack' && e.act === 'game') m = SCREEN.game;
        else if (e.state === 'slack' && e.act === 'video') m = SCREEN.video;
        else m = SCREEN.idle;
      }
      fx.screen.material = m;
      const pr = (e && e.prot) || {};
      fx.mirror.visible = !!pr.miroir;
      if (pr.miroir) fx.mir.material = e.icon === '🪞' && e.iconT > 0 && Math.floor(t * 12) % 2 ? mirrorFlash : mirrorM;
      fx.phone.visible = !!pr.whatsapp;
      if (pr.whatsapp) fx.pScreen.material = e.icon === '📲' && e.iconT > 0 && Math.floor(t * 10) % 2 ? waFlash : waM;
      const wa = pr.paroi ? (c.wallA ?? 1) : 0;
      fx.paroi.visible = wa > .01; fx.paroi.scale.y = Math.max(.01, wa) * (view.mode === 'fps' ? 1.45 : 1);
      fx.decoy.visible = !!(e && pr.leurre && !atDesk(e) && e.state !== 'back');
    });
    glowM.opacity = G.soft && G.scanFlash > 0 ? Math.min(.9, G.scanFlash / .6) : 0;
    // employés
    for (const e of G.emps) {
      if (!e.cube || !e.name) continue;
      const P = person(e, { shirt: e.shirt, skin: e.skin, hair: e.hair, pants: hashCol(e.name) });
      const mv = movedBy(P, e.x, e.y);
      const seated = atDesk(e) && Math.hypot(e.x - e.cube.seat.x, e.y - e.cube.seat.y) < 6;
      let mode, a = e.a;
      if (seated) { mode = e.state === 'work' ? 'type' : ({ game: 'game', video: 'video', phone: 'phone', sleep: 'sleep' })[e.act] || 'type'; a = e.cube.face; }
      else if (e.state === 'coffee') { mode = sofaSpot(e) ? 'sofa' : 'coffee'; a = coffeeFacing(e); }
      else if (mv > .05 || e.state === 'toCoffee' || e.state === 'back') mode = 'walk';
      else mode = 'stand';
      placePerson(P, e.x, e.y + (mode === 'sofa' ? 6 : 0), a);
      pose(P, mode, t + (e.ph || 0), Math.max(.06, mv * .12));
      P.phones.visible = !!(e.prot && e.prot.casque);
      const hov = hoverE === e;
      P.ring.visible = !!(e.watched || hov);
      if (P.ring.visible) { P.ring.material.color.set(hov ? '#1c8f7e' : '#ee8a1e'); P.ring.scale.setScalar(hov ? 1.12 : 1); }
    }
    // chefs adjoints
    G.chefs.forEach((c, i) => {
      const P = person('chef' + i, { shirt: '#6b2b3a', skin: '#e0ac69', hair: '#222', tie: '#ffc83d', pants: '#2b2b30', scale: 1.05 });
      const mv = movedBy(P, c.x, c.y);
      placePerson(P, c.x, c.y, c.a);
      pose(P, c.brk > 0 ? 'stand' : mv > .05 ? 'walk' : 'stand', t, mv * .12);
      if (c.brk > 0) { P.phone.visible = true; P.shR.rotation.z = 2.2; P.neck.rotation.z = -.4; }
      P.phones.visible = false; P.ring.visible = false;
    });
    // patrons
    B.forEach((b, i) => {
      const P = person('boss' + i, i ? { shirt: '#2b2350', skin: '#e0ac69', hair: '#3a2a1a', tie: '#3a86ff', pants: '#22252b', scale: 1.14 } : { shirt: '#1f2d44', skin: '#f0c8a0', hair: '#8a8a8a', tie: '#e23b3b', pants: '#1c2330', scale: 1.14 });
      const mv = movedBy(P, b.x, b.y);
      const tk = G.busy[i], atDeskTask = tk && tk.d.steps[tk.step] && tk.d.steps[tk.step].z === 'desk' && Math.hypot(b.x - 1050, b.y - 694) < 46;
      if (atDeskTask) { placePerson(P, 1050, 694, -Math.PI / 2); pose(P, 'type', t, 0); }
      else { placePerson(P, b.x, b.y, b.a); pose(P, mv > .1 ? 'walk' : 'stand', t, mv * .12); }
      P.phones.visible = false;
      P.ring.visible = true; P.ring.material.color.set(i === ME ? '#ee8a1e' : '#3a86ff'); P.ring.scale.setScalar(1.05);
      if (i === ME && view.mode === 'fps') P.root.visible = false; // on est dans sa tête
    });
    // assistante
    if (G.assist) {
      const P = person('assist', { shirt: '#b48cff', skin: '#f1c27d', hair: '#3b2416', pants: '#3b3550' });
      placePerson(P, 904, 552, -Math.PI / 2); pose(P, 'type', t, 0); P.phones.visible = false; P.ring.visible = false;
    }
    for (const P of people.values()) if (!P.used) P.root.visible = false;
    // caméras
    while (camPool.length < G.cams.length) { const c = makeCam(false); scene.add(c.g); camPool.push(c); }
    camPool.forEach((c, i) => {
      const cm = G.cams[i]; c.g.visible = !!cm; if (!cm) return;
      c.g.position.set(X(cm.x), 0, Z(cm.y)); c.head.rotation.y = -cm.a;
      c.led.material.color.set(evActive('panne') ? '#333333' : Math.floor(t * 2) % 2 ? '#ff3b3b' : '#5a1010');
    });
    // cônes de vision
    let ci = 0;
    const cone = (ob, col, a0) => { if (!conePool[ci]) conePool[ci] = makeCone(); setCone(conePool[ci++], ob, col, a0); };
    const obs = G.obs && G.obs.length ? G.obs : (!G.started ? [st.bossObs()] : []);
    for (const ob of obs) cone(ob, ob.kind === 'boss' ? (ob.bi === ME ? '#ffb21e' : '#4f93ff') : ob.kind === 'chef' ? '#ff8a2a' : '#ff4646', ob.kind === 'boss' ? (ob.bi === ME && view.mode === 'fps' ? .2 : .42) : .3);
    // pose d'une caméra
    ghostCam.g.visible = false; xMark.visible = false;
    if (G.placing) {
      const P = G.placing, mouse = st.mouse;
      let gx, gy, ga, ok = true, show = true;
      if (P.stage === 1) { show = mouse.in; gx = mouse.x; gy = mouse.y; ga = Math.atan2(300 - gy, 640 - gx); ok = st.placeValid(gx, gy); }
      else { gx = P.x; gy = P.y; ga = Math.atan2(mouse.y - gy, mouse.x - gx); }
      if (show) {
        ghostCam.g.visible = true; ghostCam.g.position.set(X(gx), 0, Z(gy)); ghostCam.head.rotation.y = -ga;
        cone({ x: gx, y: gy, a: ga, range: 250, half: 24 * Math.PI / 180 }, ok ? '#ff4646' : '#888888', ok ? .34 : .16);
        if (!ok) { xMark.visible = true; xMark.position.set(X(gx), 0, Z(gy)); }
      }
    }
    for (let i = ci; i < conePool.length; i++) conePool[i].visible = false;
    // coups de gueule
    while (ringPool.length < G.rings.length) ringPool.push(flatRing(.93, '#ffc83d'));
    ringPool.forEach((r, i) => {
      const g = G.rings[i]; r.visible = !!g; if (!g) return;
      r.position.set(X(g.x), .07, Z(g.y)); r.scale.setScalar(Math.max(.01, g.r * S)); r.material.opacity = Math.max(0, 1 - g.r / g.max);
    });
    // zones de tâches
    const byZone = {};
    for (const tk of G.tasks) { if (tk.done || !tk.d.steps[tk.step]) continue; (byZone[tk.d.steps[tk.step].z] = byZone[tk.d.steps[tk.step].z] || []).push(tk); }
    for (const k in zoneFx) {
      const fx = zoneFx[k], list = byZone[k];
      fx.g.visible = !!list; if (!list) continue;
      const urgent = list.some(tk => tk.left < 10), assist = list.every(tk => G.assist && tk.d.assist);
      const col = assist ? '#8a5cf6' : urgent ? '#e03c3c' : '#1c6f62';
      fx.dashM.color.set(col); fx.fillM.color.set(col); fx.fillM.opacity = urgent ? .2 + Math.sin(t * 8) * .06 : .14;
      fx.dash.rotation.z = t * .5;
      fx.g.scale.setScalar(ZONES[k].r * S * (1 + Math.sin(t * 5) * .04));
    }
    // progression de la tâche du patron (sur ce PC)
    const myTk = G.busy[ME], mb = B[ME];
    progRing.visible = progBg.visible = false;
    if (myTk && mb && myTk.d.steps[myTk.step]) {
      const p = Math.max(0, Math.min(1, myTk.prog / myTk.d.steps[myTk.step].h)), q = Math.round(p * 40);
      if (!progGeoCache[q]) progGeoCache[q] = new THREE.RingGeometry(.5, .6, 48, 1, Math.PI / 2, -TAU * Math.max(.001, q / 40));
      progRing.geometry = progGeoCache[q];
      const atD = myTk.d.steps[myTk.step].z === 'desk' && Math.hypot(mb.x - 1050, mb.y - 694) < 46;
      const px = atD ? 1050 : mb.x, py = atD ? 694 : mb.y;
      progRing.position.set(X(px), .08, Z(py)); progBg.position.copy(progRing.position);
      progRing.visible = progBg.visible = true;
    }
    // brouilleur
    jammer.visible = !!G.jammer;
    if (G.jammer) {
      jamLed.material.color.set(Math.floor(t * 3) % 2 ? '#ff3b3b' : '#5a1010');
      jamWaves.forEach((w, i) => { const r = ((t * .6 + i / 3) % 1); w.scale.setScalar(.3 + r * 1.2); w.material.opacity = (1 - r) * .7; });
    }
    if (view.mode === 'fps' && B[ME]) {
      // vue patron : les yeux à 1,72 m, le regard du jeu donne le cap, la souris donne aussi la hauteur
      const b = B[ME], f = st.fps || { yaw: b.a, pitch: 0, bob: 0 }, half = (st.myObs && st.myObs.half) || .5, range = (st.myObs && st.myObs.range) || 230;
      view.hfov = fpsHFov(half);
      fpsCam.fov = 2 * Math.atan(Math.tan(view.hfov / 2) / fpsCam.aspect) * 180 / Math.PI; fpsCam.updateProjectionMatrix();
      const ex = X(b.x), ez = Z(b.y), ey = 1.72 + (f.bob || 0), cp = Math.cos(f.pitch);
      fpsCam.position.set(ex, ey, ez);
      fpsCam.lookAt(ex + Math.cos(f.yaw) * cp, ey + Math.sin(f.pitch), ez + Math.sin(f.yaw) * cp);
      fpsCam.updateMatrixWorld();
      fog.color.copy(scene.background); fog.near = range * S * 1.1; fog.far = range * S * 4.2; scene.fog = fog;
      renderer.render(scene, fpsCam);
    } else {
      scene.fog = null;
      updCamera(B[ME]);
      renderer.render(scene, camera);
    }
  }

  // ---------- vignettes 3D (boutique, équipement des employés) ----------
  const TH = {
    person(sp, extra) { const P = makePerson(sp); pose(P, 'stand', 0); P.phones.visible = false; P.ring.visible = false; if (extra) extra(P); return P.root; },
    monitor(screenM) {
      const g = new THREE.Group();
      mesh(BOX, darkM, g, 0, .01, 0).scale.set(.3, .02, .2);
      mesh(BOX, darkM, g, 0, .16, -.03).scale.set(.05, .3, .04);
      mesh(rboxGeo(.72, .44, .04, .012), blackM, g, 0, .42, 0);
      const sc = mesh(new THREE.PlaneGeometry(.66, .38), screenM, g, 0, .42, .021, false);
      return g;
    },
    panel(w = .9) {
      const g = new THREE.Group();
      mesh(BOX, feltM, g, 0, .45, 0).scale.set(w, .9, .06);
      mesh(BOX, feltTop, g, 0, .91, 0, false).scale.set(w + .01, .025, .07);
      for (const sx of [-1, 1]) mesh(BOX, greyM, g, sx * (w / 2 - .08), .02, 0).scale.set(.06, .04, .3);
      return g;
    },
  };
  const spyScreen = (() => {
    const t = canvasTex(128, 80, (c, w, h) => {
      c.fillStyle = '#10151c'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#46dcff'; c.lineWidth = 3; c.strokeRect(6, 6, w - 12, h - 12);
      c.fillStyle = '#46dcff'; c.beginPath(); c.ellipse(w / 2, h / 2, 26, 14, 0, 0, TAU); c.fill();
      c.fillStyle = '#10151c'; c.beginPath(); c.arc(w / 2, h / 2, 9, 0, TAU); c.fill();
      c.fillStyle = '#ff3b3b'; c.beginPath(); c.arc(18, 18, 5, 0, TAU); c.fill();
    });
    return new THREE.MeshBasicMaterial({ map: t });
  })();
  const THUMBS = {
    cam: () => { const c = makeCam(false, .75); c.head.rotation.y = -.5; return c.g; },
    soft: () => TH.monitor(spyScreen),
    chef: () => TH.person({ shirt: '#6b2b3a', skin: '#e0ac69', hair: '#222', tie: '#ffc83d', pants: '#2b2b30' }),
    jam: () => { const g = new THREE.Group(); mesh(BOX, mat('#2a2f38'), g, 0, .1, 0).scale.set(.34, .2, .24); mesh(cylGeo(.012, .012, .42, 6), mat('#2a2f38'), g, .1, .4, 0); mesh(cylGeo(.012, .012, .3, 6), mat('#2a2f38'), g, -.1, .34, 0).rotation.z = .3; mesh(sphGeo(.03, 8), new THREE.MeshBasicMaterial({ color: '#ff3b3b' }), g, -.08, .14, .125); for (let i = 0; i < 3; i++) mesh(BOX, metalM, g, .06 - i * .05, .14, .121, false).scale.set(.03, .06, .005); return g; },
    range: () => {
      const g = new THREE.Group(), fm = mat('#22262b', { r: .4 }), lens = mat('#bfe3ff', { r: .1, t: .55 });
      for (const sx of [-1, 1]) {
        const rim = mesh(new THREE.TorusGeometry(.12, .022, 10, 28), fm, g, sx * .15, .15, 0); rim.scale.y = .82;
        const l = mesh(cylGeo(.115, .115, .01, 24), lens, g, sx * .15, .15, 0, false); l.rotation.x = Math.PI / 2; l.scale.z = .82;
        const tp = mesh(BOX, fm, g, sx * .27, .16, -.17); tp.scale.set(.02, .02, .34);
      }
      mesh(BOX, fm, g, 0, .19, 0).scale.set(.08, .02, .02);
      return g;
    },
    angle: () => {
      const g = new THREE.Group();
      const b = TH.person({ shirt: '#1f2d44', skin: '#f0c8a0', hair: '#8a8a8a', tie: '#e23b3b', pants: '#1c2330' }); b.rotation.y = -Math.PI / 2 + .5; g.add(b);
      const fan = new THREE.Mesh(new THREE.CircleGeometry(1.3, 32, -.75, 1.5), new THREE.MeshBasicMaterial({ color: '#ffb21e', transparent: true, opacity: .55, depthWrite: false }));
      // l'éventail part des pieds du patron, dans la direction où il regarde
      fan.rotation.x = -Math.PI / 2; fan.rotation.z = .5 - Math.PI / 2; fan.position.y = .01; g.add(fan);
      return g;
    },
    speed: () => {
      const g = new THREE.Group(), w = mat('#ffffff', { r: .3 });
      mesh(cylGeo(.2, .17, .025, 28), w, g, 0, .013, 0);
      mesh(cylGeo(.09, .07, .13, 24), w, g, 0, .09, 0);
      mesh(cylGeo(.082, .082, .005, 24), mat('#5b3216'), g, 0, .148, 0, false);
      const h = mesh(new THREE.TorusGeometry(.045, .014, 8, 16), w, g, .1, .095, 0); h.scale.set(1, 1.1, 1);
      mesh(BOX, mat('#e7d2b5'), g, -.06, .03, .16, false).scale.set(.09, .015, .04);
      return g;
    },
    mega: () => {
      const g = new THREE.Group(), body = mat('#f4f4f1', { r: .5 }), red = mat('#e23b3b', { r: .5 });
      const horn = mesh(new THREE.CylinderGeometry(.07, .22, .48, 24, 1, true), body, g, 0, .3, 0); horn.rotation.z = -Math.PI / 2; horn.material.side = THREE.DoubleSide;
      const band = mesh(cylGeo(.226, .226, .05, 24), red, g, .245, .3, 0); band.rotation.z = -Math.PI / 2;
      const back = mesh(cylGeo(.075, .075, .14, 18), red, g, -.3, .3, 0); back.rotation.z = -Math.PI / 2;
      mesh(BOX, mat('#2a2f35'), g, -.15, .13, 0).scale.set(.06, .22, .06);
      return g;
    },
    assist: () => TH.person({ shirt: '#b48cff', skin: '#f1c27d', hair: '#3b2416', pants: '#3b3550' }, P => { P.shR.rotation.z = 1.1; mesh(BOX, mat('#f4f1ea'), P.shR, .08, -.38, 0, false).scale.set(.24, .02, .18); }),
    hire: () => TH.person({ shirt: '#3a86ff', skin: '#e0ac69', hair: '#4a3121', pants: '#2f3540' }, P => { mesh(rboxGeo(.3, .22, .08, .02), mat('#6b3b17', { r: .6 }), P.shR, 0, -.48, 0); }),
    fouille: () => {
      const g = new THREE.Group(), dm = mat('#2a2f35', { r: .4 });
      const rim = mesh(new THREE.TorusGeometry(.17, .03, 12, 32), dm, g, 0, .24, 0); rim.rotation.y = .5;
      const gl = mesh(cylGeo(.165, .165, .01, 28), mat('#cfeaff', { r: .05, t: .5 }), g, 0, .24, 0, false); gl.rotation.order = 'YXZ'; gl.rotation.set(Math.PI / 2, .5, 0);
      const hd = mesh(cylGeo(.03, .035, .3, 12), mat('#7a4c2a', { r: .6 }), g, .14, .06, .1); hd.rotation.set(.6, .5, 1.0);
      return g;
    },
    open: () => {
      const g = TH.panel(.8);
      const hm = new THREE.Group(); hm.position.set(.12, .02, .2); hm.rotation.set(0, .4, -1.15); g.add(hm);
      mesh(cylGeo(.025, .025, .5, 10), mat('#b07a48', { r: .6 }), hm, 0, .25, 0);
      mesh(BOX, metalM, hm, 0, .52, 0).scale.set(.22, .08, .08);
      return g;
    },
    g_paroi: () => { const g = new THREE.Group(); const a = TH.panel(.8); const b = TH.panel(.6); b.rotation.y = Math.PI / 2; b.position.set(-.43, 0, .27); g.add(a, b); return g; },
    g_ecran: () => TH.monitor(SCREEN.shield),
    g_leurre: () => {
      const g = new THREE.Group();
      mesh(BOX, cardM, g, 0, .42, 0).scale.set(.38, .66, .03);
      mesh(cylGeo(.15, .15, .03, 24), cardM, g, 0, .93, 0).rotation.x = Math.PI / 2;
      mesh(BOX, cardDark, g, 0, .03, -.08).scale.set(.3, .06, .2);
      mesh(BOX, mat('#7a5528'), g, -.05, .96, .02, false).scale.set(.03, .03, .01);
      mesh(BOX, mat('#7a5528'), g, .05, .96, .02, false).scale.set(.03, .03, .01);
      return g;
    },
    g_miroir: () => {
      const g = new THREE.Group();
      mesh(BOX, greyM, g, 0, .03, 0).scale.set(.14, .06, .1);
      const arm = mesh(cylGeo(.012, .012, .3, 8), metalM, g, 0, .2, 0); arm.rotation.z = .2;
      const m = mesh(cylGeo(.12, .12, .025, 28), mat('#4b5563'), g, -.03, .4, 0); m.rotation.x = Math.PI / 2;
      mesh(cylGeo(.1, .1, .028, 28), mirrorM, g, -.03, .4, .002, false).rotation.x = Math.PI / 2;
      return g;
    },
    g_whatsapp: () => {
      const g = new THREE.Group();
      const ph = mesh(rboxGeo(.18, .36, .025, .02), blackM, g, 0, .19, 0); ph.rotation.x = -.25;
      const sc = mesh(new THREE.PlaneGeometry(.155, .31), mat('#25d366', { e: '#0d7a36' }), g, 0, .19, .0, false); sc.rotation.x = -.25; sc.position.z = .016;
      mesh(BOX, blackM, g, 0, .02, -.06).scale.set(.14, .04, .1);
      return g;
    },
    g_casque: () => {
      const g = new THREE.Group();
      const band = mesh(new THREE.TorusGeometry(.17, .025, 8, 24, Math.PI), mat('#2a2a2a'), g, 0, .14, 0);
      for (const s of [-1, 1]) { const c = mesh(cylGeo(.08, .08, .07, 18), mat('#e23b3b'), g, s * .17, .12, 0); c.rotation.z = Math.PI / 2; }
      return g;
    },
  };
  THUMBS.shout = THUMBS.mega;
  function thumbs(ids, w = 260, h = 200) {
    let r;
    try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch (e) { return {}; }
    r.setPixelRatio(1); r.setSize(w, h, false); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const sc = new THREE.Scene();
    sc.add(new THREE.HemisphereLight('#ffffff', '#aeb8b2', 2.1));
    const dl = new THREE.DirectionalLight('#fffaf0', 2.2); dl.position.set(-3, 7, 4); dl.castShadow = true; dl.shadow.mapSize.set(1024, 1024);
    Object.assign(dl.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: .5, far: 20 }); dl.shadow.radius = 4; sc.add(dl);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: .16 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; sc.add(ground);
    const cam = new THREE.PerspectiveCamera(22, w / h, .05, 60);
    const out = {}, bb = new THREE.Box3(), sp = new THREE.Sphere(), dir = new THREE.Vector3(Math.sin(.62) * Math.cos(.4), Math.sin(.4), Math.cos(.62) * Math.cos(.4));
    for (const id of ids) {
      const f = THUMBS[id]; if (!f) continue;
      const obj = f(); sc.add(obj);
      obj.traverse(m => { if (m.isMesh) m.castShadow = true; });
      obj.updateMatrixWorld(true); bb.setFromObject(obj); bb.getBoundingSphere(sp);
      // cadrage serré : on rapproche la caméra tant que la boîte englobante tient dans l'image
      const pts = []; for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) pts.push(new THREE.Vector3(x, y, z));
      let lo = sp.radius * .5, hi = sp.radius / Math.sin(22 * Math.PI / 360) * 1.3;
      for (let i = 0; i < 20; i++) {
        const d = (lo + hi) / 2; cam.position.copy(sp.center).addScaledVector(dir, d); cam.lookAt(sp.center); cam.updateMatrixWorld();
        let ok = true; for (const q of pts) { _p.copy(q).project(cam); if (Math.abs(_p.x) > .78 || Math.abs(_p.y) > .74 || _p.z > 1) { ok = false; break; } }
        if (ok) hi = d; else lo = d;
      }
      cam.position.copy(sp.center).addScaledVector(dir, hi); cam.lookAt(sp.center);
      r.render(sc, cam); out[id] = r.domElement.toDataURL('image/png');
      sc.remove(obj);
    }
    r.dispose(); try { r.forceContextLoss(); } catch (_) {}
    return out;
  }

  return {
    frame, thumbs,
    resize(w, h, dpr) {
      view.w = w; view.h = h;
      renderer.setPixelRatio(dpr); renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix(); computeFit(); view.snap = true;
      fpsCam.aspect = camera.aspect; fpsCam.updateProjectionMatrix();
    },
    setMode(m) { view.mode = m === 'fps' ? 'fps' : '3d'; view.snap = true; },
    get hfov() { return view.hfov; },
    // point du plan sous le curseur (coordonnées relatives au canevas)
    pick(px, py) {
      _ndc.set(px / view.w * 2 - 1, -(py / view.h) * 2 + 1);
      _ray.setFromCamera(_ndc, activeCam());
      if (!_ray.ray.intersectPlane(_plane, _hit)) return null;
      return { x: _hit.x / S + W / 2, y: _hit.z / S + H / 2 };
    },
    project(x, y, h, out) {
      _p.set(X(x), h, Z(y)).project(activeCam());
      out.x = (_p.x + 1) / 2 * view.w; out.y = (1 - _p.y) / 2 * view.h; out.vis = _p.z < 1 && _p.z > -1; return out;
    },
    // ZQSD relatives à la caméra : « haut » = s'éloigner de la caméra
    inputDir(mx, my) { const c = Math.cos(view.yaw), s = Math.sin(view.yaw); return [mx * c + my * s, -mx * s + my * c]; },
    rotate(d) { view.yaw += d; computeFit(); },
    tilt(d) { view.pitch = Math.max(.62, Math.min(1.42, view.pitch + d)); computeFit(); },
    zoomBy(k) { view.zoom = Math.max(1, Math.min(3.2, view.zoom * k)); },
    reset() { view.yaw = DEF.yaw; view.pitch = DEF.pitch; view.zoom = 1; computeFit(); },
    get zoom() { return view.zoom; },
    setBackground(c) { scene.background.set(c); },
    renderer,
  };
}
