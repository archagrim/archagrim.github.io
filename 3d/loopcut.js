// Atelier 3D : découpe au contour. On trace une ligne fermée sur la surface (autour d'une aile, d'un bras, d'un doigt) ;
// le maillage est fendu exactement le long de cette ligne, chaque ouverture est refermée par une membrane lisse tendue
// sur la ligne (elle peut être courbe), et des tenons y sont ajoutés. Le reste de la figurine n'est jamais touché.
// Tout se passe dans un Web Worker, qui garde le maillage entre deux réglages. Repère : celui de l'affichage.
import { samePos, planeBasis, autoConnectors, connectorIsland, toFileCoords, writeSTL } from './cut.js';
import { Delaunator, Constrainautor } from './lib/cdt.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const nx = (h) => (h % 3 === 2 ? h - 2 : h + 1);
const pv = (h) => (h % 3 === 0 ? h + 2 : h - 1);

// ---------- Maillage modifiable, avec retour en arrière ----------
// Demi-arêtes : h = 3·t + i va de T[h] à T[nx(h)] ; O[h] est la demi-arête opposée (-1 au bord) ; C[h] = 1 sur la ligne.
export class DynMesh {
  constructor(pos, idx, col) {
    const V = pos.length / 3, T0 = idx.length / 3, canon = V ? samePos(pos, V) : new Int32Array(0);
    const extra = 200000;
    this.P = new Float64Array((V + extra) * 3); this.P.set(pos);
    this.col = null;
    if (col) { this.col = new Uint8Array((V + extra) * 3); this.col.set(col); }
    this.T = new Int32Array((T0 + 2 * extra) * 3);
    this.src = new Int32Array(T0 + 2 * extra);          // triangle d'origine
    let n = 0;
    for (let t = 0; t < T0; t++) {
      const a = canon[idx[t * 3]], b = canon[idx[t * 3 + 1]], c = canon[idx[t * 3 + 2]];
      if (a === b || b === c || a === c) continue;
      this.T[n * 3] = a; this.T[n * 3 + 1] = b; this.T[n * 3 + 2] = c; this.src[n] = t; n++;
    }
    this.nT = n; this.nV = V; this.nT0 = n; this.nV0 = V; this.srcT = T0;
    this.O = new Int32Array(this.T.length).fill(-1);
    this.C = new Uint8Array(this.T.length);
    this.VH = new Int32Array(V + extra).fill(-1);
    // demi-arêtes rangées par sommet de départ, puis appariées
    const H = n * 3, start = new Int32Array(V + 1), T = this.T, O = this.O;
    for (let h = 0; h < H; h++) start[T[h] + 1]++;
    for (let i = 0; i < V; i++) start[i + 1] += start[i];
    const fill = start.slice(0, V), out = new Int32Array(H);
    for (let h = 0; h < H; h++) out[fill[T[h]]++] = h;
    let open = 0;
    for (let h = 0; h < H; h++) {
      if (O[h] >= 0) continue;
      const a = T[h], b = T[nx(h)];
      for (let k = start[b]; k < start[b + 1]; k++) { const g = out[k]; if (O[g] < 0 && T[nx(g)] === a) { O[h] = g; O[g] = h; break; } }
      if (O[h] < 0) open++;
    }
    for (let h = 0; h < H; h++) if (this.VH[T[h]] < 0) this.VH[T[h]] = h;
    this.open = open;
    this.log = [];
  }
  grow() {
    const g = (A, k) => { const B = new A.constructor(A.length + k); B.set(A); return B; };
    this.P = g(this.P, 900000); this.VH = g(this.VH, 300000);
    if (this.col) this.col = g(this.col, 900000);
    this.T = g(this.T, 1800000); this.O = g(this.O, 1800000); this.C = g(this.C, 1800000); this.src = g(this.src, 600000);
  }
  mark() { return { n: this.log.length, nV: this.nV, nT: this.nT }; }
  set(A, k, i, v) { this.log.push(k, i, A[i]); A[i] = v; }
  sT(i, v) { this.set(this.T, 0, i, v); }
  sO(i, v) { this.set(this.O, 1, i, v); }
  sC(i, v) { this.set(this.C, 2, i, v); }
  sH(i, v) { this.set(this.VH, 3, i, v); }
  back(m) {
    const L = this.log, A = [this.T, this.O, this.C, this.VH];
    for (let i = L.length - 3; i >= m.n; i -= 3) A[L[i]][L[i + 1]] = L[i + 2];
    L.length = m.n; this.nV = m.nV; this.nT = m.nT;
  }
  at(i) { const P = this.P; return [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]; }
  addV(p, rgb) {
    if ((this.nV + 4) * 3 > this.P.length || (this.nT + 8) * 3 > this.T.length) this.grow();
    const i = this.nV++;
    this.P[i * 3] = p[0]; this.P[i * 3 + 1] = p[1]; this.P[i * 3 + 2] = p[2];
    if (this.col) { const c = rgb || [255, 255, 255]; this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2]; }
    return i;
  }
  mixCol(ids, w) {
    if (!this.col) return null;
    return [0, 1, 2].map(k => Math.round(ids.reduce((s, id, j) => s + this.col[id * 3 + k] * w[j], 0)));
  }
  halfSplit(h, x) {
    // (a, b, c) → (a, x, c) et (x, b, c) ; renvoie la demi-arête x → b
    const { T, O, C } = this, b = T[nx(h)], c = T[pv(h)], hb = nx(h), t1 = this.nT++, n0 = t1 * 3, ob = O[hb];
    this.src[t1] = this.src[(h / 3) | 0];
    this.sT(n0, x); this.sT(n0 + 1, b); this.sT(n0 + 2, c);
    this.sO(n0 + 1, ob); if (ob >= 0) this.sO(ob, n0 + 1);
    this.sC(n0 + 1, C[hb]); this.sC(n0, C[h]); this.sC(n0 + 2, 0);
    this.sT(hb, x); this.sC(hb, 0);
    this.sO(hb, n0 + 2); this.sO(n0 + 2, hb);
    this.sH(b, n0 + 1);
    return n0;
  }
  splitEdge(h, t) {
    const a = this.T[h], b = this.T[nx(h)], A = this.at(a), B = this.at(b), o = this.O[h];
    const x = this.addV([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1]), A[2] + t * (B[2] - A[2])], this.mixCol([a, b], [1 - t, t]));
    const n0 = this.halfSplit(h, x);
    if (o >= 0) { const m0 = this.halfSplit(o, x); this.sO(h, m0); this.sO(m0, h); this.sO(n0, o); this.sO(o, n0); }
    else { this.sO(n0, -1); }
    this.sH(x, nx(h));
    return x;
  }
  splitFace(t, p, w) {
    const h = t * 3, a = this.T[h], b = this.T[h + 1], c = this.T[h + 2];
    const x = this.addV(p, this.mixCol([a, b, c], w)), { O, C } = this;
    const t1 = this.nT++, t2 = this.nT++, h1 = t1 * 3, h2 = t2 * 3, o1 = O[h + 1], o2 = O[h + 2];
    this.src[t1] = this.src[t2] = this.src[t];
    // t : (a, b, x) ; t1 : (b, c, x) ; t2 : (c, a, x)
    this.sT(h1, b); this.sT(h1 + 1, c); this.sT(h1 + 2, x);
    this.sT(h2, c); this.sT(h2 + 1, a); this.sT(h2 + 2, x);
    this.sC(h1, C[h + 1]); this.sC(h1 + 1, 0); this.sC(h1 + 2, 0); this.sC(h2, C[h + 2]); this.sC(h2 + 1, 0); this.sC(h2 + 2, 0);
    this.sT(h + 2, x); this.sC(h + 1, 0); this.sC(h + 2, 0);
    this.sO(h1, o1); if (o1 >= 0) this.sO(o1, h1);
    this.sO(h2, o2); if (o2 >= 0) this.sO(o2, h2);
    this.sO(h + 1, h1 + 2); this.sO(h1 + 2, h + 1);
    this.sO(h1 + 1, h2 + 2); this.sO(h2 + 2, h1 + 1);
    this.sO(h2 + 1, h + 2); this.sO(h + 2, h2 + 1);
    this.sH(x, h + 2); this.sH(a, h); this.sH(b, h1); this.sH(c, h2);
    return x;
  }
  // demi-arêtes qui partent de v (tour complet, des deux côtés si le maillage est ouvert)
  fan(v) {
    const { T, O, VH } = this, out = [], h0 = VH[v];
    if (h0 < 0) return out;
    let h = h0, k = 0;
    do { out.push(h); const o = O[pv(h)]; if (o < 0) { h = -1; break; } h = o; } while (h !== h0 && ++k < 5000);
    if (h < 0) { let g = O[h0]; while (g >= 0 && k++ < 5000) { g = nx(g); out.push(g); g = O[g]; } }
    return out;
  }
  edge(a, b) { for (const h of this.fan(a)) if (this.T[nx(h)] === b) return h; for (const h of this.fan(b)) if (this.T[nx(h)] === a) return h; return -1; }
  lock(h) { this.sC(h, 1); const o = this.O[h]; if (o >= 0) this.sC(o, 1); }
  normal(t) { const T = this.T, a = this.at(T[t * 3]), b = this.at(T[t * 3 + 1]), c = this.at(T[t * 3 + 2]); return cross(sub(b, a), sub(c, a)); }
}

