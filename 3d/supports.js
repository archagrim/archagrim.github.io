// Atelier 3D : supports automatiques pour l'impression en résine, pensés pour les figurines.
// Le calcul tourne en arrière-plan (ce fichier sert aussi de Web Worker) ; la page n'en importe que les réglages
// et poseMatrix. Repère d'impression : millimètres réels, Y vers le haut, plateau à y = 0, radeau posé dessus,
// la figurine soulevée au-dessus du radeau. Le modèle arrive dans son repère d'affichage (Y vers le haut).
//
// Ce qui est soutenu, dans l'ordre :
//  1. les îlots : chaque point le plus bas d'une partie qui, couche après couche, apparaît sans rien en dessous
//     (bout des doigts, menton, mèches, pointe d'une arme). Trouvés exactement par les minima du maillage, en
//     ignorant les petits creux du maillage qui se raccrochent tout de suite au reste (persistance) ;
//  2. les arêtes vives tournées vers le bas, presque horizontales (tranchant d'une lame, bas d'une cape) ;
//  3. les surfaces en surplomb, plus couchées que l'angle choisi, couvertes par des points régulièrement espacés,
//     les plus basses d'abord. Les premiers millimètres, qui portent tout l'arrachement, ont des supports plus forts.
// Chaque support part de sa pointe (fine, pour une petite marque), descend droit au radeau en contournant la
// figurine ; s'il ne trouve pas de passage, il se pose sur une face de la figurine tournée vers le haut.
// Les supports voisins se rejoignent en branches pour faire moins de colonnes, et les grandes colonnes
// sont reliées entre elles par des croisillons.

import { hollowShell, drillHoles, findCups } from './hollow.js';
import earcut from './lib/earcut.js';

export const PRESETS = {
  // Calés sur SatelLite (EVO 30–60 mm : pointe 0,32 mm, 2 mm d'écart, 50°, 5 mm sous la figurine) et sur les
  // colonnes conseillées par Phrozen pour un écran de 9 à 13 pouces (0,8 à 1,2 mm) : des figurines imprimées avec
  // des supports plus légers sont tombées en cours d'impression.
  mini: { name: 'Miniature', tip: 0.3, tipLen: 1.0, shaft: 0.75, spacing: 1.6, lift: 5, raft: 0.9, heavyTip: 0.45, heavyShaft: 1.15, merge: 2.2, low: 3 },
  fig: { name: 'Figurine', tip: 0.34, tipLen: 1.4, shaft: 0.95, spacing: 2.0, lift: 5, raft: 1.0, heavyTip: 0.55, heavyShaft: 1.5, merge: 3, low: 4 },
  big: { name: 'Grande pièce', tip: 0.44, tipLen: 2.0, shaft: 1.25, spacing: 2.5, lift: 6, raft: 1.3, heavyTip: 0.7, heavyShaft: 2.0, merge: 4, low: 5 },
};
export const FORCES = {
  // « Légers » reste au niveau des supports de SatelLite : avec 42° et 20 % d'écart en plus, une figurine de
  // 58 mm n'avait plus qu'un tiers des supports (141 au lieu de 439) et elle est tombée.
  light: { k: 0.92, sp: 1.08, angle: 48 },
  normal: { k: 1, sp: 1, angle: 52 },
  strong: { k: 1.15, sp: 0.85, angle: 58 },
};
export const TIP_MIN = 0.25;
// Un îlot qui reste seul plus haut que cela (environ 5 couches de 50 µm) manquerait vraiment à l'impression
export const ISLAND_SERIOUS = 0.25;
export const presetFor = (h) => (h < 45 ? 'mini' : h < 105 ? 'fig' : 'big');

// Réglages complets d'après le type de figurine et la force choisis
export function supportParams(preset, force, lift) {
  const p = PRESETS[preset] || PRESETS.fig, f = FORCES[force] || FORCES.normal;
  return {
    // jamais sous 0,25 mm : plus fine, la pointe casse pendant l'impression (c'est aussi le minimum d'Elegoo)
    tip: Math.max(TIP_MIN, p.tip * f.k), tipLen: p.tipLen, shaft: p.shaft * Math.sqrt(f.k), spacing: p.spacing * f.sp,
    heavyTip: Math.max(0.35, p.heavyTip * f.k), heavyShaft: p.heavyShaft * Math.sqrt(f.k),
    angle: f.angle, lift: lift > 0 ? lift : p.lift, raft: p.raft, merge: p.merge, low: p.low,
  };
}

// Rotation d'impression : le haut de la figurine penche de « tilt » degrés vers la direction « az »
// (0 : en arrière, le visage vers le ciel ; 90 : vers la gauche vue de face ; 180 : en avant ; 270 : vers la droite).
// Matrice 3 × 3 rangée par lignes, appliquée aux points du modèle (repère d'affichage, Y vers le haut, l'avant en +Z).
export function poseMatrix(tilt, az) {
  const t = tilt * Math.PI / 180, a = az * Math.PI / 180;
  const Lx = -Math.sin(a), Lz = -Math.cos(a);
  const kx = Lz, kz = -Lx;                       // axe = haut × direction de la pente
  const c = Math.cos(t), s = Math.sin(t), C = 1 - c;
  return [
    c + kx * kx * C, -kz * s, kx * kz * C,
    kz * s, c, -kx * s,
    kz * kx * C, kx * s, c + kz * kz * C,
  ];
}

// ---------- Outils ----------

class Grow {
  constructor(Type, n = 1 << 14) { this.T = Type; this.a = new Type(n); this.n = 0; }
  need(k) {
    if (this.n + k <= this.a.length) return;
    let len = this.a.length * 2;
    while (len < this.n + k) len *= 2;
    const b = new this.T(len); b.set(this.a.subarray(0, this.n)); this.a = b;
  }
  push(v) { this.need(1); this.a[this.n++] = v; }
  get view() { return this.a.subarray(0, this.n); }
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mulS = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function perpBasis(d) {
  const h = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unit(cross(h, d));
  return [u, cross(d, u)];
}
// Petit générateur pseudo-aléatoire : mêmes supports à chaque calcul
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// Soudure exacte des sommets (même position = même sommet), pour suivre la surface d'un triangle à l'autre
function weld(pos) {
  const V = pos.length / 3, bits = new Uint32Array(pos.buffer, pos.byteOffset, pos.length);
  let cap = 1; while (cap < V * 2) cap <<= 1;
  const mask = cap - 1, table = new Int32Array(cap).fill(-1), map = new Uint32Array(V), rep = new Uint32Array(V);
  let n = 0;
  for (let i = 0; i < V; i++) {
    const a = bits[i * 3], b = bits[i * 3 + 1], c = bits[i * 3 + 2];
    let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) & mask;
    for (;;) {
      const e = table[h];
      if (e < 0) { table[h] = i; map[i] = n; rep[n] = i; n++; break; }
      if (bits[e * 3] === a && bits[e * 3 + 1] === b && bits[e * 3 + 2] === c) { map[i] = map[e]; break; }
      h = (h + 1) & mask;
    }
  }
  return { map, rep: rep.slice(0, n), W: n };
}

// ---------- Préparation du modèle (repère du modèle, une fois par fichier) ----------