// Point le plus proche sur un triangle : [distance², poids a, b, c]
function closest(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  const res = (u, v, w) => { const q = [a[0] * u + b[0] * v + c[0] * w, a[1] * u + b[1] * v + c[1] * w, a[2] * u + b[2] * v + c[2] * w], d = sub(p, q); return [dot(d, d), u, v, w]; };
  if (d1 <= 0 && d2 <= 0) return res(1, 0, 0);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return res(0, 1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return res(1 - v, v, 0); }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return res(0, 0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return res(1 - w, 0, w); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return res(0, 1 - w, w); }
  const dn = 1 / (va + vb + vc), v = vb * dn, w = vc * dn;
  return res(1 - v - w, v, w);
}
// Triangle le plus proche d'un point, parmi [t0, t1[ (ou une liste)
function nearestTri(M, p, list) {
  const { P, T } = M;
  let bd = Infinity, bt = -1, bw = null;
  const n = list ? list.length : M.nT;
  for (let k = 0; k < n; k++) {
    const t = list ? list[k] : k, a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
    // rejet rapide par la boîte du triangle
    let s = 0;
    for (let i = 0; i < 3; i++) {
      const x = p[i], u = P[a + i], v = P[b + i], w = P[c + i];
      const lo = u < v ? (u < w ? u : w) : (v < w ? v : w), hi = u > v ? (u > w ? u : w) : (v > w ? v : w);
      const e = x < lo ? lo - x : x > hi ? x - hi : 0;
      s += e * e;
    }
    if (s >= bd) continue;
    const r = closest(p, M.at(T[t * 3]), M.at(T[t * 3 + 1]), M.at(T[t * 3 + 2]));
    if (r[0] < bd) { bd = r[0]; bt = t; bw = r; }
  }
  return { t: bt, w: bw ? [bw[1], bw[2], bw[3]] : null, d: Math.sqrt(bd) };
}
// Pose un sommet sur la surface, dans le triangle t (poids w)
function insertPoint(M, t, w, tol) {
  const h = t * 3, ids = [M.T[h], M.T[h + 1], M.T[h + 2]], Q = ids.map(i => M.at(i));
  const p = [0, 1, 2].map(k => Q[0][k] * w[0] + Q[1][k] * w[1] + Q[2][k] * w[2]);
  for (let i = 0; i < 3; i++) if (len(sub(Q[i], p)) < tol) return ids[i];
  for (let i = 0; i < 3; i++) {
    // proche d'une arête (poids du sommet opposé presque nul)
    const a = Q[i], b = Q[(i + 1) % 3], ab = sub(b, a), l = len(ab), hgt = len(cross(ab, sub(p, a))) / (l || 1);
    if (hgt < tol) { const s = Math.min(0.98, Math.max(0.02, dot(sub(p, a), ab) / (l * l))); return M.splitEdge(h + i, s); }
  }
  return M.splitFace(t, p, w);
}

// ---------- Tracé d'un trait entre deux sommets, droit sur la surface ----------
// Le trait est l'intersection de la surface et d'un plan passant par les deux sommets. go = false : essai seulement.
function march(M, v0, v1, n, maxLen, go, startH) {
  const p0 = M.at(v0), k = dot(n, p0);
  const s = (i) => M.P[i * 3] * n[0] + M.P[i * 3 + 1] * n[1] + M.P[i * 3 + 2] * n[2] - k;
  const up = (i) => s(i) >= 0;
  let h = startH, cur = p0, L = 0, steps = 0;
  const ids = [];
  let last = v0;
  for (;;) {
    if (++steps > 60000) return null;
    const T = M.T, a = T[h], b = T[nx(h)], sa = s(a), sb = s(b);
    if (M.C[h]) return null;
    const A = M.at(a), B = M.at(b), le = len(sub(B, A));
    let t = sa / (sa - sb);
    if (!(t >= 0 && t <= 1)) t = 0.5;
    const m = Math.min(0.3, M.tiny / (le || 1)); t = Math.min(1 - m, Math.max(m, t));
    const q = [A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1]), A[2] + t * (B[2] - A[2])];
    L += len(sub(q, cur)); cur = q;
    if (L > maxLen) return null;
    const o = M.O[h];
    if (o < 0) return null;
    const d = T[pv(o)], ub = up(b), ud = up(d);
    if (!go) {
      if (d === v1) return { L: L + len(sub(M.at(v1), cur)) };
      if (d === v0) return null;
      h = ud === ub ? nx(o) : pv(o);
      continue;
    }
    const x = M.splitEdge(h, t);
    M.lock(nx(h));                          // x → sommet précédent
    ids.push(x); last = x;
    const m0 = M.O[h];                      // x → a, dans (x, a, d)
    if (d === v1) { M.lock(nx(o)); return { ids }; }
    h = ud === ub ? nx(m0) : pv(o);
  }
}
function starts(M, v0, n) {
  const p0 = M.at(v0), k = dot(n, p0), out = [];
  for (const g of M.fan(v0)) { const h = nx(g); if ((dot(n, M.at(M.T[h])) - k >= 0) !== (dot(n, M.at(M.T[nx(h)])) - k >= 0)) out.push(h); }
  return out;
}
const vNormal = (M, v) => { let s = [0, 0, 0]; for (const h of M.fan(v)) { const q = M.normal((h / 3) | 0); s = [s[0] + q[0], s[1] + q[1], s[2] + q[2]]; } return unit(s); };
function straight(M, v0, v1, hint, N0, N1) {
  const e = M.edge(v0, v1);
  if (e >= 0) { if (M.C[e]) return null; M.lock(e); return []; }
  const D = sub(M.at(v1), M.at(v0)), dl = len(D), du = unit(D);
  const planes = [];
  const add = (w) => { const q = cross(du, w); if (len(q) > 0.05) planes.push(unit(q)); };
  if (hint) { const k = dot(hint, du), q = [hint[0] - k * du[0], hint[1] - k * du[1], hint[2] - k * du[2]]; if (len(q) > 0.05) planes.push(unit(q)); }
  const nHint = planes.length;
  const avg = [N0[0] + N1[0], N0[1] + N1[1], N0[2] + N1[2]];
  add(avg);
  const { u, v } = planeBasis(du);
  const base = len(avg) > 1e-3 ? Math.atan2(dot(avg, v), dot(avg, u)) : 0;
  for (const deg of [12, -12, 25, -25, 40, -40, 60, -60, 90]) { const a = base + deg * Math.PI / 180; add([u[0] * Math.cos(a) + v[0] * Math.sin(a), u[1] * Math.cos(a) + v[1] * Math.sin(a), u[2] * Math.cos(a) + v[2] * Math.sin(a)]); }
  let best = null;
  for (let i = 0; i < planes.length; i++) {
    for (const h of starts(M, v0, planes[i])) {
      const r = march(M, v0, v1, planes[i], Math.min(best ? best.L : Infinity, dl * 12), false, h);
      // un plan plus incliné ne remplace le plan naturel que s'il raccourcit nettement le trait
      if (r && (!best || r.L < best.L * (i > nHint ? 0.85 : 1))) best = { L: r.L, n: planes[i], h };
    }
    if (best && i < nHint) break;
    if (best && i === nHint && best.L < dl * 1.6) break;
  }
  if (!best) return null;
  const r = march(M, v0, v1, best.n, Infinity, true, best.h);
  return r ? r.ids : null;
}

// ---------- Trait qui suit les plis ----------
// Creux de la surface, lissé (positif au fond d'un pli) : sert de guide au chemin le plus court
function creases(M) {
  if (M.crease) return M.crease;
  const V = M.nV0, T = M.T, H = M.nT0 * 3, P = M.P;
  let N = new Float32Array(V * 3), H1 = new Float32Array(V), W = new Float32Array(V);
  for (let t = 0; t < M.nT0; t++) { const q = M.normal(t); for (let i = 0; i < 3; i++) { const v = T[t * 3 + i] * 3; N[v] += q[0]; N[v + 1] += q[1]; N[v + 2] += q[2]; } }
  const norm = () => { for (let i = 0; i < V; i++) { const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1; N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; } };
  norm();
  for (let k = 0; k < 3; k++) { const Q = N.slice(); for (let h = 0; h < H; h++) { const a = T[h] * 3, b = T[nx(h)] * 3; Q[a] += N[b]; Q[a + 1] += N[b + 1]; Q[a + 2] += N[b + 2]; } N = Q; norm(); }
  let inv = 0;
  for (let t = 0; t < M.nT0; t++) { const a = M.at(T[t * 3]), b = M.at(T[t * 3 + 1]), c = M.at(T[t * 3 + 2]); inv += dot(a, cross(b, c)); }
  const sg = inv < 0 ? -1 : 1;
  for (let h = 0; h < H; h++) {
    const a = T[h], b = T[nx(h)], dx = P[b * 3] - P[a * 3], dy = P[b * 3 + 1] - P[a * 3 + 1], dz = P[b * 3 + 2] - P[a * 3 + 2], l = Math.hypot(dx, dy, dz) || 1;
    H1[a] += sg * (N[a * 3] * dx + N[a * 3 + 1] * dy + N[a * 3 + 2] * dz) / l; W[a]++;
  }
  for (let i = 0; i < V; i++) H1[i] /= W[i] || 1;
  for (let k = 0; k < 6; k++) { const Q = H1.slice(); for (let h = 0; h < H; h++) Q[T[h]] += H1[T[nx(h)]]; for (let i = 0; i < V; i++) H1[i] = Q[i] / (1 + W[i]); }
  let m = 0, c = 0;
  for (let i = 0; i < V; i += 7) if (H1[i] > 0) { m += H1[i]; c++; }
  const sc = c ? 1 / (m / c) : 1;
  for (let i = 0; i < V; i++) H1[i] *= sc;
  M.crease = H1;
  return H1;
}
class Heap {
  constructor() { this.k = []; this.v = []; }
  push(k, v) { const K = this.k, X = this.v; let i = K.length; K.push(k); X.push(v); while (i) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; X[i] = X[p]; i = p; } K[i] = k; X[i] = v; }
  pop() {
    const K = this.k, X = this.v, r = X[0], k = K.pop(), v = X.pop(), n = K.length;
    if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && K[c + 1] < K[c]) c++; if (K[c] >= k) break; K[i] = K[c]; X[i] = X[c]; i = c; } K[i] = k; X[i] = v; }
    return r;
  }
}
function shortest(M, v0, v1, fold) {
  const F = fold ? creases(M) : null, a = M.at(v0), b = M.at(v1), dl = len(sub(b, a)), T = M.T, minC = fold ? 0.12 : 1;
  for (const reach of fold ? [1.5, 2.5] : [1.6, 3, 8]) {
    const D = new Map([[v0, 0]]), from = new Map(), Q = new Heap(), done = new Set();
    Q.push(0, v0);
    while (Q.k.length) {
      const x = Q.pop();
      if (done.has(x)) continue;
      done.add(x);
      if (x === v1) break;
      const px = M.at(x), dx = D.get(x), fx = F && x < M.nV0 ? F[x] : 0;
      for (const h of M.fan(x)) for (const g of [h, pv(h)]) {
        const y = g === h ? T[nx(h)] : T[g];
        if (done.has(y) || M.C[g]) continue;
        if (y !== v1 && M.onLine && M.onLine.has(y)) continue;
        const py = M.at(y);
        if (len(sub(py, a)) + len(sub(py, b)) > dl * reach) continue;
        const fy = F && y < M.nV0 ? F[y] : fx, f = (fx + fy) / 2;
        const cost = F ? (f > 0 ? 0.12 + 0.88 / (1 + f * f * 1.5) : 1 - f * 0.6) : 1;
        const nd = dx + len(sub(py, px)) * cost;
        if (nd < (D.get(y) ?? Infinity)) { D.set(y, nd); from.set(y, x); Q.push(nd + len(sub(py, b)) * minC, y); }
      }
    }
    if (!done.has(v1)) continue;
    const path = [];
    for (let x = v1; x !== v0; x = from.get(x)) path.push(x);
    path.reverse();
    let p = v0;
    for (const x of path) { const e = M.edge(p, x); if (e >= 0) M.lock(e); p = x; }
    return path.slice(0, -1);
  }
  return null;
}

// ---------- Tour automatique ----------
// Le plus petit tour plan de la surface qui passe par le point cliqué (le poignet, la base de l'aile)
// Un tour (arêtes traversées) sépare-t-il la surface en deux ? On avance des deux côtés à la fois : si les deux
// régions se rejoignent, la partie tient ailleurs ; si l'une est épuisée, elle est détachée.
function separates(M, edges) {
  const { T, O, VH } = M;
  if (!M.vis || M.vis.length < M.nV) { M.vis = new Int32Array(M.VH.length); M.stamp = 1; }
  const vis = M.vis, A = M.stamp += 2, B = A + 1, crossed = new Set(), qa = [], qb = [];
  for (const [h, up] of edges) { crossed.add(h); if (O[h] >= 0) crossed.add(O[h]); const a = T[h], b = T[nx(h)]; const [x, y] = up ? [b, a] : [a, b]; if (vis[x] !== A) { vis[x] = A; qa.push(x); } if (vis[y] !== B) { vis[y] = B; qb.push(y); } }
  let ia = 0, ib = 0;
  while (ia < qa.length && ib < qb.length) {
    for (const [q, me, ot, turn] of [[qa, A, B, 0], [qb, B, A, 1]]) {
      const i = turn ? ib++ : ia++, v = q[i], h0 = VH[v];
      let h = h0, k = 0;
      do {
        const g = pv(h), y = T[nx(h)], z = T[g];
        if (!crossed.has(h)) { if (vis[y] === ot) return 0; if (vis[y] !== me) { vis[y] = me; q.push(y); } }
        if (!crossed.has(g)) { if (vis[z] === ot) return 0; if (vis[z] !== me) { vis[z] = me; q.push(z); } }
        h = O[g];
      } while (h >= 0 && h !== h0 && ++k < 5000);
    }
  }
  return Math.min(qa.length, qb.length);
}
export function tightLoop(M, p, near, along) {
  const hit = near || nearestTri(M, p), t0 = hit.t;
  if (t0 < 0) return null;
  const { P, T } = M;
  let N = unit(M.normal(t0));
  { // normale moyenne autour du point : les petits détails ne la font pas pencher
    const R = M.size * 0.012, s = [0, 0, 0];
    for (let t = 0; t < M.nT; t++) {
      const a = T[t * 3] * 3;
      if (Math.abs(P[a] - p[0]) > R || Math.abs(P[a + 1] - p[1]) > R || Math.abs(P[a + 2] - p[2]) > R) continue;
      const q = M.normal(t); if (dot(q, N) > 0) { s[0] += q[0]; s[1] += q[1]; s[2] += q[2]; }
    }
    if (len(s) > 0) N = unit(s);
  }
  const { u, v } = planeBasis(N);
  const w = hit.w, tri = [0, 1, 2].map(i => M.at(T[t0 * 3 + i]));
  const c0 = [0, 1, 2].map(k => tri[0][k] * w[0] + tri[1][k] * w[1] + tri[2][k] * w[2]);
  const trace = (n, max, keep) => {
    const k = dot(n, c0), s = (i) => P[i * 3] * n[0] + P[i * 3 + 1] * n[1] + P[i * 3 + 2] * n[2] - k;
    let h = -1;
    for (let i = 0; i < 3; i++) if ((s(T[t0 * 3 + i]) >= 0) !== (s(T[nx(t0 * 3 + i)]) >= 0)) { h = t0 * 3 + i; break; }
    if (h < 0) return null;
    let L = 0, prev = null, first = null, steps = 0;
    const out = keep ? [] : null, cross = [];
    for (;;) {
      if (++steps > 200000) return null;
      const a = T[h], b = T[nx(h)], sa = s(a), sb = s(b), f = sa / (sa - sb || 1), A = a * 3, B = b * 3;
      const q = [P[A] + f * (P[B] - P[A]), P[A + 1] + f * (P[B + 1] - P[A + 1]), P[A + 2] + f * (P[B + 2] - P[A + 2])];
      if (prev) L += len(sub(q, prev)); else first = q;
      prev = q;
      if (keep) { q.push((h / 3) | 0); out.push(q); cross.push([h, sb >= 0]); }
      if (L > max) return null;
      const o = M.O[h];
      if (o < 0) return null;
      const d = T[pv(o)];
      h = (s(d) >= 0) === (sb >= 0) ? nx(o) : pv(o);
      if (((o / 3) | 0) === t0) return { L: L + len(sub(first, prev)), pts: out, cross };
    }
  };
  const dir = (th, ph) => { const c = Math.cos(ph), s = Math.sin(ph); return [0, 1, 2].map(k => c * (Math.cos(th) * u[k] + Math.sin(th) * v[k]) + s * N[k]); };
  let n, r;
  if (along) {
    // tour en travers d'une direction donnée : le plus court
    let best = null; const w = planeBasis(along);
    for (const tilt of [0, 18, 36]) for (let k = 0; k < (tilt ? 8 : 1); k++) {
      const a = k * Math.PI / 4, c = Math.cos(tilt * Math.PI / 180), q = Math.sin(tilt * Math.PI / 180), m = [0, 1, 2].map(i => along[i] * c + (w.u[i] * Math.cos(a) + w.v[i] * Math.sin(a)) * q);
      const e = trace(m, best ? best.L : Infinity, false);
      if (e && e.L > M.tiny * 20) best = { L: e.L, m };
    }
    if (!best) return null;
    n = best.m; r = trace(n, Infinity, true);
  } else {
    const all = [];
    for (let ph = -24; ph <= 24; ph += 12) for (let th = 0; th < 180; th += 9) { const a = th * Math.PI / 180, b = ph * Math.PI / 180, e = trace(dir(a, b), M.size * 6, false); if (e && e.L > M.tiny * 20) all.push({ L: e.L, th: a, ph: b }); }
    if (!all.length) return null;
    all.sort((x, y) => x.L - y.L);
    // le plus court qui détache quelque chose ; à défaut, le plus court tout court
    let best = null, tests = 0, prev = -1; const t00 = Date.now();
    for (const e of all) {
      if (e.L < prev * 1.01) continue;
      prev = e.L;
      if (++tests > 14 || Date.now() - t00 > 1500) break;
      const k = separates(M, trace(dir(e.th, e.ph), Infinity, true).cross);
      if (k > 12) { best = e; break; }
    }
    const frees = !!best;
    if (!best) best = all[0];
    const first = best;
    for (const st of [4, 1.5]) { const { th, ph } = best; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const a = th + i * st * Math.PI / 180, b = ph + j * st * Math.PI / 180; if ((!i && !j) || Math.abs(b) > 0.53) continue; const e = trace(dir(a, b), best.L * 0.999, false); if (e && e.L > best.L * 0.7) best = { L: e.L, th: a, ph: b }; } }
    n = dir(best.th, best.ph); r = trace(n, Infinity, true);
    // le tour affiné doit toujours détacher la partie, sinon on revient au premier
    if (frees && (!r || separates(M, r.cross) <= 12)) { n = dir(first.th, first.ph); r = trace(n, Infinity, true); }
    if (r) r.frees = frees;
  }
  if (!r) return null;
  // huit points répartis le long du tour, qu'on pourra déplacer ; le premier est le point cliqué
  const K = 8, pts = [c0.concat(t0)];
  let i0 = 0, bd = Infinity;
  r.pts.forEach((q, i) => { const d = len(sub(q, c0)); if (d < bd) { bd = d; i0 = i; } });
  const ring = r.pts.slice(i0).concat(r.pts.slice(0, i0));
  let acc = 0, next = r.L / K;
  for (let i = 1; i < ring.length && pts.length < K; i++) { acc += len(sub(ring[i], ring[i - 1])); if (acc >= next) { pts.push(ring[i]); next += r.L / K; } }
  return { pts: pts.map(q => q.slice(0, 3)), tris: pts.map(q => q[3]), hint: n, L: r.L, frees: r.frees };
}