function prepare(pos, idx) {
  const T = idx.length / 3;
  const { map, rep, W } = weld(pos);
  const widx = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) widx[i] = map[idx[i]];
  // normales et aires des triangles
  const tn = new Float32Array(T * 3), area = new Float32Array(T);
  let total = 0;
  for (let t = 0; t < T; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    area[t] = l / 2; total += l / 2;
    if (l > 0) { tn[t * 3] = nx / l; tn[t * 3 + 1] = ny / l; tn[t * 3 + 2] = nz / l; }
  }
  // normales des sommets soudés (pondérées par l'aire) et voisins de chaque sommet
  const vn = new Float32Array(W * 3), deg = new Uint32Array(W + 1);
  for (let t = 0; t < T; t++) {
    for (let j = 0; j < 3; j++) {
      const w = widx[t * 3 + j];
      vn[w * 3] += tn[t * 3] * area[t]; vn[w * 3 + 1] += tn[t * 3 + 1] * area[t]; vn[w * 3 + 2] += tn[t * 3 + 2] * area[t];
      deg[w] += 2;
    }
  }
  for (let w = 0; w < W; w++) { const l = Math.hypot(vn[w * 3], vn[w * 3 + 1], vn[w * 3 + 2]) || 1; vn[w * 3] /= l; vn[w * 3 + 1] /= l; vn[w * 3 + 2] /= l; }
  const start = new Uint32Array(W + 1);
  for (let w = 0; w < W; w++) start[w + 1] = start[w] + deg[w];
  const nb = new Uint32Array(start[W]), fill = start.slice(0, W);
  for (let t = 0; t < T; t++) {
    const a = widx[t * 3], b = widx[t * 3 + 1], c = widx[t * 3 + 2];
    nb[fill[a]++] = b; nb[fill[a]++] = c; nb[fill[b]++] = a; nb[fill[b]++] = c; nb[fill[c]++] = a; nb[fill[c]++] = b;
  }
  // arêtes partagées par deux triangles (pour trouver les arêtes vives tournées vers le bas)
  let cap = 1; while (cap < T * 2.4) cap <<= 1;
  const mask = cap - 1, ka = new Int32Array(cap).fill(-1), kb = new Int32Array(cap), f1 = new Int32Array(cap), f2 = new Int32Array(cap).fill(-1);
  for (let t = 0; t < T; t++) {
    for (let j = 0; j < 3; j++) {
      const u = widx[t * 3 + j], v = widx[t * 3 + (j + 1) % 3];
      if (u === v) continue;
      const a = u < v ? u : v, b = u < v ? v : u;
      let h = (Math.imul(a, 0x9E3779B1) ^ Math.imul(b, 0x85EBCA77)) & mask;
      for (;;) {
        if (ka[h] < 0) { ka[h] = a; kb[h] = b; f1[h] = t; break; }
        if (ka[h] === a && kb[h] === b) { if (f2[h] < 0) f2[h] = t; else f2[h] = -2; break; }
        h = (h + 1) & mask;
      }
    }
  }
  const E = new Grow(Int32Array);
  for (let h = 0; h < cap; h++) if (ka[h] >= 0 && f2[h] >= 0) { E.push(ka[h]); E.push(kb[h]); E.push(f1[h]); E.push(f2[h]); }
  // morceaux séparés du maillage (une figurine est souvent faite de pièces qui se chevauchent sans être soudées)
  const comp = new Int32Array(W).fill(-1), stack = new Uint32Array(W);
  let ncomp = 0;
  for (let w0 = 0; w0 < W; w0++) {
    if (comp[w0] >= 0) continue;
    let sp = 0; stack[sp++] = w0; comp[w0] = ncomp;
    while (sp) {
      const w = stack[--sp];
      for (let j = start[w]; j < start[w + 1]; j++) { const u = nb[j]; if (comp[u] < 0) { comp[u] = ncomp; stack[sp++] = u; } }
    }
    ncomp++;
  }
  const compT = new Int32Array(T);
  for (let t = 0; t < T; t++) compT[t] = comp[widx[t * 3]];
  return { pos, idx, T, V: pos.length / 3, map, rep, W, widx, tn, area, total, vn, start, nb, edges: E.view.slice(), comp, compT, ncomp };
}

// ---------- Grille de triangles pour lancer des rayons ----------

export class TriGrid {
  constructor(P, idx) {
    const T = idx.length / 3;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i], y = P[i + 1], z = P[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const pad = 0.01;
    x0 -= pad; y0 -= pad; z0 -= pad; x1 += pad; y1 += pad; z1 += pad;
    const vol = (x1 - x0) * (y1 - y0) * (z1 - z0);
    let cell = Math.max(0.5, Math.cbrt(vol / Math.max(1, T / 2)));
    const dims = () => [Math.max(1, Math.ceil((x1 - x0) / cell)), Math.max(1, Math.ceil((y1 - y0) / cell)), Math.max(1, Math.ceil((z1 - z0) / cell))];
    let [nx, ny, nz] = dims();
    while (nx * ny * nz > 1 << 22) { cell *= 1.25; [nx, ny, nz] = dims(); }
    Object.assign(this, { P, idx, T, x0, y0, z0, x1, y1, z1, cell, nx, ny, nz });
    const ci = (v, o, n) => Math.min(n - 1, Math.max(0, Math.floor((v - o) / cell)));
    const count = new Uint32Array(nx * ny * nz + 1);
    const box = new Int32Array(T * 6);
    for (let t = 0; t < T; t++) {
      const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
      const bx0 = ci(Math.min(P[a], P[b], P[c]), x0, nx), bx1 = ci(Math.max(P[a], P[b], P[c]), x0, nx);
      const by0 = ci(Math.min(P[a + 1], P[b + 1], P[c + 1]), y0, ny), by1 = ci(Math.max(P[a + 1], P[b + 1], P[c + 1]), y0, ny);
      const bz0 = ci(Math.min(P[a + 2], P[b + 2], P[c + 2]), z0, nz), bz1 = ci(Math.max(P[a + 2], P[b + 2], P[c + 2]), z0, nz);
      box.set([bx0, bx1, by0, by1, bz0, bz1], t * 6);
      for (let x = bx0; x <= bx1; x++) for (let y = by0; y <= by1; y++) for (let z = bz0; z <= bz1; z++) count[(x * ny + y) * nz + z]++;
    }
    const start = new Uint32Array(count.length);
    for (let i = 0; i < count.length - 1; i++) start[i + 1] = start[i] + count[i];
    const list = new Uint32Array(start[count.length - 1]), fill = start.slice();
    for (let t = 0; t < T; t++) {
      const o = t * 6;
      for (let x = box[o]; x <= box[o + 1]; x++) for (let y = box[o + 2]; y <= box[o + 3]; y++) for (let z = box[o + 4]; z <= box[o + 5]; z++) list[fill[(x * ny + y) * nz + z]++] = t;
    }
    this.start = start; this.list = list;
    this.stamp = new Uint32Array(T); this.ray = 0;
    this.compT = null; this.skipC = -1;      // pour ignorer un morceau du modèle (le sien) le temps d'un rayon
  }
  // Triangles rangés dans les cases qui touchent la boîte [lo, hi] (sans doublon)
  inBox(lo, hi, out) {
    const { x0, y0, z0, cell, nx, ny, nz, start, list, stamp } = this;
    const id = ++this.ray;
    if (id === 0xffffffff) { stamp.fill(0); this.ray = 1; }
    const ci = (v, o, n) => Math.min(n - 1, Math.max(0, Math.floor((v - o) / cell)));
    const ax = ci(lo[0], x0, nx), bx = ci(hi[0], x0, nx), ay = ci(lo[1], y0, ny), by = ci(hi[1], y0, ny), az = ci(lo[2], z0, nz), bz = ci(hi[2], z0, nz);
    for (let x = ax; x <= bx; x++) for (let y = ay; y <= by; y++) for (let z = az; z <= bz; z++) {
      const c = (x * ny + y) * nz + z;
      for (let k = start[c], e = start[c + 1]; k < e; k++) { const t = list[k]; if (stamp[t] !== this.ray) { stamp[t] = this.ray; out.push(t); } }
    }
    return out;
  }
  // Premier triangle touché par le rayon o + t·d (d unitaire), pour tmin < t < tmax ; null sinon
  hit(o, d, tmax, tmin = 1e-4) {
    const { P, idx, x0, y0, z0, cell, nx, ny, nz, start, list, stamp, compT, skipC } = this;
    // entrée dans la boîte de la grille
    let t0 = tmin, t1 = tmax;
    const lo = [x0, y0, z0], hi = [this.x1, this.y1, this.z1];
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-12) { if (o[k] < lo[k] || o[k] > hi[k]) return null; continue; }
      let ta = (lo[k] - o[k]) / d[k], tb = (hi[k] - o[k]) / d[k];
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
      if (t0 > t1) return null;
    }
    const id = ++this.ray;
    if (id === 0xffffffff) { stamp.fill(0); this.ray = 1; }
    const px = o[0] + d[0] * t0, py = o[1] + d[1] * t0, pz = o[2] + d[2] * t0;
    let ix = Math.min(nx - 1, Math.max(0, Math.floor((px - x0) / cell)));
    let iy = Math.min(ny - 1, Math.max(0, Math.floor((py - y0) / cell)));
    let iz = Math.min(nz - 1, Math.max(0, Math.floor((pz - z0) / cell)));
    const sx = d[0] > 0 ? 1 : -1, sy = d[1] > 0 ? 1 : -1, sz = d[2] > 0 ? 1 : -1;
    const nextB = (i, s, o0) => o0 + (i + (s > 0 ? 1 : 0)) * cell;
    let tx = Math.abs(d[0]) < 1e-12 ? Infinity : (nextB(ix, sx, x0) - o[0]) / d[0];
    let ty = Math.abs(d[1]) < 1e-12 ? Infinity : (nextB(iy, sy, y0) - o[1]) / d[1];
    let tz = Math.abs(d[2]) < 1e-12 ? Infinity : (nextB(iz, sz, z0) - o[2]) / d[2];
    const dx = Math.abs(d[0]) < 1e-12 ? Infinity : cell / Math.abs(d[0]);
    const dy = Math.abs(d[1]) < 1e-12 ? Infinity : cell / Math.abs(d[1]);
    const dz = Math.abs(d[2]) < 1e-12 ? Infinity : cell / Math.abs(d[2]);
    let best = t1, bestT = -1;
    for (;;) {
      const c = (ix * ny + iy) * nz + iz;
      for (let k = start[c], e = start[c + 1]; k < e; k++) {
        const t = list[k];
        if (stamp[t] === id) continue;
        stamp[t] = id;
        if (skipC >= 0 && compT[t] === skipC) continue;
        const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, cc = idx[t * 3 + 2] * 3;
        const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
        const e2x = P[cc] - P[a], e2y = P[cc + 1] - P[a + 1], e2z = P[cc + 2] - P[a + 2];
        const qx = d[1] * e2z - d[2] * e2y, qy = d[2] * e2x - d[0] * e2z, qz = d[0] * e2y - d[1] * e2x;
        const det = e1x * qx + e1y * qy + e1z * qz;
        if (Math.abs(det) < 1e-14) continue;
        const inv = 1 / det;
        const sx2 = o[0] - P[a], sy2 = o[1] - P[a + 1], sz2 = o[2] - P[a + 2];
        const u = (sx2 * qx + sy2 * qy + sz2 * qz) * inv;
        if (u < 0 || u > 1) continue;
        const rx = sy2 * e1z - sz2 * e1y, ry = sz2 * e1x - sx2 * e1z, rz = sx2 * e1y - sy2 * e1x;
        const v = (d[0] * rx + d[1] * ry + d[2] * rz) * inv;
        if (v < 0 || u + v > 1) continue;
        const tt = (e2x * rx + e2y * ry + e2z * rz) * inv;
        if (tt > tmin && tt < best) { best = tt; bestT = t; }
      }
      const tNext = Math.min(tx, ty, tz);
      if (bestT >= 0 && best <= tNext) break;
      if (tNext > t1) break;
      if (tx === tNext) { ix += sx; if (ix < 0 || ix >= nx) break; tx += dx; }
      else if (ty === tNext) { iy += sy; if (iy < 0 || iy >= ny) break; ty += dy; }
      else { iz += sz; if (iz < 0 || iz >= nz) break; tz += dz; }
    }
    return bestT >= 0 ? { t: best, tri: bestT } : null;
  }
}