// ---------- Membrane : la face de coupe tendue sur la ligne ----------
function polyArea2(Q) { let a = 0; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) a += Q[j][0] * Q[i][1] - Q[i][0] * Q[j][1]; return a / 2; }
function inside2(x, y, Q) { let c = false; for (let i = 0, j = Q.length - 1; i < Q.length; j = i++) if ((Q[i][1] > y) !== (Q[j][1] > y) && x < (Q[j][0] - Q[i][0]) * (y - Q[i][1]) / (Q[j][1] - Q[i][1]) + Q[i][0]) c = !c; return c; }
function isSimple(Q) {
  const n = Q.length, o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  // segments rangés par x : on ne compare que ceux qui se recouvrent
  const S = Q.map((a, i) => { const b = Q[(i + 1) % n]; return { a, b, i, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]) }; });
  for (const s of S) if (Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1]) < 1e-9) return false;
  const R = S.slice().sort((p, q) => p.x0 - q.x0);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n && R[j].x0 <= R[i].x1; j++) {
    const p = R[i], q = R[j], d = Math.abs(p.i - q.i);
    if (Math.max(p.a[1], p.b[1]) < Math.min(q.a[1], q.b[1]) || Math.max(q.a[1], q.b[1]) < Math.min(p.a[1], p.b[1])) continue;
    if (d === 1 || d === n - 1) {
      // deux segments qui se suivent : seulement un demi-tour exact
      const [m, z, w] = p.b === q.a ? [p.a, p.b, q.b] : [q.a, q.b, p.b];
      if (o(m, z, w) === 0 && (m[0] - z[0]) * (w[0] - z[0]) + (m[1] - z[1]) * (w[1] - z[1]) > 0) return false;
      continue;
    }
    if (o(p.a, p.b, q.a) * o(p.a, p.b, q.b) <= 0 && o(q.a, q.b, p.a) * o(q.a, q.b, p.b) <= 0) return false;
  }
  return true;
}
export function membrane(X) {
  const n0 = X.length;
  const n = [0, 0, 0];
  for (let i = 0, j = n0 - 1; i < n0; j = i++) { const c = cross(X[j], X[i]); n[0] += c[0]; n[1] += c[1]; n[2] += c[2]; }
  const N = unit(n), { u, v } = planeBasis(N);
  const flat = X.map(p => [dot(p, u), dot(p, v)]);
  // la ligne vue dans son plan moyen ; si elle s'y replie, on la lisse juste assez pour qu'elle ne se croise plus
  let Q = flat, ok = isSimple(Q), rounds = 0;
  const cx = flat.reduce((s, q) => s + q[0], 0) / n0, cy = flat.reduce((s, q) => s + q[1], 0) / n0;
  while (!ok && rounds < 9) {
    const it = 4 << rounds;
    for (let k = 0; k < it; k++) Q = Q.map((q, i) => { const a = Q[(i + n0 - 1) % n0], b = Q[(i + 1) % n0]; return [q[0] * 0.4 + (a[0] + b[0]) * 0.3, q[1] * 0.4 + (a[1] + b[1]) * 0.3]; });
    rounds++; ok = polyArea2(Q) > 0 && isSimple(Q);
  }
  if (!ok) {
    let L = 0; const acc = X.map((p, i) => { const r = L; L += len(sub(X[(i + 1) % n0], p)); return r; });
    const R = L / (2 * Math.PI), a0 = Math.atan2(flat[0][1] - cy, flat[0][0] - cx);
    Q = acc.map(s => [cx + R * Math.cos(a0 + 2 * Math.PI * s / L), cy + R * Math.sin(a0 + 2 * Math.PI * s / L)]);
  }
  const area = Math.abs(polyArea2(Q));
  let per = 0; for (let i = 0; i < n0; i++) per += Math.hypot(Q[i][0] - Q[(i + 1) % n0][0], Q[i][1] - Q[(i + 1) % n0][1]);
  const sp = Math.max(Math.sqrt(area / 3000), 1e-6), pts = Q.slice();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of Q) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  // points intérieurs en nid d'abeille, un peu en retrait du bord (bords rangés dans une grille)
  const cell = sp, near = new Map(), key = (i, j) => i * 100003 + j;
  for (let i = 0; i < n0; i++) { const a = Q[i], b = Q[(i + 1) % n0], k = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / (cell * 0.5))); for (let s = 0; s < k; s++) { const x = a[0] + (b[0] - a[0]) * s / k, y = a[1] + (b[1] - a[1]) * s / k, id = key(Math.floor((x - x0) / cell), Math.floor((y - y0) / cell)); let l = near.get(id); if (!l) near.set(id, l = []); l.push(x, y); } }
  const clear = (x, y) => { const i = Math.floor((x - x0) / cell), j = Math.floor((y - y0) / cell); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = near.get(key(i + a, j + b)); if (l) for (let k = 0; k < l.length; k += 2) if (Math.hypot(l[k] - x, l[k + 1] - y) < sp * 0.7) return false; } return true; };
  let row = 0;
  for (let y = y0 + sp / 2; y < y1; y += sp * 0.866, row++) for (let x = x0 + (row & 1 ? sp / 2 : 0); x < x1; x += sp) if (clear(x, y) && inside2(x, y, Q)) pts.push([x, y]);
  const del = new Delaunator(Float64Array.from(pts.flat()));
  const con = new Constrainautor(del);
  for (let i = 0; i < n0; i++) con.constrainOne(i, (i + 1) % n0);
  const tris = [];
  for (let t = 0; t < del.triangles.length; t += 3) {
    let [a, b, c] = [del.triangles[t], del.triangles[t + 1], del.triangles[t + 2]];
    const A = pts[a], B = pts[b], D = pts[c];
    if ((B[0] - A[0]) * (D[1] - A[1]) - (B[1] - A[1]) * (D[0] - A[0]) < 0) [b, c] = [c, b];
    if (a < n0 && b < n0 && c < n0) { if (!inside2((A[0] + B[0] + D[0]) / 3, (A[1] + B[1] + D[1]) / 3, Q)) continue; }
    tris.push(a, b, c);
  }
  // position des points intérieurs : écart au plan moyen lissé (Laplace, poids cotangente)
  const K = pts.length, E = new Map(), W = Array.from({ length: K }, () => []);
  for (let t = 0; t < tris.length; t += 3) for (let i = 0; i < 3; i++) {
    const a = tris[t + i], b = tris[t + (i + 1) % 3], c = tris[t + (i + 2) % 3], ax = pts[a][0] - pts[c][0], ay = pts[a][1] - pts[c][1], bx = pts[b][0] - pts[c][0], by = pts[b][1] - pts[c][1];
    const w = (ax * bx + ay * by) / Math.max(1e-12, Math.abs(ax * by - ay * bx)) / 2, id = a < b ? a * K + b : b * K + a;
    E.set(id, (E.get(id) || 0) + w);
  }
  for (const [id, w0] of E) { const a = Math.floor(id / K), b = id % K, w = Math.max(1e-4, w0); W[a].push(b, w); W[b].push(a, w); }
  const mid = X.reduce((s, p) => s + dot(p, N), 0) / n0;
  const plane = (q) => [0, 1, 2].map(k => u[k] * q[0] + v[k] * q[1] + N[k] * mid);
  const Y = pts.map((q, i) => { const b = plane(q); return i < n0 ? sub(X[i], b) : [0, 0, 0]; });
  // gradient conjugué, une composante à la fois
  const m = K - n0;
  if (m > 0) for (let k = 0; k < 3; k++) {
    const x = new Float64Array(m), r = new Float64Array(m), dg = new Float64Array(m), z = new Float64Array(m), p = new Float64Array(m), Ap = new Float64Array(m);
    for (let i = 0; i < m; i++) { const l = W[i + n0]; let s = 0, d = 0; for (let j = 0; j < l.length; j += 2) { d += l[j + 1]; if (l[j] < n0) s += l[j + 1] * Y[l[j]][k]; } r[i] = s; dg[i] = d || 1; z[i] = r[i] / dg[i]; p[i] = z[i]; }
    let rz = 0; for (let i = 0; i < m; i++) rz += r[i] * z[i];
    const stop = rz * 1e-16 + 1e-30;
    for (let it = 0; it < 600 && rz > stop; it++) {
      let pA = 0;
      for (let i = 0; i < m; i++) { const l = W[i + n0]; let s = dg[i] * p[i]; for (let j = 0; j < l.length; j += 2) if (l[j] >= n0) s -= l[j + 1] * p[l[j] - n0]; Ap[i] = s; pA += p[i] * s; }
      const al = rz / pA; let r2 = 0;
      for (let i = 0; i < m; i++) { x[i] += al * p[i]; r[i] -= al * Ap[i]; z[i] = r[i] / dg[i]; r2 += r[i] * z[i]; }
      const be = r2 / rz; rz = r2;
      for (let i = 0; i < m; i++) p[i] = z[i] + be * p[i];
    }
    for (let i = 0; i < m; i++) Y[i + n0][k] = x[i];
  }
  const pos = pts.map((q, i) => { if (i < n0) return X[i].slice(); const b = plane(q); return [b[0] + Y[i][0], b[1] + Y[i][1], b[2] + Y[i][2]]; });
  const poly = new Float64Array(n0 * 2); flat.forEach((q, i) => { poly[i * 2] = q[0]; poly[i * 2 + 1] = q[1]; });
  return { n: N, u, v, nb: n0, pos, tris, folded: !ok, sec: { loops: [poly], islands: [{ outer: 0, holes: [], area: Math.abs(polyArea2(flat)) }] }, area: Math.abs(polyArea2(flat)), per };
}
// Point de la membrane à la verticale (le long de sa normale) d'un point de son plan
function onMembrane(mb, x, y) {
  let best = null, bd = Infinity;
  for (let t = 0; t < mb.tris.length; t += 3) {
    const [A, B, C] = [mb.pos[mb.tris[t]], mb.pos[mb.tris[t + 1]], mb.pos[mb.tris[t + 2]]].map(p => [dot(p, mb.u), dot(p, mb.v), p]);
    const D = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (Math.abs(D) < 1e-14) continue;
    const b = ((x - A[0]) * (C[1] - A[1]) - (y - A[1]) * (C[0] - A[0])) / D, c = ((B[0] - A[0]) * (y - A[1]) - (B[1] - A[1]) * (x - A[0])) / D, a = 1 - b - c;
    const out = Math.max(0, -a, -b, -c);
    if (out < bd) { bd = out; best = { t: t / 3, w: [a, b, c].map(q => Math.max(0, q)), p: [0, 1, 2].map(k => A[2][k] * a + B[2][k] * b + C[2][k] * c) }; if (!out) break; }
  }
  if (best) { const s = best.w[0] + best.w[1] + best.w[2]; best.w = best.w.map(q => q / s); }
  return bd < 1e-6 ? best : null;
}

// Matière le long d'une direction, depuis un point : triangles rangés en colonnes le long de cette direction
function columns(M, n, box) {
  const { u, v } = planeBasis(n), G = 96, [x0, y0, x1, y1] = box, sx = G / (x1 - x0 || 1), sy = G / (y1 - y0 || 1);
  const bins = new Map(), { P, T } = M;
  const U = (i) => P[i * 3] * u[0] + P[i * 3 + 1] * u[1] + P[i * 3 + 2] * u[2], V = (i) => P[i * 3] * v[0] + P[i * 3 + 1] * v[1] + P[i * 3 + 2] * v[2];
  for (let t = 0; t < M.nT; t++) {
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2], ua = U(a), ub = U(b), uc = U(c), lo = Math.min(ua, ub, uc), hi = Math.max(ua, ub, uc);
    if (hi < x0 || lo > x1) continue;
    const va = V(a), vb = V(b), vc = V(c), l2 = Math.min(va, vb, vc), h2 = Math.max(va, vb, vc);
    if (h2 < y0 || l2 > y1) continue;
    for (let i = Math.max(0, Math.floor((lo - x0) * sx)); i <= Math.min(G - 1, Math.floor((hi - x0) * sx)); i++) for (let j = Math.max(0, Math.floor((l2 - y0) * sy)); j <= Math.min(G - 1, Math.floor((h2 - y0) * sy)); j++) { const k = i * G + j; let l = bins.get(k); if (!l) bins.set(k, l = []); l.push(t); }
  }
  // renvoie { inside, up, down } : dans la matière ou non, et la distance jusqu'à en sortir de chaque côté
  return (p) => {
    const x = dot(p, u), y = dot(p, v), z = dot(p, n), i = Math.floor((x - x0) * sx), j = Math.floor((y - y0) * sy), l = bins.get(i * G + j) || [], hits = [];
    for (const t of l) {
      const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2], ax = U(a), ay = V(a), bx = U(b), by = V(b), cx = U(c), cy = V(c), D = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      if (Math.abs(D) < 1e-16) continue;
      const wb = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / D, wc = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / D, wa = 1 - wb - wc;
      if (wa < 0 || wb < 0 || wc < 0) continue;
      hits.push([wa * dot(M.at(a), n) + wb * dot(M.at(b), n) + wc * dot(M.at(c), n) - z, D > 0 === M.sg > 0 ? 1 : -1]);   // +1 : la surface regarde vers +n (sortie)
    }
    const walk = (s) => { const f = hits.filter(q => q[0] * s > 0).map(q => [q[0] * s, q[1] * s]).sort((a, b) => a[0] - b[0]); let w = f.reduce((k, q) => k + q[1], 0); if (w <= 0) return 0; for (const q of f) { w -= q[1]; if (w <= 0) return q[0]; } return Infinity; };
    const up = walk(1), down = walk(-1);
    return { inside: up > 0 && down > 0, up, down };
  };
}