// ---------- Choix de l'inclinaison ----------
// Pour chaque inclinaison possible, la surface qu'il faudrait soutenir, pondérée : la zone protégée compte
// énormément, l'avant de la tête (le visage, d'habitude) beaucoup, l'avant du corps un peu. Les grandes
// faces plates tournées vers le bas (ventouses, arrachement) coûtent en plus.
function triWeights(M, protect) {
  const { T, idx, pos, tn } = M;
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 1; i < pos.length; i += 3) { if (pos[i] < y0) y0 = pos[i]; if (pos[i] > y1) y1 = pos[i]; }
  const head = y0 + (y1 - y0) * 0.6, w = new Float32Array(T);
  const prot = protect && protect.length === M.V;
  let any = false;
  if (prot) for (let i = 0; i < protect.length; i++) if (protect[i]) { any = true; break; }
  for (let t = 0; t < T; t++) {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    let k = 1;
    if (any && (protect[a] || protect[b] || protect[c])) k += 30;
    else if (!any && tn[t * 3 + 2] > 0.3) {
      const yc = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
      k += yc > head ? 3 : 0.6;
    }
    w[t] = k;
  }
  return w;
}
export function bestPose(M, protect, prm) {
  const w = triWeights(M, protect), { T, tn, area, total } = M;
  const cosA = Math.cos(prm.angle * Math.PI / 180);
  let best = null;
  // pente de 25 à 45° : plus couchée, la figurine demande moins de supports mais pèse de travers sur des colonnes
  // longues et penchées (les figurines tombées l'avaient été à 45–55°)
  for (const tilt of [25, 30, 35, 40, 45]) {
    for (let az = 0; az < 360; az += 45) {
      const R = poseMatrix(tilt, az), r0 = R[3], r1 = R[4], r2 = R[5];
      let cost = 0;
      for (let t = 0; t < T; t++) {
        const ny = r0 * tn[t * 3] + r1 * tn[t * 3 + 1] + r2 * tn[t * 3 + 2];
        if (-ny <= cosA) continue;
        cost += area[t] * w[t] * (-ny - cosA + 0.2 + (-ny > 0.97 ? 0.6 : 0));
      }
      cost += total * 0.004 * Math.pow((tilt - 35) / 10, 2);
      if (!best || cost < best.cost) best = { tilt, az, cost };
    }
  }
  return best;
}

// ---------- Points à soutenir ----------

// Minima persistants : en montant couche par couche, chaque minimum fait naître une partie isolée qui vit
// jusqu'à ce qu'elle rejoigne une partie plus ancienne. Sa durée de vie (persistance) dit si c'est un vrai
// îlot ou un simple petit creux du maillage.
function islandMinima(M, Y) {
  const { W, start, nb } = M;
  const order = new Uint32Array(W);
  for (let i = 0; i < W; i++) order[i] = i;
  order.sort((a, b) => Y[a] - Y[b] || a - b);
  const rank = new Uint32Array(W);
  for (let i = 0; i < W; i++) rank[order[i]] = i;
  const parent = new Int32Array(W).fill(-1), birth = new Uint32Array(W);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const out = [];
  for (let k = 0; k < W; k++) {
    const v = order[k];
    parent[v] = v; birth[v] = v;
    let root = -1;
    for (let j = start[v]; j < start[v + 1]; j++) {
      const u = nb[j];
      if (parent[u] < 0 || rank[u] > k) continue;
      const ru = find(u);
      if (root < 0) { root = ru; continue; }
      if (ru === root) continue;
      // deux parties se rejoignent : la plus jeune (minimum le plus haut) meurt ici
      const old = Y[birth[ru]] < Y[birth[root]] ? ru : root, young = old === ru ? root : ru;
      out.push({ w: birth[young], pers: Y[v] - Y[birth[young]] });
      parent[young] = old; root = old;
    }
    if (root >= 0) parent[v] = root;
  }
  // les parties jamais rattachées : le point le plus bas de chaque morceau
  for (let v = 0; v < W; v++) if (parent[v] === v && birth[v] === v) out.push({ w: v, pers: Infinity });
  return out;
}

// Seuils de surplomb et grilles de proximité
class PointHash {
  constructor(cell) { this.c = cell; this.m = new Map(); }
  key(x, y, z) { return (Math.floor(x / this.c) * 73856093) ^ (Math.floor(y / this.c) * 19349663) ^ (Math.floor(z / this.c) * 83492791); }
  add(p) { const k = this.key(p[0], p[1], p[2]); let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(p); }
  near(p, r) {
    const c = this.c, x0 = Math.floor((p[0] - r) / c), x1 = Math.floor((p[0] + r) / c), y0 = Math.floor((p[1] - r) / c), y1 = Math.floor((p[1] + r) / c), z0 = Math.floor((p[2] - r) / c), z1 = Math.floor((p[2] + r) / c);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
      const a = this.m.get((x * 73856093) ^ (y * 19349663) ^ (z * 83492791));
      if (a) for (const q of a) if (dist(p, q) < r) return q;
    }
    return null;
  }
}

// ---------- Construction des supports ----------

const DOWNV = [0, -1, 0];
const BRANCH = 35 * Math.PI / 180;     // pente maximale d'une branche par rapport à la verticale
const STEEP = 50 * Math.PI / 180;      // coude plus couché, quand la place manque sous la figurine
const BENDS = [[1.5, BRANCH], [3, BRANCH], [5, BRANCH], [8, BRANCH]];
const BENDS_WIDE = [...BENDS, [2, STEEP], [4, STEEP], [7, STEEP]];