// ---------- Session : contours posés, pièces, aperçu ----------
export class LoopCutter {
  constructor(pos, idx, col, scale) {
    this.M = new DynMesh(pos, idx, col);
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], vol = 0;
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { if (pos[i + k] < lo[k]) lo[k] = pos[i + k]; if (pos[i + k] > hi[k]) hi[k] = pos[i + k]; }
    const M = this.M;
    for (let t = 0; t < M.nT; t++) vol += dot(M.at(M.T[t * 3]), cross(M.at(M.T[t * 3 + 1]), M.at(M.T[t * 3 + 2])));
    M.sg = vol < 0 ? -1 : 1;
    M.size = len(sub(hi, lo)); M.tiny = Math.max(0.002 / scale, M.size * 1e-6);
    this.scale = scale; this.zero = M.mark(); this.hits = new Map(); this.key = null;
  }
  hit(p) { const k = p.map(x => x.toFixed(5)).join(); let r = this.hits.get(k); if (!r) { this.M.back(this.zero); this.key = null; r = nearestTri(this.M, p); if (this.hits.size > 500) this.hits.clear(); this.hits.set(k, r); } return r; }
  // retient le triangle d'un point déjà connu, pour ne pas le rechercher dans tout le maillage
  know(p, t) { const M = this.M, r = closest(p, M.at(M.T[t * 3]), M.at(M.T[t * 3 + 1]), M.at(M.T[t * 3 + 2])); const h = { t, w: [r[1], r[2], r[3]], d: Math.sqrt(r[0]) }; this.hits.set(p.map(x => x.toFixed(5)).join(), h); return h; }
  slot(t) { const M = this.M; if (t < M.nT0) return t; const v = M.src[t]; let a = 0, b = M.nT0 - 1; while (a < b) { const m = (a + b) >> 1; if (M.src[m] < v) a = m + 1; else b = m; } return a; }
  loopAt(p, near, along) { const l = tightLoop(this.M, p, near, along); if (l) { l.pts.forEach((q, i) => this.know(q, l.tris[i])); delete l.tris; } return l; }
  auto(p) { const h = this.hit(p); this.M.back(this.zero); this.key = null; return this.loopAt(p, h); }
  // loops : [{ pts, closed, hint, fold }] → lignes posées sur le maillage (sommets), ou l'erreur de chacune
  embed(loops) {
    const M = this.M, spots = loops.map(l => l.pts.map(p => this.hit(p)));
    M.back(this.zero); this.key = null; M.onLine = new Set();
    const tol = 0.008 / this.scale, res = [];
    const vs = loops.map((l, i) => l.pts.map((p, j) => {
      const s = spots[i][j], o = M.src[s.t], list = [s.t];
      for (let t = M.nT0; t < M.nT; t++) if (M.src[t] === o) list.push(t);
      const r = list.length > 1 ? nearestTri(M, p, list) : s;
      return insertPoint(M, r.t, r.w, tol);
    }));
    for (const l of vs) for (const x of l) M.onLine.add(x);
    loops.forEach((l, i) => {
      const ids = [], V = vs[i].filter((x, j) => x !== vs[i][(j + vs[i].length - 1) % vs[i].length] || vs[i].length === 1);
      const segs = l.closed ? V.length : V.length - 1, NV = V.map(x => vNormal(M, x));
      let err = null;
      for (let j = 0; j < segs && !err; j++) {
        const a = V[j], b = V[(j + 1) % V.length];
        ids.push(a);
        let mid = l.fold ? shortest(M, a, b, true) : straight(M, a, b, l.hint, NV[j], NV[(j + 1) % V.length]);
        if (!mid) mid = l.fold ? straight(M, a, b, null, NV[j], NV[(j + 1) % V.length]) : shortest(M, a, b, false);
        if (!mid) { err = 'path'; break; }
        for (const x of mid) { ids.push(x); M.onLine.add(x); }
      }
      if (!l.closed && V.length) ids.push(V[V.length - 1]);
      if (!err && l.closed && (V.length < 3 || new Set(ids).size !== ids.length)) err = V.length < 3 ? 'few' : 'cross';
      res.push({ ids, closed: !!l.closed, err });
    });
    return res;
  }
  // pièces séparées par les lignes fermées
  regions(lines) {
    const M = this.M, { T, O, C } = M, n = M.nT, lab = new Int32Array(n).fill(-1), stack = new Int32Array(n);
    let k = 0;
    for (let s = 0; s < n; s++) {
      if (lab[s] >= 0) continue;
      let top = 0; stack[top++] = s; lab[s] = k;
      while (top) { const t = stack[--top]; for (let i = 0; i < 3; i++) { const h = t * 3 + i, o = O[h]; if (o < 0 || C[h]) continue; const q = (o / 3) | 0; if (lab[q] < 0) { lab[q] = k; stack[top++] = q; } } }
      k++;
    }
    const cuts = lines.map(l => {
      if (!l.closed || l.err) return null;
      const h = M.edge(l.ids[0], l.ids[1]);
      const fwd = T[h] === l.ids[0], L = lab[(h / 3) | 0], R = O[h] >= 0 ? lab[(O[h] / 3) | 0] : -1;
      return fwd ? { left: L, right: R } : { left: R, right: L };
    });
    const touched = new Set(); for (const c of cuts) if (c) { touched.add(c.left); touched.add(c.right); }
    // les morceaux à part (griffes, boucles…) suivent la pièce la plus proche
    const map = new Int32Array(k).fill(-1), list = [...touched].filter(x => x >= 0);
    list.forEach((x, i) => { map[x] = i; });
    if (k > list.length && list.length > 1) this.follow(lab, map, k);
    for (let i = 0; i < k; i++) if (map[i] < 0) map[i] = list.length ? this.big(lab, map, list) : 0;
    for (let t = 0; t < n; t++) lab[t] = map[lab[t]];
    const NR = Math.max(1, list.length), info = Array.from({ length: NR }, () => ({ area: 0, tris: 0 }));
    const P = M.P;
    for (let t = 0; t < n; t++) {
      const r = info[lab[t]], a = T[t * 3] * 3, b = T[t * 3 + 1] * 3, c = T[t * 3 + 2] * 3;
      const ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], az = P[b + 2] - P[a + 2], bx = P[c] - P[a], by = P[c + 1] - P[a + 1], bz = P[c + 2] - P[a + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
      r.area += Math.sqrt(x * x + y * y + z * z) / 2; r.tris++;
    }
    return { lab, NR, info, cuts: cuts.map(c => c && { left: map[c.left], right: map[c.right], stuck: c.left === c.right }) };
  }
  // chemin le plus court sur la surface d'un côté de la ligne à l'autre sans la traverser : il montre où la partie tient
  leak(line) {
    const M = this.M, { T, O, C } = M, from = new Int32Array(M.nT).fill(-2), Q = [], goal = new Uint8Array(M.nT), n = line.ids.length;
    for (let i = 0; i < n; i++) {
      const a = line.ids[i], h = M.edge(a, line.ids[(i + 1) % n]);
      if (h < 0) continue;
      const L = T[h] === a ? h : O[h], R = T[h] === a ? O[h] : h;
      if (L >= 0 && from[(L / 3) | 0] === -2) { from[(L / 3) | 0] = -1; Q.push((L / 3) | 0); }
      if (R >= 0) goal[(R / 3) | 0] = 1;
    }
    for (let i = 0; i < Q.length; i++) {
      const t = Q[i];
      if (goal[t]) {
        const path = []; for (let x = t; x >= 0; x = from[x]) path.push([0, 1, 2].map(k => (M.P[T[x * 3] * 3 + k] + M.P[T[x * 3 + 1] * 3 + k] + M.P[T[x * 3 + 2] * 3 + k]) / 3).concat(this.slot(x)));
        return path;
      }
      for (let k = 0; k < 3; k++) { const h = t * 3 + k, o = O[h]; if (o < 0 || C[h]) continue; const q = (o / 3) | 0; if (from[q] === -2) { from[q] = t; Q.push(q); } }
    }
    return null;
  }
  // ajoute les contours manquants : à chaque fois, le tour le plus étroit en travers du chemin qui relie encore la partie
  complete(loops, max = 10) {
    const add = [], t0 = Date.now();
    for (let k = 0; k <= max; k++) {
      const all = loops.concat(add), lines = this.embed(all);
      if (lines.some(l => l.err)) return add.length ? { ok: false, add: [] } : { ok: false, add: [] };
      const reg = this.regions(lines), i = reg.cuts.findIndex(c => c && c.stuck);
      if (i < 0) return { ok: true, add };
      if (k === max || Date.now() - t0 > 20000) break;
      const path = this.leak(lines[i]);
      if (!path || path.length < 4) break;
      // points répartis le long du chemin, à distance des lignes déjà tracées
      const M = this.M, ends = lines.flatMap(l => l.ids.filter((x, j) => j % 4 === 0).map(x => M.at(x)));
      const acc = [0]; for (let j = 1; j < path.length; j++) acc.push(acc[j - 1] + len(sub(path[j], path[j - 1])));
      const tot = acc[acc.length - 1], spots = [];
      for (let q = 1; q < 24; q++) { const g = tot * q / 24, j = acc.findIndex(x => x >= g); if (j < 1) continue; const a = path[Math.max(0, j - 6)], b = path[Math.min(path.length - 1, j + 6)], p = path[j].slice(0, 3), tri = path[j][3]; let d = Infinity; for (const e of ends) d = Math.min(d, len(sub(e, p))); spots.push({ p, tri, dir: unit(sub(b, a)), d }); }
      const far = spots.filter(q => q.d > M.size * 0.004);
      M.back(this.zero); this.key = null;
      let best = null;
      for (const q of far.length ? far : spots) { const l = this.loopAt(q.p, this.know(q.p, q.tri), q.dir); if (l && (!best || l.L < best.L)) best = l; }
      if (!best) break;
      add.push({ pts: best.pts, closed: true, hint: best.hint, fold: false, auto: true });
    }
    return { ok: false, add: [] };
  }
  big(lab, map, list) { if (this._big === undefined) { const c = new Array(list.length).fill(0); for (let t = 0; t < this.M.nT; t++) { const m = map[lab[t]]; if (m >= 0) c[m]++; } this._big = c.indexOf(Math.max(...c)); } return this._big; }
  follow(lab, map, k) {
    const M = this.M, { P, T } = M, G = 80, lo = [Infinity, Infinity, Infinity];
    for (let i = 0; i < M.nV; i++) for (let q = 0; q < 3; q++) if (P[i * 3 + q] < lo[q]) lo[q] = P[i * 3 + q];
    const s = G / (M.size || 1), cid = (x, y, z) => (x * 128 + y) * 128 + z, cell = (v) => [0, 1, 2].map(q => Math.min(127, Math.max(0, Math.floor((P[v * 3 + q] - lo[q]) * s))));
    const bins = new Map(), votes = new Map(), cnt = new Int32Array(k);
    for (let t = 0; t < M.nT; t++) cnt[lab[t]]++;
    for (let t = 0; t < M.nT; t++) {
      const L = lab[t];
      if (map[L] >= 0) { const v = T[t * 3], c = cell(v), id = cid(...c); let b = bins.get(id); if (!b) bins.set(id, b = []); b.push(v, map[L]); }
    }
    const seen = new Int32Array(k);
    for (let t = 0; t < M.nT; t++) {
      const L = lab[t];
      if (map[L] >= 0) continue;
      const step = Math.max(1, Math.floor(cnt[L] / 24));
      if (seen[L]++ % step) continue;
      const v = T[t * 3], c = cell(v), p = M.at(v);
      let best = -1, bd = Infinity;
      for (let r = 0; r < 12; r++) {
        for (let x = c[0] - r; x <= c[0] + r; x++) for (let y = c[1] - r; y <= c[1] + r; y++) for (let z = c[2] - r; z <= c[2] + r; z++) {
          if (Math.max(Math.abs(x - c[0]), Math.abs(y - c[1]), Math.abs(z - c[2])) !== r) continue;
          const b = bins.get(cid(x, y, z)); if (!b) continue;
          for (let i = 0; i < b.length; i += 2) { const d = len(sub(M.at(b[i]), p)); if (d < bd) { bd = d; best = b[i + 1]; } }
        }
        if (best >= 0 && bd < r / s) break;
      }
      if (best >= 0) { let w = votes.get(L); if (!w) votes.set(L, w = new Map()); w.set(best, (w.get(best) || 0) + 1); }
    }
    for (const [L, w] of votes) { let b = -1, n = 0; for (const [r, c] of w) if (c > n) { n = c; b = r; } map[L] = b; }
  }
  // tenons d'une face de coupe : placés automatiquement (diamètre réduit s'il ne tient pas) ou à la main
  joints(mb, cut, info, opt, manual, look) {
    const s = this.scale, out = [], warn = new Set();
    if (opt.kind === 'none') return { list: out, warn, d: opt.d };
    // le tenon est sur la petite pièce (l'aile, la main), le trou dans la grande, sauf demande contraire
    const partLeft = info[cut.left].area <= info[cut.right].area, pegLeft = opt.flip ? !partLeft : partLeft;
    const dir = (pegLeft ? -1 : 1) * this.M.sg;                  // la pièce de gauche est du côté de la normale : son tenon va vers -n
    let d = opt.d, C = manual;
    // taille automatique, d'après la face : deux tenons moyens si possible (la pièce ne tourne pas), sinon un seul plus gros
    const D = 2 * Math.sqrt(mb.area / Math.PI), size = (k) => Math.max(1.2 / s, Math.min(10 / s, D * k));
    const place = (d0, min, want) => { for (d = d0; d >= min - 1e-9; d *= 0.88) { const c = autoConnectors(mb.sec, { ...opt, d, wall: Math.min(opt.wall, Math.max(0.6 / s, d * 0.4)) }); if (c.length >= want) return c; } return []; };
    if (opt.fit) {
      if (C) d = size(C.length > 1 ? 0.2 : 0.4);
      else {
        if (D * 0.2 >= 1.5 / s && !opt.one) C = this.pair(mb, opt, D, size(0.22), Math.max(1.5 / s, Math.min(size(0.22), D * 0.12)), (q) => { d = q; });
        if (!C) { C = place(size(0.4), 1.2 / s, 1); opt = { ...opt, one: true }; }
      }
      opt = { ...opt, h: Math.max(2 / s, d * 1.3) };
    } else if (!C) { C = place(opt.d, 1.2 / s, 1); if (C.length && d < opt.d) warn.add('small'); }
    for (const [x, y] of C) {
      const wall = Math.min(opt.wall, Math.max(0.6 / s, d * 0.4)), rh = (d + opt.gap) / 2;
      let dd = d;
      if (manual) { while (dd >= 1.2 / s && connectorIsland(mb.sec, x, y, { ...opt, d: dd, wall }) < 0) dd *= 0.88; if (dd < 1.2 / s) { warn.add('edge'); continue; } if (dd < d && !opt.fit) warn.add('small'); }
      const c = onMembrane(mb, x, y);
      if (!c) { warn.add('edge'); continue; }
      let up = Infinity, down = Infinity;
      for (let i = -1; i < 8; i++) {
        const q = i < 0 ? c : onMembrane(mb, x + rh * Math.cos(i * Math.PI / 4), y + rh * Math.sin(i * Math.PI / 4));
        if (!q) { up = down = 0; break; }
        const r = look(q.p); up = Math.min(up, r.up); down = Math.min(down, r.down);
      }
      const ex = 0.3 / s, two = opt.kind === 'dowel', room = (two ? Math.min(up, down) : dir > 0 ? up : down) - wall - ex;
      let h = two ? opt.h / 2 : opt.h;
      if (room < h) { if (room < 1 / s) { warn.add('thin'); continue; } h = room; warn.add('short'); }
      out.push({ x, y, d: dd, h, dir, p: c.p, two, pegLeft });
    }
    // un des deux n'a pas la profondeur voulue : un seul, au milieu, tiendra mieux
    if (opt.fit && !opt.one && !manual && out.length < 2) { const r = this.joints(mb, cut, info, { ...opt, one: true }, null, look); if (r.list.length >= out.length) return r; }
    return { list: out, warn, d };
  }
  // deux tenons bien écartés dans la face : la paire la plus éloignée où chacun garde de la matière autour
  pair(mb, opt, D, d0, min, set) {
    const O = mb.sec.loops[0], N = 26; let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < O.length; i += 2) { x0 = Math.min(x0, O[i]); x1 = Math.max(x1, O[i]); y0 = Math.min(y0, O[i + 1]); y1 = Math.max(y1, O[i + 1]); }
    for (let d = d0; d >= min - 1e-9; d *= 0.85) {
      const wall = Math.max(opt.wall, d * 0.35), P = [];
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const x = x0 + (x1 - x0) * (i + 0.5) / N, y = y0 + (y1 - y0) * (j + 0.5) / N; if (connectorIsland(mb.sec, x, y, { ...opt, d, wall }) >= 0) P.push([x, y]); }
      let best = null, bd = Math.max(2 * d, D * 0.34);
      for (let i = 0; i < P.length; i++) for (let j = 0; j < i; j++) { const q = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1]); if (q > bd) { bd = q; best = [P[i], P[j]]; } }
      if (best) { set(d); return best; }
    }
    return null;
  }
  // calcule tout ce que montre l'aperçu ; l'état reste posé pour la découpe
  solve(loops, opt, manual) {
    const lines = this.embed(loops), M = this.M;
    this._big = undefined;
    const good = lines.map((l, i) => i).filter(i => lines[i].closed && !lines[i].err);
    if (!good.length) return { lines, reg: null, faces: [] };
    const reg = this.regions(lines), faces = [];
    for (const i of good) {
      const c = reg.cuts[i];
      if (c.stuck) { faces.push({ loop: i, stuck: true, path: this.leak(lines[i]) }); continue; }
      const mb = membrane(lines[i].ids.map(x => M.at(x)));
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of mb.pos) { const a = dot(p, mb.u), b = dot(p, mb.v); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
      const look = columns(M, mb.n, [x0, y0, x1, y1]);
      let bad = 0, tot = 0;
      for (let k = mb.nb; k < mb.pos.length; k += 7) { tot++; if (!look(mb.pos[k]).inside) bad++; }
      const J = this.joints(mb, c, reg.info, opt, manual && manual[i], look);
      faces.push({ loop: i, mb, cut: c, joints: J.list, warn: J.warn, d: J.d, out: tot ? bad / tot : 0 });
    }
    return { lines, reg, faces };
  }
  // pièces finales : { pos, idx, col } par région, puis les goupilles
  build(S, opt) {
    const M = this.M, { lab, NR } = S.reg, tri = Array.from({ length: NR }, () => []);
    for (let t = 0; t < M.nT; t++) tri[lab[t]].push(M.T[t * 3], M.T[t * 3 + 1], M.T[t * 3 + 2]);
    const pins = [], s = this.scale;
    for (const f of S.faces) {
      if (f.stuck) continue;
      const ids = S.lines[f.loop].ids;
      // la face de droite suit le sens de la ligne (elle regarde vers +n), celle de gauche est retournée
      for (const side of ['right', 'left']) {
        const mm = new DynMesh(Float64Array.from(f.mb.pos.flat()), Uint32Array.from(f.mb.tris), null), out = tri[f.cut[side]];
        mm.tiny = M.tiny;
        const flip = side === 'left', gv = new Map(), extraT = [];
        const G = (i) => { if (i < f.mb.nb) return ids[i]; let g = gv.get(i); if (g === undefined) gv.set(i, g = M.addV(mm.at(i))); return g; };
        const put = (a, b, c) => { if (flip) extraT.push(a, c, b); else extraT.push(a, b, c); };
        const drop = new Set();
        for (const j of f.joints) {
          const peg = !j.two && (j.pegLeft === (side === 'left')), r = (j.d + (peg ? 0 : opt.gap)) / 2;
          // vers où part le creux ou le tenon le long de n
          const dir = j.two ? (side === 'left' ? 1 : -1) * M.sg : j.dir;
          const K = opt.shape === 'square' ? 4 : Math.max(20, Math.min(64, Math.ceil(2 * Math.PI * r * s / 0.35)));
          const prof = Array.from({ length: K }, (_, i) => { const a = (i + 0.5) / K * 2 * Math.PI, q = opt.shape === 'square' ? r * Math.SQRT2 : r; return [j.x + q * Math.cos(a), j.y + q * Math.sin(a)]; });
          const ring = this.punch(mm, f.mb, prof, [j.x, j.y], drop);
          if (!ring) { S.punchFail = true; continue; }
          const uv = ring.map(i => { const p = mm.at(i); return [dot(p, f.mb.u), dot(p, f.mb.v), dot(p, f.mb.n)]; });
          const zb = dir > 0 ? Math.max(...uv.map(q => q[2])) : Math.min(...uv.map(q => q[2]));
          const depth = peg ? j.h : j.h + 0.3 / s, ch = peg ? Math.min(0.4 / s, r * 0.25) : 0, zEnd = zb + dir * depth;
          const P3 = (x, y, z) => M.addV([0, 1, 2].map(k => f.mb.u[k] * x + f.mb.v[k] * y + f.mb.n[k] * z));
          const rings = [ring.map(G)];
          if (ch) { rings.push(uv.map(q => P3(q[0], q[1], zEnd - dir * ch))); const m = (r - ch) / r; rings.push(uv.map(q => P3(j.x + (q[0] - j.x) * m, j.y + (q[1] - j.y) * m, zEnd))); } else rings.push(uv.map(q => P3(q[0], q[1], zEnd)));
          // l'anneau tourne dans le sens direct vu de +n ; la paroi remplace le disque retiré, dans le même sens
          for (let q = 0; q + 1 < rings.length; q++) for (let i = 0; i < ring.length; i++) { const k = (i + 1) % ring.length; put(rings[q][i], rings[q][k], rings[q + 1][k]); put(rings[q][i], rings[q + 1][k], rings[q + 1][i]); }
          const L = rings[rings.length - 1], c = P3(j.x, j.y, zEnd);
          for (let i = 0; i < L.length; i++) put(c, L[i], L[(i + 1) % L.length]);
        }
        for (let t = 0; t < mm.nT; t++) if (!drop.has(t)) put(G(mm.T[t * 3]), G(mm.T[t * 3 + 1]), G(mm.T[t * 3 + 2]));
        for (const x of extraT) out.push(x);
      }
      if (opt.kind === 'dowel') for (const j of f.joints) this.pin(pins, f.mb, j, opt);
    }
    const parts = tri.map(t => this.pack(t));
    if (pins.length) parts.push(this.pack(pins));
    return parts;
  }
  // trace l'empreinte d'un tenon dans la membrane et retire le disque ; renvoie l'anneau, dans le sens direct vu de +n
  punch(mm, mb, prof, c, drop) {
    const spot = (x, y) => {
      for (let t = 0; t < mm.nT; t++) {
        const A = mm.at(mm.T[t * 3]), B = mm.at(mm.T[t * 3 + 1]), C = mm.at(mm.T[t * 3 + 2]), ax = dot(A, mb.u), ay = dot(A, mb.v), bx = dot(B, mb.u), by = dot(B, mb.v), cx = dot(C, mb.u), cy = dot(C, mb.v);
        const D = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if (D < 1e-14) continue;
        const b = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / D, g = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / D, a = 1 - b - g;
        if (a >= -1e-9 && b >= -1e-9 && g >= -1e-9) return { t, w: [a, b, g].map(q => Math.max(0, q)) };
      }
      return null;
    };
    const v = [];
    for (const [x, y] of prof) { const q = spot(x, y); if (!q) return null; const s = q.w[0] + q.w[1] + q.w[2]; v.push(insertPoint(mm, q.t, q.w.map(z => z / s), mm.tiny)); }
    const ring = [];
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length];
      if (a === b) continue;
      ring.push(a);
      const e = mm.edge(a, b);
      if (e >= 0) { mm.lock(e); continue; }
      const n = unit(cross(mb.n, sub(mm.at(b), mm.at(a))));
      let ok = null;
      for (const h of starts(mm, a, n)) { const r = march(mm, a, b, n, len(sub(mm.at(b), mm.at(a))) * 4, false, h); if (r && (!ok || r.L < ok.L)) ok = { L: r.L, h }; }
      const r = ok && march(mm, a, b, n, Infinity, true, ok.h);
      if (!r) return null;
      ring.push(...r.ids);
    }
    const q = spot(...c);
    if (!q) return null;
    const st = [q.t]; drop.add(q.t);
    while (st.length) { const t = st.pop(); for (let i = 0; i < 3; i++) { const h = t * 3 + i; if (mm.C[h] || mm.O[h] < 0) continue; const k = (mm.O[h] / 3) | 0; if (!drop.has(k)) { drop.add(k); st.push(k); } } }
    return ring;
  }
  pin(out, mb, j, opt) {
    const M = this.M, s = this.scale, r = j.d / 2, ch = Math.min(0.3 / s, r * 0.2), H = j.h - 0.1 / s, z = dot(j.p, mb.n), K = opt.shape === 'square' ? 4 : 32;
    const lv = [[r - ch, -H], [r, -H + ch], [r, H - ch], [r - ch, H]];
    const P3 = (x, y, k) => M.addV([0, 1, 2].map(q => mb.u[q] * x + mb.v[q] * y + mb.n[q] * (z + k)));
    const R = lv.map(([rr, k]) => Array.from({ length: K }, (_, i) => { const a = (i + 0.5) / K * 2 * Math.PI, q = opt.shape === 'square' ? rr * Math.SQRT2 : rr; return P3(j.x + q * Math.cos(a), j.y + q * Math.sin(a), k); }));
    const c0 = P3(j.x, j.y, -H), c1 = P3(j.x, j.y, H), put = (a, b, c) => (M.sg > 0 ? out.push(a, b, c) : out.push(a, c, b));
    for (let i = 0; i < K; i++) { const k = (i + 1) % K; for (let q = 0; q < 3; q++) { put(R[q][i], R[q][k], R[q + 1][k]); put(R[q][i], R[q + 1][k], R[q + 1][i]); } put(c0, R[0][k], R[0][i]); put(c1, R[3][i], R[3][k]); }
  }
  pack(t) {
    const M = this.M, map = new Int32Array(M.nV).fill(-1), idx = new Uint32Array(t.length);
    let n = 0;
    for (let i = 0; i < t.length; i++) { const g = t[i]; if (map[g] < 0) map[g] = n++; idx[i] = map[g]; }
    const pos = new Float32Array(n * 3), col = M.col ? new Uint8Array(n * 3) : null;
    for (let g = 0; g < map.length; g++) { const m = map[g]; if (m < 0) continue; for (let k = 0; k < 3; k++) { pos[m * 3 + k] = M.P[g * 3 + k]; if (col) col[m * 3 + k] = M.col[g * 3 + k]; } }
    return { pos, idx, col };
  }
  // points extrêmes de chaque pièce, dans beaucoup de directions (pour savoir si elle tient sur le plateau)
  extremes(reg) {
    const M = this.M, dirs = [], K = 90;
    for (let i = 0; i < K; i++) { const z = 1 - (2 * i + 1) / K, r = Math.sqrt(1 - z * z), a = i * 2.39996; dirs.push([r * Math.cos(a), z, r * Math.sin(a)]); }
    for (const a of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) dirs.push(a, a.map(x => -x));
    const D = dirs.length, best = Array.from({ length: reg.NR }, () => new Float64Array(D).fill(-Infinity)), who = best.map(() => new Int32Array(D));
    const own = new Uint8Array(M.nV), big = M.nV > 200000;
    for (let t = 0; t < M.nT; t++) { const r = reg.lab[t]; for (let i = 0; i < 3; i++) { const v = M.T[t * 3 + i]; if (own[v] === r + 1 || (big && v % 5)) continue; own[v] = r + 1; const x = M.P[v * 3], y = M.P[v * 3 + 1], z = M.P[v * 3 + 2], B = best[r], W = who[r]; for (let k = 0; k < D; k++) { const q = x * dirs[k][0] + y * dirs[k][1] + z * dirs[k][2]; if (q > B[k]) { B[k] = q; W[k] = v; } } } }
    return who.map(w => [...new Set(w)].filter(v => v >= 0).map(v => M.at(v)));
  }
}