function buildMesh() {
  const pos = new Grow(Float32Array, 1 << 16), idx = new Grow(Uint32Array, 1 << 16), sid = new Grow(Int32Array, 1 << 14);
  let vol = 0;
  const vert = (p) => { pos.need(3); pos.a[pos.n++] = p[0]; pos.a[pos.n++] = p[1]; pos.a[pos.n++] = p[2]; return pos.n / 3 - 1; };
  const tri = (a, b, c, s) => { idx.need(3); idx.a[idx.n++] = a; idx.a[idx.n++] = b; idx.a[idx.n++] = c; sid.push(s); };
  // tronc de cône fermé de A (rayon ra) à B (rayon rb)
  const cone = (A, B, ra, rb, s, n = 8) => {
    const ax = sub(B, A), L = len(ax);
    if (L < 1e-6) return;
    const d = mulS(ax, 1 / L), [u, v] = perpBasis(d);
    const a0 = pos.n / 3;
    for (let i = 0; i < n; i++) {
      const ang = i / n * Math.PI * 2, cx = Math.cos(ang), cy = Math.sin(ang);
      const r = add(mulS(u, cx), mulS(v, cy));
      vert(add(A, mulS(r, ra))); vert(add(B, mulS(r, rb)));
    }
    const ca = vert(A), cb = vert(B);
    for (let i = 0; i < n; i++) {
      const i0 = a0 + i * 2, j0 = a0 + ((i + 1) % n) * 2;
      tri(i0, j0, i0 + 1, s); tri(j0, j0 + 1, i0 + 1, s);
      tri(ca, j0, i0, s); tri(cb, i0 + 1, j0 + 1, s);
    }
    vol += Math.PI * L * (ra * ra + ra * rb + rb * rb) / 3;
  };
  // petite boule aux jointures, pour que les morceaux se tiennent sans fissure
  const ball = (C, r, s) => {
    const rings = 3, n = 8, a0 = pos.n / 3;
    const top = vert([C[0], C[1] + r, C[2]]), bot = vert([C[0], C[1] - r, C[2]]);
    for (let j = 1; j <= rings; j++) {
      const ph = j / (rings + 1) * Math.PI, y = Math.cos(ph) * r, rr = Math.sin(ph) * r;
      for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; vert([C[0] + Math.cos(a) * rr, C[1] + y, C[2] + Math.sin(a) * rr]); }
    }
    const at = (j, i) => a0 + 2 + (j - 1) * n + (i % n);
    for (let i = 0; i < n; i++) {
      tri(top, at(1, i + 1), at(1, i), s);
      tri(bot, at(rings, i), at(rings, i + 1), s);
      for (let j = 1; j < rings; j++) { tri(at(j, i), at(j, i + 1), at(j + 1, i), s); tri(at(j, i + 1), at(j + 1, i + 1), at(j + 1, i), s); }
    }
    vol += 4 / 3 * Math.PI * r * r * r;
  };
  // radeau : contour convexe autour des pieds des supports, biseauté sur le dessus pour le décoller facilement
  const raft = (pts, h, margin, s, holes) => {
    if (!pts.length) return;
    const ring = (r) => {
      const P = pts.map(p => [p[0], p[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const crossZ = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const lower = [], upper = [];
      for (const p of P) { while (lower.length >= 2 && crossZ(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
      for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (upper.length >= 2 && crossZ(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
      let H = lower.slice(0, -1).concat(upper.slice(0, -1));
      if (!H.length) H = [P[0]];
      const out = [], k = H.length, steps = 5;
      for (let i = 0; i < k; i++) {
        const p = H[i], a = H[(i + k - 1) % k], b = H[(i + 1) % k];
        let a0, a1;
        if (k === 1) { a0 = 0; a1 = Math.PI * 2 - Math.PI * 2 / 24; }
        else {
          const e0 = [p[0] - a[0], p[1] - a[1]], e1 = [b[0] - p[0], b[1] - p[1]];
          a0 = Math.atan2(-e0[0], e0[1]); a1 = Math.atan2(-e1[0], e1[1]);     // normales vers l'extérieur
          while (a1 < a0) a1 += Math.PI * 2;
          if (k === 2 && a1 - a0 < 1e-6) a1 += Math.PI;
        }
        const n = k === 1 ? 24 : steps;
        for (let j = 0; j <= (k === 1 ? n - 1 : n); j++) {
          const ang = k === 1 ? j / n * Math.PI * 2 : a0 + (a1 - a0) * j / n;
          out.push([p[0] + Math.cos(ang) * r, p[1] + Math.sin(ang) * r]);
        }
      }
      return out;
    };
    const bot = ring(margin), top = ring(Math.max(0.3, margin - h * 0.9));
    const n = bot.length, o = pos.n / 3;
    if (holes) {
      // radeau ajouré (comme la « planche de base » d'Elegoo) : trous ronds en quinconce, loin du bord et des pieds
      const { r: rh, sp: hs, avoid } = holes, m = 12;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const p of top) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      // sens du contour (aire signée), puis distance au bord du contour du dessus (convexe), positive dedans
      let ar = 0;
      for (let i = 0; i < top.length; i++) { const a = top[i], b = top[(i + 1) % top.length]; ar += a[0] * b[1] - b[0] * a[1]; }
      const sgn = ar < 0 ? 1 : -1;
      const inset = (x, z) => {
        let d = Infinity;
        for (let i = 0; i < top.length; i++) {
          const a = top[i], b = top[(i + 1) % top.length], ex = b[0] - a[0], ez = b[1] - a[1], L = Math.hypot(ex, ez);
          if (L < 1e-9) continue;
          d = Math.min(d, sgn * ((x - a[0]) * ez - (z - a[1]) * ex) / L);
        }
        return d;
      };
      const centers = [];
      for (let row = 0, z = z0; z <= z1; row++, z += hs * 0.866) {
        for (let x = x0 + (row & 1 ? hs / 2 : 0); x <= x1; x += hs) {
          if (inset(x, z) < rh + 0.8) continue;
          if (avoid.some(f => Math.hypot(f[0] - x, f[1] - z) < f[2] + rh + 0.4)) continue;
          centers.push([x, z]);
        }
      }
      if (centers.length) {
        const data = [], holeIdx = [], ids = [], idsB = [];
        for (let i = 0; i < n; i++) { data.push(top[i][0], top[i][1]); ids.push(o + n + i); idsB.push(o + i); }
        const hb = [], ht = [];
        for (const p of bot) vert([p[0], 0, p[1]]);
        for (const p of top) vert([p[0], h, p[1]]);
        for (const c of centers) {
          holeIdx.push(data.length / 2);
          const b0 = pos.n / 3;
          for (let j = 0; j < m; j++) { const a = j / m * Math.PI * 2, x = c[0] + Math.cos(a) * rh, z = c[1] + Math.sin(a) * rh; vert([x, 0, z]); data.push(x, z); }
          const t0 = pos.n / 3;
          for (let j = 0; j < m; j++) { const a = j / m * Math.PI * 2; vert([c[0] + Math.cos(a) * rh, h, c[1] + Math.sin(a) * rh]); }
          for (let j = 0; j < m; j++) { ids.push(t0 + j); idsB.push(b0 + j); }
          hb.push(b0); ht.push(t0);
        }
        const P3 = (v) => [pos.a[v * 3], pos.a[v * 3 + 1], pos.a[v * 3 + 2]];
        const face = (a, b, c, up) => {
          const A = P3(a), B = P3(b), C = P3(c), ny = (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]);
          if ((ny > 0) === up) tri(a, b, c, s); else tri(a, c, b, s);
        };
        // dessus : contour du dessus percé ; dessous : contour du dessous (plus large) percé aux mêmes endroits
        const tt = earcut(data, holeIdx);
        for (let i = 0; i < tt.length; i += 3) face(ids[tt[i]], ids[tt[i + 1]], ids[tt[i + 2]], true);
        const dataB = data.slice();
        for (let i = 0; i < n; i++) { dataB[i * 2] = bot[i][0]; dataB[i * 2 + 1] = bot[i][1]; }
        const tb = earcut(dataB, holeIdx);
        for (let i = 0; i < tb.length; i += 3) face(idsB[tb[i]], idsB[tb[i + 1]], idsB[tb[i + 2]], false);
        // bord biseauté
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          tri(o + i, o + n + i, o + j, s); tri(o + j, o + n + i, o + n + j, s);
        }
        // parois des trous, tournées vers le vide
        hb.forEach((b0, k) => {
          const t0 = ht[k], c = centers[k];
          for (let j = 0; j < m; j++) {
            const j1 = (j + 1) % m;
            const A = P3(b0 + j), B = P3(b0 + j1), C = P3(t0 + j);
            const nx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), nz = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
            const inward = nx * (c[0] - A[0]) + nz * (c[1] - A[2]) > 0;
            if (inward) { tri(b0 + j, b0 + j1, t0 + j, s); tri(b0 + j1, t0 + j1, t0 + j, s); }
            else { tri(b0 + j, t0 + j, b0 + j1, s); tri(b0 + j1, t0 + j, t0 + j1, s); }
          }
        });
        let A = 0;
        for (let i = 0; i < n; i++) { const p = bot[i], q = bot[(i + 1) % n]; A += p[0] * q[1] - q[0] * p[1]; }
        vol += (Math.abs(A) / 2 * 0.95 - centers.length * Math.PI * rh * rh) * h;
        return centers.length;
      }
    }
    let cx = 0, cz = 0;
    for (const p of bot) { cx += p[0]; cz += p[1]; }
    cx /= n; cz /= n;
    for (const p of bot) vert([p[0], 0, p[1]]);
    for (const p of top) vert([p[0], h, p[1]]);
    const cb = vert([cx, 0, cz]), ct = vert([cx, h, cz]);
    // sens : le contour tourne dans le sens direct vu du dessus (x, z), d'où l'ordre des sommets
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tri(o + i, o + n + i, o + j, s); tri(o + j, o + n + i, o + n + j, s);
      tri(cb, o + i, o + j, s); tri(ct, o + n + j, o + n + i, s);
    }
    let A = 0;
    for (let i = 0; i < n; i++) { const p = bot[i], q = bot[(i + 1) % n]; A += p[0] * q[1] - q[0] * p[1]; }
    vol += Math.abs(A) / 2 * h * 0.95;
    return 0;
  };
  return { cone, ball, raft, out: () => ({ pos: pos.view.slice(), idx: idx.view.slice(), sid: sid.view.slice(), vol }) };
}

// Calcule les supports. M : modèle préparé ; X : repère d'impression déjà calculé (points, grille).
function makeSupports(M, X, prm, protect, adds, dels, extra) {
  const { P, grid, minY } = X;
  const { W, widx, vn, T, idx, rep } = M;
  // figurine évidée : la coque intérieure ne reçoit que les supports d'îlots (invisibles, dans la cavité),
  // et rien ne vient se planter autour d'un trou d'évacuation
  const inner = extra && extra.inner, innerW = inner ? new Uint8Array(W) : null;
  if (inner) for (let i = 0; i < inner.length; i++) if (inner[i]) innerW[M.map[i]] = 1;
  const holes = (extra && extra.holes) || [];
  const nearHole = (p) => holes.some(h => {
    const q = sub(p, h.C), s = dot(q, h.a);
    if (s < -1.5 || s > h.len + 1) return false;
    return len(sub(q, mulS(h.a, s))) < h.r + 1.2;
  });
  const R = X.R;
  const raftTop = prm.raft, sp = prm.spacing, cosA = Math.cos(prm.angle * Math.PI / 180);
  const lowY = minY + prm.low;
  const clear = 0.35;
  const rot = (n) => [R[0] * n[0] + R[1] * n[1] + R[2] * n[2], R[3] * n[0] + R[4] * n[1] + R[5] * n[2], R[6] * n[0] + R[7] * n[1] + R[8] * n[2]];
  const toPrint = (p) => { const q = rot(sub(p, X.c).map(v => v * X.s)); q[1] += X.ty; return q; };
  const Pw = (w) => { const i = rep[w] * 3; return [P[i], P[i + 1], P[i + 2]]; };
  const Yw = new Float32Array(W);
  for (let w = 0; w < W; w++) Yw[w] = P[rep[w] * 3 + 1];
  // zone protégée, par sommet soudé et par triangle
  let protW = null;
  if (protect && protect.length === M.V) {
    for (let i = 0; i < protect.length; i++) if (protect[i]) { protW = protW || new Uint8Array(W); protW[M.map[i]] = 1; }
  }
  const protTri = (t) => protW && (protW[widx[t * 3]] || protW[widx[t * 3 + 1]] || protW[widx[t * 3 + 2]]);
  const delPts = (dels || []).map(toPrint);
  const deleted = (p) => delPts.some(q => dist(p, q) < sp * 0.75);

  // 1. points candidats, du plus important au moins important
  const cands = [];
  for (const a of adds || []) {
    const p = toPrint(a.p);
    // normale : celle du sommet le plus proche
    let best = -1, bd = Infinity;
    for (let w = 0; w < W; w++) { const q = Pw(w), d2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2; if (d2 < bd) { bd = d2; best = w; } }
    if (best < 0) continue;
    cands.push({ p, n: rot([vn[best * 3], vn[best * 3 + 1], vn[best * 3 + 2]]), kind: 3 });
  }
  const minima = islandMinima(M, Yw);
  const pMin = 0.08;
  // Le point le plus bas d'un morceau séparé : il ne vit seul que jusqu'à ce qu'il entre dans la matière
  // d'un autre morceau. On cherche cette hauteur parmi ses sommets les plus bas (rayon vers le haut et vers le bas :
  // tous deux sortent de la matière d'un autre morceau).
  const solo = minima.filter(m => m.pers === Infinity);
  if (M.ncomp > 1 && solo.length) {
    const want = new Map();
    for (const m of solo) want.set(M.comp[m.w], { m, y0: Yw[m.w], vs: [] });
    for (let w = 0; w < W; w++) {
      const e = want.get(M.comp[w]);
      if (e && Yw[w] <= e.y0 + 1.5) e.vs.push(w);
    }
    const UP = [0, 1, 0];
    const inOther = (q, c) => {
      grid.skipC = c;
      try {
        const h1 = grid.hit(q, UP, 1e4, 0);
        if (!h1 || X.tn[h1.tri * 3 + 1] <= 0) return false;
        const h2 = grid.hit(q, DOWNV, 1e4, 0);
        return !!h2 && X.tn[h2.tri * 3 + 1] < 0;
      } finally { grid.skipC = -1; }
    };
    for (const [c, e] of want) {
      e.vs.sort((a, b) => Yw[a] - Yw[b]);
      const stepK = Math.max(1, Math.floor(e.vs.length / 240));
      for (let i = 0; i < e.vs.length; i += stepK) {
        const w = e.vs[i];
        if (inOther(Pw(w), c)) { e.m.pers = Yw[w] - e.y0; break; }
      }
    }
  }
  minima.sort((a, b) => b.pers - a.pers || Yw[a.w] - Yw[b.w]);
  let islands = 0, protHits = 0;
  for (const m of minima) {
    if (m.pers < pMin) continue;
    islands++;
    const n = rot([vn[m.w * 3], vn[m.w * 3 + 1], vn[m.w * 3 + 2]]);
    if (n[1] > 0.2) continue;                     // sommet d'un repli, pas un vrai dessous
    const prot = protW && protW[m.w];
    if (prot && m.pers < 0.6) continue;           // petit creux dans la zone protégée : laissé sans support
    cands.push({ p: Pw(m.w), n: n[1] < -0.3 ? n : unit([n[0], Math.min(n[1], -0.3), n[2]]), kind: 0, pers: m.pers, prot: !!prot, w: m.w });
  }
  // arêtes vives tournées vers le bas et presque à plat
  const ridgeCos = Math.cos(Math.max(35, prm.angle - 5) * Math.PI / 180);
  const E = M.edges, rnd = rng(1234567);
  const ridge = [];
  for (let k = 0; k < E.length; k += 4) {
    const a = E[k], b = E[k + 1], t1 = E[k + 2], t2 = E[k + 3];
    const n1 = [X.tn[t1 * 3], X.tn[t1 * 3 + 1], X.tn[t1 * 3 + 2]], n2 = [X.tn[t2 * 3], X.tn[t2 * 3 + 1], X.tn[t2 * 3 + 2]];
    if (n1[1] > -0.05 || n2[1] > -0.05 || dot(n1, n2) > 0.75) continue;
    const A = Pw(a), B = Pw(b), e = sub(B, A), L = len(e);
    if (L < 1e-6) continue;
    const ed = mulS(e, 1 / L);
    if (Math.abs(ed[1]) > Math.sin(Math.acos(ridgeCos))) continue;      // arête assez pentue : elle se tient seule
    // les deux faces remontent depuis l'arête : c'est bien un dessous
    const up = unit(sub([0, 1, 0], mulS(ed, ed[1])));
    let ok = true;
    for (const t of [t1, t2]) {
      let third = -1;
      for (let j = 0; j < 3; j++) { const w = widx[t * 3 + j]; if (w !== a && w !== b) third = w; }
      if (third < 0 || dot(sub(Pw(third), A), up) <= 0) { ok = false; break; }
    }
    if (!ok || (protW && (protW[a] || protW[b])) || (innerW && (innerW[a] || innerW[b]))) continue;
    const n = unit(add(n1, n2));
    const steps = Math.max(1, Math.round(L / (sp * 0.5)));
    for (let i = 0; i < steps; i++) ridge.push({ p: add(A, mulS(e, (i + 0.5) / steps)), n, kind: 1 });
  }
  ridge.sort((a, b) => a.p[1] - b.p[1]);
  for (const c of ridge) cands.push(c);
  // surfaces en surplomb : des points semés au hasard (beaucoup), gardés s'ils sont assez loin des autres
  const over = [];
  let overArea = 0;
  for (let t = 0; t < T; t++) {
    const ny = X.tn[t * 3 + 1];
    if (-ny <= cosA) continue;
    if (protTri(t)) continue;
    if (inner && (inner[idx[t * 3]] || inner[idx[t * 3 + 1]] || inner[idx[t * 3 + 2]])) continue;
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const A = [P[a], P[a + 1], P[a + 2]], B = [P[b], P[b + 1], P[b + 2]], C = [P[c], P[c + 1], P[c + 2]];
    const ar = len(cross(sub(B, A), sub(C, A))) / 2;
    overArea += ar;
    const n = [X.tn[t * 3], ny, X.tn[t * 3 + 2]];
    let k = ar / (sp * sp) * 6;
    let cnt = Math.floor(k); if (rnd() < k - cnt) cnt++;
    for (let i = 0; i < cnt; i++) {
      let u = rnd(), v = rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      over.push({ p: add(A, add(mulS(sub(B, A), u), mulS(sub(C, A), v))), n, kind: 2 });
    }
  }
  over.sort((a, b) => a.p[1] - b.p[1]);
  for (const c of over) cands.push(c);

  // 2. tri : on garde les points assez éloignés les uns des autres
  // Un point caché à l'intérieur d'une autre partie du modèle (dessous du pied dans un tenon, pièces qui se
  // chevauchent) n'a pas besoin de support : vers le dehors comme vers le bas, on sort de la matière.
  const inside = (p, n) => {
    const o = add(p, mulS(n, 0.03));
    const h1 = grid.hit(o, n, 1e4);
    if (!h1 || X.tn[h1.tri * 3] * n[0] + X.tn[h1.tri * 3 + 1] * n[1] + X.tn[h1.tri * 3 + 2] * n[2] <= 0) return false;
    const h2 = grid.hit(o, DOWNV, 1e4);
    return !!h2 && X.tn[h2.tri * 3 + 1] < 0;
  };
  const kept = [], H = new PointHash(sp), Hm = new PointHash(sp);
  for (const c of cands) {
    if (c.kind !== 3 && deleted(c.p)) continue;
    if (holes.length && nearHole(c.p)) continue;
    const low = c.p[1] < lowY;
    if (c.kind === 0) { if (Hm.near(c.p, sp * 0.35)) continue; }
    else if (c.kind !== 3 && H.near(c.p, low ? sp * 0.8 : sp)) continue;
    if (c.kind !== 3 && inside(c.p, c.n)) continue;
    if (c.kind === 0) Hm.add(c.p);
    H.add(c.p);
    if (c.prot) protHits++;
    kept.push(c);
  }

  // 3. chemin de chaque support : pointe, puis colonne jusqu'au radeau (ou pose sur la figurine)
  const segClear = (A, B, r) => {
    const v = sub(B, A), L = len(v);
    if (L < 1e-6) return true;
    const d = mulS(v, 1 / L);
    if (grid.hit(A, d, L)) return false;
    if (r > 0) {
      const [u, w] = perpBasis(d);
      for (const o of [u, mulS(u, -1), w, mulS(w, -1)]) if (grid.hit(add(A, mulS(o, r)), d, L)) return false;
    }
    return true;
  };
  // wide : 0 = directions habituelles ; 1 = seulement celles qu'on n'a pas encore essayées ; 2 = toutes
  const dirsFor = (n, wide = 0) => {
    // direction idéale de la pointe : à mi-chemin entre la normale et la verticale, à 40° au plus de la verticale
    // (une pointe plus couchée travaille en flexion à chaque décollement)
    let d0 = unit(add(n, DOWNV));
    const maxA = 40 * Math.PI / 180;
    const ang = Math.acos(Math.max(-1, Math.min(1, -d0[1])));
    if (ang > maxA) { const h = unit([d0[0], 0, d0[2]]); d0 = [h[0] * Math.sin(maxA), -Math.cos(maxA), h[2] * Math.sin(maxA)]; }
    const out = wide === 1 ? [] : [d0];
    const h0 = Math.atan2(d0[2], d0[0]);
    // en second passage, on cherche aussi des pointes plus couchées et entre les directions déjà essayées
    const angles = wide ? [0, 20, 35, 50, 65] : [0, 20, 35, 50], nAz = wide ? 12 : 8;
    for (const a of angles) for (let k = 0; k < nAz; k++) {
      if (wide === 1 && a < 60 && (a === 0 || (k * 30) % 45 === 0)) { if (a === 0) break; continue; }
      const az = h0 + k * Math.PI * 2 / nAz, ra = a * Math.PI / 180;
      const d = [Math.cos(az) * Math.sin(ra), -Math.cos(ra), Math.sin(az) * Math.sin(ra)];
      if (dot(d, n) > 0.15) out.push(d);
      if (a === 0) break;
    }
    return out.sort((a, b) => dot(b, d0) - dot(a, d0));
  };
  // la pointe elle-même ne doit rien traverser
  const tipClear = (c, d, L, T0, shaftR) => segClear(add(c.p, mulS(d, 0.05)), add(T0, mulS(d, clear)), 0) && segClear(add(c.p, mulS(d, L * 0.5)), T0, shaftR * 0.7 + 0.1);
  // Chemin direct jusqu'au radeau : droit, ou un coude en biais pour sortir de sous la figurine.
  // Renvoie aussi la meilleure pose possible sur une face de la figurine tournée vers le haut, pour plus tard.
  const route = (c, s, wide) => {
    let fallback = null;
    const dirs = dirsFor(c.n, wide);
    for (let di = 0; di < dirs.length; di++) {
      const d = dirs[di];
      for (const L of [s.tipL, s.tipL * 1.8, s.tipL * 3]) {
        const T0 = add(c.p, mulS(d, L));
        if (T0[1] < raftTop + 0.5) continue;
        if (!tipClear(c, d, L, T0, s.shaftR)) continue;
        if (segClear(T0, [T0[0], raftTop, T0[2]], s.shaftR + clear)) return { d, T: T0 };
        const h0 = Math.atan2(c.n[2], c.n[0]);
        // coude à 35° de la verticale ; le coude plus couché (50°) seulement au second passage, faute de mieux
        for (const [k, slope] of wide ? BENDS_WIDE : BENDS) {
          for (let j = 0; j < 8; j++) {
            const a = h0 + (j % 2 ? -1 : 1) * Math.ceil(j / 2) * Math.PI / 4;
            const Q = [T0[0] + Math.cos(a) * k, T0[1] - k / Math.tan(slope), T0[2] + Math.sin(a) * k];
            if (Q[1] < raftTop + 2) continue;
            if (!segClear(T0, Q, s.shaftR + clear * 0.6) || !segClear(Q, [Q[0], raftTop, Q[2]], s.shaftR + clear)) continue;
            return { d, T: T0, Q };
          }
        }
        // à défaut : se poser sur une face de la figurine tournée vers le haut, hors zone protégée
        const h = grid.hit(T0, DOWNV, T0[1] - raftTop);
        if (h) {
          const t = h.tri, up = X.tn[t * 3 + 1], H = add(T0, mulS(DOWNV, h.t));
          if (up > 0.2 && !protTri(t) && T0[1] - H[1] > s.tipL * 0.8 && (!fallback || up > fallback.up)) fallback = { d, T: T0, H, up, nU: [X.tn[t * 3], up, X.tn[t * 3 + 2]] };
        }
      }
    }
    return { fallback };
  };
  // Rattacher la pointe en biais à une colonne voisine déjà construite, comme une branche d'arbre
  const branch = (c, s, cols) => {
    for (const d of dirsFor(c.n, 2)) {
      for (const L of [s.tipL, s.tipL * 1.8]) {
        const T0 = add(c.p, mulS(d, L));
        if (T0[1] < raftTop + 2) continue;
        if (!tipClear(c, d, L, T0, s.shaftR)) continue;
        const near = [];
        for (const col of cols) {
          const dxz = Math.hypot(col.top[0] - T0[0], col.top[2] - T0[2]);
          if (dxz <= 10) near.push([dxz, col]);
        }
        near.sort((a, b) => a[0] - b[0]);
        for (let i = 0; i < near.length && i < 12; i++) {
          const [dxz, col] = near[i];
          for (const slope of [BRANCH, STEEP]) {
            const J = [col.top[0], Math.min(T0[1] - dxz / Math.tan(slope), col.top[1]), col.top[2]];
            if (J[1] < raftTop + 1.5) continue;
            if (!segClear(T0, J, s.shaftR + clear * 0.6)) continue;
            return { d, T: T0, J, col };
          }
        }
      }
    }
    return null;
  };
  // Îlot coincé tout près d'une autre partie de la figurine (doigt au-dessus de la cuisse, menton sur le torse) :
  // pas la place pour une pointe et une colonne, mais un petit pont jusqu'à la partie du dessous suffit à le tenir.
  const bridge = (c, s) => {
    for (const d of [DOWNV, ...dirsFor(c.n, 2)]) {
      if (dot(d, c.n) < 0.15 && d !== DOWNV) continue;
      const o = add(c.p, mulS(d, 0.05)), h = grid.hit(o, d, 3);
      if (!h || h.t < 0.1) continue;
      const t = h.tri, nU = [X.tn[t * 3], X.tn[t * 3 + 1], X.tn[t * 3 + 2]];
      if (-dot(nU, d) < 0.3 || nU[1] < -0.2 || protTri(t)) continue;
      return { d, H: add(o, mulS(d, h.t)), nU };
    }
    return null;
  };
  // Un point resté sans support est-il grave ? Un îlot qui commence vraiment dans le vide, oui : le morceau
  // manquerait. Un surplomb (ou un tout petit creux) déjà tenu par ses bords donne au pire une surface granuleuse.
  const serious = (c) => c.kind === 3 || (c.kind === 0 && !(c.pers < ISLAND_SERIOUS));
  const plate = [], onModel = [], fails = [], pending = [];
  const geo = buildMesh();
  let sidN = 0;
  for (const c of kept) {
    const heavy = c.p[1] < lowY;
    const s = { tipR: (heavy ? prm.heavyTip : prm.tip) / 2, shaftR: (heavy ? prm.heavyShaft : prm.shaft) / 2, tipL: prm.tipLen * (heavy ? 1.2 : 1), heavy };
    const r = route(c, s, 0);
    if (r.T) plate.push({ c, d: r.d, T: r.T, Q: r.Q, tipR: s.tipR, shaftR: s.shaftR, heavy, sid: sidN++ });
    else pending.push({ c, s, fallback: r.fallback });
  }
  const contacts = [];
  // segment entre deux boules : raccourci aux deux bouts pour que deux anneaux ne tombent jamais l'un sur l'autre
  const link = (A, B, r, sid) => {
    const v = sub(B, A), L = len(v), k = Math.min(r * 0.4, L * 0.2);
    if (L < 1e-6) return;
    const u = mulS(v, 1 / L);
    geo.cone(add(A, mulS(u, k)), sub(B, mulS(u, k)), r, r, sid);
  };
  const tipOf = (s) => {
    // la pointe entre un peu dans la figurine (0,15 à 0,3 mm) pour bien s'y accrocher
    const pen = Math.min(0.3, Math.max(0.15, s.tipR * 1.6));
    const A = add(s.c.p, mulS(s.d, -pen));
    geo.cone(A, s.T, s.tipR, s.shaftR, s.sid);
    geo.ball(s.T, s.shaftR * 1.05, s.sid);
    // pointe à boule (contact sphérique d'Elegoo) : une petite boule au contact, accroche plus large et arrondie
    if (prm.ball) { const rb = s.tipR * 1.25; geo.ball(add(s.c.p, mulS(s.d, rb * 0.3)), rb, s.sid); }
    contacts.push(s.c.p[0], s.c.p[1], s.c.p[2], s.c.kind, s.sid);
  };

  // 4. branches : deux colonnes voisines se rejoignent plus bas en une seule, deux fois de suite
  let cols = plate.map(s => ({ top: s.Q || s.T, r: s.shaftR, sid: s.sid, src: s }));
  for (const s of plate) {
    tipOf(s);
    if (s.Q) { link(s.T, s.Q, s.shaftR, s.sid); geo.ball(s.Q, s.shaftR * 1.05, s.sid); }
  }
  // une seule fois : chaque réunion penche deux colonnes de 35°, et moins de colonnes portent tout le poids
  for (let pass = 0; pass < 1 && prm.merge > 0; pass++) {
    const R2 = prm.merge;
    const pairs = [];
    for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) {
      const a = cols[i].top, b = cols[j].top;
      const dxz = Math.hypot(a[0] - b[0], a[2] - b[2]);
      if (dxz <= R2) pairs.push([dxz, i, j]);
    }
    pairs.sort((a, b) => a[0] - b[0]);
    const used = new Uint8Array(cols.length), next = [];
    for (const [dxz, i, j] of pairs) {
      if (used[i] || used[j]) continue;
      const a = cols[i], b = cols[j];
      const J = [(a.top[0] + b.top[0]) / 2, 0, (a.top[2] + b.top[2]) / 2];
      J[1] = Math.min(a.top[1], b.top[1]) - (dxz / 2) / Math.tan(BRANCH) - 0.3;
      if (J[1] < raftTop + 3) continue;
      // la colonne réunie est un peu plus épaisse que les deux qu'elle remplace (section × 1,2)
      const r = Math.sqrt((a.r * a.r + b.r * b.r) * 1.2);
      if (!segClear(a.top, J, a.r + clear * 0.6) || !segClear(b.top, J, b.r + clear * 0.6)) continue;
      if (!segClear(J, [J[0], raftTop, J[2]], r + clear)) continue;
      used[i] = used[j] = 1;
      link(a.top, J, a.r, a.sid); link(b.top, J, b.r, b.sid);
      geo.ball(J, r * 1.05, a.sid);
      next.push({ top: J, r, sid: a.sid });
    }
    cols = cols.filter((c, i) => !used[i]).concat(next);
  }
  // 4 bis. points restés sans chemin : on cherche plus large, puis une branche vers une colonne voisine,
  // puis une pose sur la figurine. Ce qui reste est signalé, en distinguant les vrais îlots des simples surplombs.
  let late = 0, branched = 0, bridges = 0, internal = 0, failsSerious = 0;
  pending.sort((a, b) => (serious(b.c) - serious(a.c)) || a.c.p[1] - b.c.p[1]);
  for (const q of pending) {
    const c = q.c, s = q.s;
    const r = route(c, s, 1);
    if (r.T) {
      const e = { c, d: r.d, T: r.T, Q: r.Q, tipR: s.tipR, shaftR: s.shaftR, sid: sidN++ };
      tipOf(e);
      if (e.Q) { link(e.T, e.Q, e.shaftR, e.sid); geo.ball(e.Q, e.shaftR * 1.05, e.sid); }
      cols.push({ top: e.Q || e.T, r: e.shaftR, sid: e.sid });
      late++;
      continue;
    }
    const b = branch(c, s, cols);
    if (b) {
      const e = { c, d: b.d, T: b.T, tipR: s.tipR, shaftR: Math.min(s.shaftR, b.col.r), sid: sidN++ };
      tipOf(e);
      link(e.T, b.J, e.shaftR, e.sid);
      geo.ball(b.J, Math.max(e.shaftR, b.col.r) * 1.1, e.sid);
      branched++;
      continue;
    }
    const fb = r.fallback && (!q.fallback || r.fallback.up > q.fallback.up) ? r.fallback : q.fallback;
    if (fb) {
      const e = { c, d: fb.d, T: fb.T, H: fb.H, nU: fb.nU, tipR: s.tipR, shaftR: s.shaftR * 0.85, sid: sidN++ };
      tipOf(e);
      const foot = [e.H[0], e.H[1] + Math.min(prm.tipLen, (e.T[1] - e.H[1]) * 0.4), e.H[2]];
      link(e.T, foot, e.shaftR, e.sid);
      geo.ball(foot, e.shaftR * 1.05, e.sid);
      geo.cone(foot, add(e.H, mulS(e.nU, -0.15)), e.shaftR, e.tipR, e.sid);
      if (innerW && c.w !== undefined && innerW[c.w]) internal++; else onModel.push(e);
      continue;
    }
    const grave = serious(c);
    const br = grave && bridge(c, s);
    if (br) {
      const sid = sidN++, pen = Math.min(0.3, Math.max(0.15, s.tipR * 1.6)), g = dist(c.p, br.H);
      const A = add(c.p, mulS(br.d, -pen)), B = add(br.H, mulS(br.d, Math.min(0.15, pen))), mid = add(c.p, mulS(br.d, g / 2));
      const rm = Math.min(s.shaftR, s.tipR * 1.6);
      // les deux moitiés se chevauchent un peu : jamais deux anneaux au même endroit
      geo.cone(A, add(mid, mulS(br.d, 0.06)), s.tipR, rm, sid); geo.cone(sub(mid, mulS(br.d, 0.06)), B, rm, s.tipR, sid);
      contacts.push(c.p[0], c.p[1], c.p[2], c.kind, sid);
      if (innerW && c.w !== undefined && innerW[c.w]) internal++; else bridges++;
      continue;
    }
    if (grave) failsSerious++;
    fails.push(c.p[0], c.p[1], c.p[2], grave ? 1 : 0);
  }
  // 5. colonnes jusqu'au radeau, avec un pied élargi
  const feet = [];
  for (const c of cols) {
    const footH = Math.min(1.2, Math.max(0.4, c.r * 1.5));
    const base = [c.top[0], raftTop + footH, c.top[2]];
    if (c.top[1] > base[1]) geo.cone([c.top[0], c.top[1] - c.r * 0.4, c.top[2]], [base[0], base[1] - footH * 0.4, base[2]], c.r, c.r, c.sid);
    geo.cone([c.top[0], raftTop - 0.1, c.top[2]], base, c.r * 2.4, c.r, c.sid);
    feet.push([c.top[0], c.top[2], c.r * 2.4]);
  }
  // 6. croisillons entre les grandes colonnes voisines
  const braced = new Set();
  let braces = 0;
  for (let i = 0; i < cols.length; i++) {
    const a = cols[i];
    if (a.top[1] - raftTop < 12) continue;
    let bj = -1, bd = Infinity;
    for (let j = 0; j < cols.length; j++) {
      if (j === i || cols[j].top[1] - raftTop < 12) continue;
      const d = Math.hypot(a.top[0] - cols[j].top[0], a.top[2] - cols[j].top[2]);
      if (d >= 2 && d <= 10 && d < bd) { bd = d; bj = j; }
    }
    if (bj < 0) continue;
    const key = Math.min(i, bj) + ':' + Math.max(i, bj);
    if (braced.has(key)) continue;
    braced.add(key);
    const b = cols[bj], top = Math.min(a.top[1], b.top[1]) - 2, rb = Math.min(a.r, b.r) * 0.7;
    let y = raftTop + 3, flip = false;
    const step = Math.max(bd * 1.8, 6);
    while (y + bd <= top) {
      const A = flip ? [b.top[0], y, b.top[2]] : [a.top[0], y, a.top[2]];
      const B = flip ? [a.top[0], y + bd, a.top[2]] : [b.top[0], y + bd, b.top[2]];
      if (segClear(A, B, rb + clear * 0.5)) { geo.cone(A, B, rb, rb, a.sid); braces++; }
      y += step; flip = !flip;
    }
  }
  // 7. radeau
  const raftHoles = geo.raft(feet.length ? feet : [[0, 0, 0]], prm.raft, Math.max(1.5, prm.shaft * 2.5), -1, prm.raftHoles ? { r: 1, sp: 3, avoid: feet } : null);

  // 8. vérification : îlots restés sans support, surfaces en surplomb trop loin d'un support
  const placed = new PointHash(sp);
  for (let i = 0; i < contacts.length; i += 5) placed.add([contacts[i], contacts[i + 1], contacts[i + 2]]);
  let lonely = 0;
  for (let i = 0; i < over.length; i += 3) if (!placed.near(over[i].p, sp * 1.6)) lonely++;
  const out = geo.out();
  return {
    ...out, contacts: new Float32Array(contacts), fails: new Float32Array(fails),
    stats: {
      supports: sidN, plate: plate.length + late, onModel: onModel.length, branched, bridges, internal, raftHoles, fails: fails.length / 4, failsSerious, failsMinor: fails.length / 4 - failsSerious,
      islands, protHits, columns: cols.length, braces, lonely: Math.round(lonely * 3 / Math.max(1, over.length) * 100), overArea,
    },
  };
}

// Repère d'impression : rotation autour du centre du modèle, à l'échelle, posé au-dessus du radeau
function printFrame(M, R, c, s, prm) {
  const { pos, V, idx, T, tn } = M;
  const P = new Float32Array(V * 3);
  let minY = Infinity;
  for (let i = 0; i < V; i++) {
    const x = (pos[i * 3] - c[0]) * s, y = (pos[i * 3 + 1] - c[1]) * s, z = (pos[i * 3 + 2] - c[2]) * s;
    P[i * 3] = R[0] * x + R[1] * y + R[2] * z;
    P[i * 3 + 1] = R[3] * x + R[4] * y + R[5] * z;
    P[i * 3 + 2] = R[6] * x + R[7] * y + R[8] * z;
    if (P[i * 3 + 1] < minY) minY = P[i * 3 + 1];
  }
  const ty = prm.raft + prm.lift - minY;
  for (let i = 1; i < P.length; i += 3) P[i] += ty;
  const tnP = new Float32Array(T * 3);
  for (let t = 0; t < T; t++) {
    const x = tn[t * 3], y = tn[t * 3 + 1], z = tn[t * 3 + 2];
    tnP[t * 3] = R[0] * x + R[1] * y + R[2] * z; tnP[t * 3 + 1] = R[3] * x + R[4] * y + R[5] * z; tnP[t * 3 + 2] = R[6] * x + R[7] * y + R[8] * z;
  }
  const grid = new TriGrid(P, idx);
  grid.compT = M.compT;
  return { P, tn: tnP, R, c, s, ty, minY: minY + ty, grid };
}

// Point d'entrée pour la page et les essais : tout en un
export function computeSupports(M, opt) {
  const prm = opt.prm, cache = opt.cache || {};
  let tilt = opt.tilt, az = opt.az;
  if (opt.auto) { const b = bestPose(M, opt.protect, prm); tilt = b.tilt; az = b.az; }
  const R = poseMatrix(tilt, az);
  // Figurine évidée : coque intérieure (gardée tant que la paroi ne change pas), puis trous percés du côté du
  // plateau pour cette inclinaison ; les supports sont calculés sur la figurine percée.
  let Mx = M, protect = opt.protect, extra = null, hollow = null, kH = '';
  if (opt.hollow) {
    const s = opt.s, hw = opt.hollow;
    const kS = [hw.wall, s, M.V, M.T].join('|');
    if (!cache.shell || cache.shell.key !== kS) {
      const h = Math.max(0.3, hw.wall / 5);
      cache.shell = { key: kS, sh: hollowShell(M.pos, M.idx, hw.wall / s, { h: h / s, minVol: 30 / (s * s * s), channel: 1.0 / s }) };
    }
    const sh = cache.shell.sh;
    hollow = { wall: hw.wall, hole: hw.hole, cavities: sh.ncomp, small: sh.dropped, holes: 0, undrained: 0, saved: 0, holeD: [] };
    if (sh.ncomp) {
      kH = [kS, hw.hole, tilt, az].join('|');
      if (!cache.drill || cache.drill.key !== kH) {
        const d = drillHoles({ pos: M.pos, idx: M.idx }, sh, TriGrid, { r: hw.hole / 2 / s, rMin: 1.25 / s, wall: hw.wall / s, down: [-R[3], -R[4], -R[5]], gap: 8 / s });
        cache.drill = { key: kH, d, M: prepare(d.pos, d.idx) };
      }
      const d = cache.drill.d;
      Mx = cache.drill.M;
      if (protect) { const p2 = new Uint8Array(Mx.V); p2.set(protect.subarray(0, Math.min(protect.length, Mx.V))); protect = p2; }
      const undr = new Set(d.undrained);
      hollow.holes = d.holes.length; hollow.undrained = undr.size;
      hollow.saved = sh.cavities.reduce((a, c, k) => a + (undr.has(k) ? 0 : c.vol), 0) * s * s * s;
      hollow.holeD = d.holes.map(h => +(h.r * 2 * s).toFixed(1));
      extra = { inner: d.inner, holes: d.holes, model: d };
    }
  }
  const key = [tilt, az, opt.c, opt.s, prm.lift, prm.raft, kH].join('|');
  const X = opt.frame && opt.frame.key === key ? opt.frame : printFrame(Mx, R, opt.c, opt.s, prm);
  X.key = key;
  let ex = null, holesP = [];
  if (extra) {
    // trous dans le repère d'impression, pour écarter les supports et pour l'affichage
    const rot = (n) => [R[0] * n[0] + R[1] * n[1] + R[2] * n[2], R[3] * n[0] + R[4] * n[1] + R[5] * n[2], R[6] * n[0] + R[7] * n[1] + R[8] * n[2]];
    holesP = extra.holes.map(h => {
      const C = rot(sub(h.C, X.c).map(v => v * X.s)); C[1] += X.ty;
      return { C, a: rot(h.a), r: h.r * X.s, len: opt.hollow.wall * 1.6 };
    });
    ex = { inner: extra.inner, holes: holesP };
  }
  const r = makeSupports(Mx, X, prm, protect, opt.adds, opt.dels, ex);
  if (hollow) r.stats.hollow = hollow;
  // ventouses de la figurine dans cette position (même clé que le repère : inclinaison, échelle, perçage)
  if (!cache.cups || cache.cups.key !== key) cache.cups = { key, list: findCups(X.P, Mx.idx, { h: 0.35 }) };
  r.stats.cups = cache.cups.list;
  return { ...r, tilt, az, ty: X.ty, frame: X, model: extra ? { pos: extra.model.pos, idx: extra.model.idx } : null, holes: holesP };
}
export { prepare };

// ---------- Web Worker ----------
// Le modèle est envoyé une fois (« load ») ; les calculs suivants réutilisent sa préparation et,
// si l'inclinaison n'a pas changé, la grille du repère d'impression.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let M = null, frame = null, cache = {};
  self.onmessage = (e) => {
    const d = e.data;
    try {
      if (d.op === 'load') { M = prepare(d.pos, d.idx); frame = null; cache = {}; self.postMessage({ type: 'loaded', seq: d.seq }); return; }
      if (d.op === 'build') {
        if (!M) throw new Error('modèle absent');
        const r = computeSupports(M, { ...d, frame, cache });
        frame = r.frame;
        // la figurine percée est copiée (elle reste en cache ici pour le calcul suivant)
        const model = r.model ? { pos: r.model.pos.slice(), idx: r.model.idx.slice() } : null;
        const tr = [r.pos.buffer, r.idx.buffer, r.sid.buffer, r.contacts.buffer, r.fails.buffer];
        if (model) tr.push(model.pos.buffer, model.idx.buffer);
        self.postMessage({ type: 'built', seq: d.seq, pos: r.pos, idx: r.idx, sid: r.sid, vol: r.vol, contacts: r.contacts, fails: r.fails, stats: r.stats, tilt: r.tilt, az: r.az, ty: r.ty, model, holes: r.holes }, tr);
      }
    } catch (err) {
      self.postMessage({ type: 'error', seq: d.seq, message: String(err && err.message || err) });
    }
  };
}