// coques d'un maillage : { tris, open, vol } ; seules les grandes et fermées comptent pour la soudure
export function shells(M) {
  const n = M.nT, seen = new Uint8Array(n), st = new Int32Array(n), out = [];
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    let top = 0, k = 0, open = 0; const from = s, tris = [];
    st[top++] = s; seen[s] = 1;
    while (top) { const t = st[--top]; tris.push(t); k++; for (let i = 0; i < 3; i++) { const o = M.O[t * 3 + i]; if (o < 0) { open++; continue; } const u = (o / 3) | 0; if (!seen[u]) { seen[u] = 1; st[top++] = u; } } }
    out.push({ from, tris, open });
  }
  return out;
}
// ---------- Worker ----------
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let L = null;
  self.onmessage = async (e) => {
    const d = e.data;
    try {
      if (d.op === 'load') {
        L = new LoopCutter(d.pos, d.idx, d.col, d.scale);
        // plusieurs coques fermées : elles sont d'abord soudées, dans un travailleur à part
        const n = shells(L.M).filter(s => s.tris.length >= 100 && !s.open).length;
        if (n > 1 && typeof Worker !== 'undefined') {
          self.postMessage({ type: 'welding', shells: n });
          L = null;
          const r = await new Promise((ok) => {
            let w; try { w = new Worker(new URL('./weld.js', import.meta.url), { type: 'module' }); } catch (err) { ok(null); return; }
            w.onmessage = (ev) => { w.terminate(); ok(ev.data); };
            w.onerror = (ev) => { ev.preventDefault(); w.terminate(); ok(null); };
            w.postMessage({ pos: d.pos, idx: d.idx, col: d.col });
          });
          if (r) { L = new LoopCutter(r.pos, r.idx, r.col, d.scale); self.postMessage({ type: 'loaded', open: L.M.open, shells: r.shells, pos: r.pos, idx: r.idx }); return; }
          L = new LoopCutter(d.pos, d.idx, d.col, d.scale);
        }
        self.postMessage({ type: 'loaded', open: L.M.open, shells: n, apart: n > 1 });
        return;
      }
      if (d.op === 'scale') { L.scale = d.scale; return; }
      if (d.op === 'auto') { self.postMessage({ type: 'auto', seq: d.seq, loop: L.auto(d.p) }); return; }
      if (d.op === 'complete') { self.postMessage({ type: 'complete', seq: d.seq, ...L.complete(d.loops) }); return; }
      const flat = (ids) => { const F = new Float32Array(ids.length * 3); ids.forEach((v, i) => { F.set(L.M.at(v), i * 3); }); return F; };
      if (d.op === 'line') { const r = L.embed(d.loops); self.postMessage({ type: 'line', seq: d.seq, lines: r.map(l => ({ pos: flat(l.ids), closed: l.closed, err: l.err })) }); return; }
      if (d.op === 'solve') {
        const S = L.solve(d.loops, d.opt, d.manual), out = { type: 'solved', seq: d.seq, lines: S.lines.map(l => ({ pos: flat(l.ids), closed: l.closed, err: l.err })), faces: [], NR: 1 };
        if (S.reg) {
          // pièce de chaque triangle d'origine, pour les couleurs de l'aperçu
          const lab = new Uint8Array(L.M.srcT); for (let t = L.M.nT - 1; t >= 0; t--) lab[L.M.src[t]] = S.reg.lab[t];
          out.lab = lab; out.NR = S.reg.NR; out.areas = S.reg.info.map(i => i.area); out.ext = L.extremes(S.reg);
          out.faces = S.faces.map(f => (f.stuck ? { loop: f.loop, stuck: true, path: f.path && Float32Array.from(f.path.flatMap(q => q.slice(0, 3))) } : { loop: f.loop, n: f.mb.n, u: f.mb.u, v: f.mb.v, cut: f.cut, pos: Float32Array.from(f.mb.pos.flat()), idx: Uint32Array.from(f.mb.tris), joints: f.joints, warn: [...f.warn], d: f.d, out: f.out, folded: f.mb.folded, area: f.mb.area }));
        }
        self.postMessage(out);
        return;
      }
      if (d.op === 'cut') {
        const S = L.solve(d.loops, d.opt, d.manual);
        if (!S.reg || S.faces.some(f => f.stuck)) { self.postMessage({ type: 'split', files: [], warn: ['attached'], placed: 0 }); return; }
        const parts = L.build(S, d.opt), pins = d.opt.kind === 'dowel' && parts.length > S.reg.NR;
        // la plus grande pièce d'abord, puis les autres, puis les goupilles
        const order = S.reg.info.map((r, i) => i).sort((a, b) => S.reg.info[b].area - S.reg.info[a].area); if (pins) order.push(parts.length - 1);
        const w3 = d.col ? (await import('./parser.js')).write3MF : null;
        const files = order.map((i, k) => { const p = parts[i], fp = toFileCoords(p.pos, d.home, d.scale); const bytes = p.col ? w3([{ pos: fp, idx: p.idx, col: p.col }], 1, d.titles[k] || '') : writeSTL(fp, p.idx, d.titles[k] || ''); return { bytes, ext: p.col ? '3mf' : 'stl', tris: p.idx.length / 3 }; });
        const warn = new Set(S.faces.flatMap(f => [...f.warn])); if (S.punchFail) warn.add('thin');
        L.M.back(L.zero);
        self.postMessage({ type: 'split', files, pins, warn: [...warn], placed: S.faces.reduce((n, f) => n + f.joints.length, 0) }, files.map(f => f.bytes.buffer));
      }
    } catch (err) { self.postMessage({ type: 'error', op: d.op, seq: d.seq, message: String(err && err.message || err) }); }
  };
}
