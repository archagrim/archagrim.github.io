// Emboîtement : creuse une pièce à l'empreinte d'une autre, avec un jeu régulier, et dégage le passage pour qu'elle puisse entrer.
// Solides et opérations booléennes : Manifold (Apache-2.0). Empreinte : champ de distance sur une grille alignée sur le sens d'entrée,
// où « dégager le passage » revient à prendre, dans chaque colonne, le minimum sur la course de sortie.
import Module from './lib/manifold.js';

// ---------- Solides ----------
// Sommets confondus, triangles nuls retirés, trous rebouchés (chaque bord ouvert forme des boucles fermées) : Manifold accepte le résultat.
export function closeMesh(pos, idx, col, M = null) {
  const n = pos.length / 3, cap = 1 << Math.ceil(Math.log2(Math.max(16, n * 2))), tab = new Int32Array(cap).fill(-1), to = new Uint32Array(n), P = new Float64Array(n * 3 + 3), src = new Uint32Array(n);
  const f = new Float32Array(3), u = new Uint32Array(f.buffer);
  let m = 0;
  for (let i = 0; i < n; i++) {
    const x = f[0] = pos[i * 3] + 0, y = f[1] = pos[i * 3 + 1] + 0, z = f[2] = pos[i * 3 + 2] + 0;
    let h = (Math.imul(u[0], 73856093) ^ Math.imul(u[1], 19349663) ^ Math.imul(u[2], 83492791)); h = (h ^ (h >>> 15)) & (cap - 1);
    for (;;) { const q = tab[h]; if (q < 0) { tab[h] = m; P[m * 3] = x; P[m * 3 + 1] = y; P[m * 3 + 2] = z; src[m] = i; to[i] = m++; break; } if (P[q * 3] === x && P[q * 3 + 1] === y && P[q * 3 + 2] === z) { to[i] = q; break; } h = (h + 1) & (cap - 1); }
  }
  let T = new Uint32Array(idx.length), k = 0;
  for (let i = 0; i < idx.length; i += 3) { const a = to[idx[i]], b = to[idx[i + 1]], c = to[idx[i + 2]]; if (a === b || b === c || a === c) continue; T[k++] = a; T[k++] = b; T[k++] = c; }
  // arêtes : solde des passages dans un sens et dans l'autre
  const ec = 1 << Math.ceil(Math.log2(Math.max(16, k * 1.1))), key = new Float64Array(ec).fill(-1), net = new Int16Array(ec);
  const slot = (a, b) => { const q = a * m + b; let h = (Math.imul(a, 0x9E3779B1) ^ Math.imul(b, 0x85EBCA6B)); h = (h ^ (h >>> 14)) & (ec - 1); while (key[h] !== q) { if (key[h] < 0) { key[h] = q; break; } h = (h + 1) & (ec - 1); } return h; };
  for (let i = 0; i < k; i += 3) for (let j = 0; j < 3; j++) { const a = T[i + j], b = T[i + (j + 1) % 3]; if (a < b) net[slot(a, b)]++; else net[slot(b, a)]--; }
  const out = new Map(); let open = 0;
  for (let h = 0; h < ec; h++) if (net[h]) { let b = key[h] % m, a = (key[h] - b) / m, c = net[h]; if (c < 0) { const t = a; a = b; b = t; c = -c; } open += c; while (c--) { const l = out.get(a); if (l) l.push(b); else out.set(a, [b]); } }
  const add = [], cen = [];
  for (const [s] of out) while (out.get(s) && out.get(s).length) {
    const path = [s], at = new Map([[s, 0]]);
    while (path.length) {
      const v = path[path.length - 1], l = out.get(v); if (!l || !l.length) break;
      const w = l.pop();
      if (at.has(w)) {
        const c = path.splice(at.get(w)); for (const x of c) at.delete(x);
        if (c.length === 3) add.push(c[0], c[2], c[1]);
        else if (c.length > 3) { const q = [0, 0, 0]; for (const x of c) for (let d = 0; d < 3; d++) q[d] += P[x * 3 + d] / c.length; const id = m + cen.length; cen.push([q, c[0]]); for (let i = 0; i < c.length; i++) add.push(c[(i + 1) % c.length], c[i], id); }
        if (!path.length && !(out.get(w) && out.get(w).length)) break;
      }
      at.set(w, path.length); path.push(w);
    }
  }
  const nv = m + cen.length, np = col ? 6 : 3, V = new Float32Array(nv * np), I = new Uint32Array(k + add.length);
  for (let i = 0; i < nv; i++) {
    const e = i < m ? null : cen[i - m], x = e ? e[0][0] : P[i * 3], y = e ? e[0][1] : P[i * 3 + 1], z = e ? e[0][2] : P[i * 3 + 2], s = src[e ? e[1] : i];
    if (M) { V[i * np] = M[0] * x + M[4] * y + M[8] * z + M[12]; V[i * np + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; V[i * np + 2] = M[2] * x + M[6] * y + M[10] * z + M[14]; } else { V[i * np] = x; V[i * np + 1] = y; V[i * np + 2] = z; }
    if (col) for (let d = 0; d < 3; d++) V[i * np + 3 + d] = col[s * 3 + d];
  }
  I.set(T.subarray(0, k)); I.set(add, k);
  let vol = 0;
  for (let i = 0; i < I.length; i += 3) { const a = I[i] * np, b = I[i + 1] * np, c = I[i + 2] * np; vol += V[a] * (V[b + 1] * V[c + 2] - V[b + 2] * V[c + 1]) + V[a + 1] * (V[b + 2] * V[c] - V[b] * V[c + 2]) + V[a + 2] * (V[b] * V[c + 1] - V[b + 1] * V[c]); }
  if (vol < 0) flip(I);
  return { np, V, I, open };
}
function flip(I) { for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } }
export const make = (w, np, V, I) => new w.Manifold(new w.Mesh({ numProp: np, vertProperties: V, triVerts: I }));
// coques d'un maillage fermé : étiquette par triangle et volume de chacune
export function shellsOf(V, np, I) {
  const up = new Int32Array(V.length / np); for (let i = 0; i < up.length; i++) up[i] = i;
  const root = (x) => { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; };
  for (let i = 0; i < I.length; i += 3) { const a = root(I[i]), b = root(I[i + 1]); if (a !== b) up[b] = a; const c = root(I[i + 2]), d = root(a); if (c !== d) up[c] = d; }
  const id = new Int32Array(up.length).fill(-1), lab = new Int32Array(I.length / 3), vol = [], cnt = [];
  for (let t = 0; t < lab.length; t++) {
    const r = root(I[t * 3]); let k = id[r]; if (k < 0) { k = id[r] = vol.length; vol.push(0); cnt.push(0); }
    const a = I[t * 3] * np, b = I[t * 3 + 1] * np, c = I[t * 3 + 2] * np; lab[t] = k; cnt[k]++;
    vol[k] += (V[a] * (V[b + 1] * V[c + 2] - V[b + 2] * V[c + 1]) + V[a + 1] * (V[b + 2] * V[c] - V[b] * V[c + 2]) + V[a + 2] * (V[b] * V[c + 1] - V[b + 1] * V[c])) / 6;
  }
  return { lab, vol, cnt };
}
function pickShell(V, np, I, lab, k, n, back) {
  const to = new Int32Array(V.length / np).fill(-1), J = new Uint32Array(n * 3), W = []; let o = 0, m = 0;
  for (let t = 0; t < lab.length; t++) if (lab[t] === k) for (let i = 0; i < 3; i++) { const v = I[t * 3 + i]; if (to[v] < 0) { to[v] = m++; for (let d = 0; d < np; d++) W.push(V[v * np + d]); } J[o++] = to[v]; }
  if (back) flip(J);
  return [Float32Array.from(W), J];
}
// parts : [{pos, idx, col}] → un seul solide ; les coques qui se chevauchent sont réunies, celles qui sont retournées (creux) retirées
export function solid(w, parts, col) {
  const plus = [], minus = []; let shells = 0;
  for (const p of parts) {
    const c = closeMesh(p.pos, p.idx, col ? (p.col && p.col.length === p.pos.length ? p.col : new Uint8Array(p.pos.length).fill(200)) : null);
    if (!c.I.length) continue;
    const S = shellsOf(c.V, c.np, c.I);
    if (S.vol.length === 1) { shells++; plus.push(make(w, c.np, c.V, c.I)); continue; }
    S.vol.forEach((v, k) => { if (Math.abs(v) < 1e-3) return; const [V, I] = pickShell(c.V, c.np, c.I, S.lab, k, S.cnt[k], v < 0); if (v > 0) { shells++; plus.push(make(w, c.np, V, I)); } else minus.push(make(w, c.np, V, I)); });
  }
  if (!plus.length) throw new Error('vide');
  let r = plus[0];
  if (plus.length > 1) { r = w.Manifold.union(plus); plus.forEach(x => x.delete()); }
  if (minus.length) { const m = minus.length > 1 ? w.Manifold.union(minus) : minus[0], q = r.subtract(m); r.delete(); r = q; minus.forEach(x => { if (x !== m) x.delete(); }); m.delete(); }
  return { m: r, shells };
}
// maillage indexé simple d'un solide (positions seules)
export function meshOf(m) {
  const g = m.getMesh(), n = g.vertProperties.length / g.numProp, P = new Float64Array(n * 3), to = new Uint32Array(n);
  for (let i = 0; i < n; i++) { to[i] = i; for (let d = 0; d < 3; d++) P[i * 3 + d] = g.vertProperties[i * g.numProp + d]; }
  if (g.mergeFromVert) for (let i = 0; i < g.mergeFromVert.length; i++) to[g.mergeFromVert[i]] = g.mergeToVert[i];
  const I = new Uint32Array(g.triVerts.length); for (let i = 0; i < I.length; i++) I[i] = to[g.triVerts[i]];
  return { P, I, g };
}

// ---------- Grille ----------
// repère : R = [axe x, axe y, axe z], z = sens de sortie
export function basis(d) {
  const l = Math.hypot(...d), z = d.map(x => x / l), a = Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let x = [a[1] * z[2] - a[2] * z[1], a[2] * z[0] - a[0] * z[2], a[0] * z[1] - a[1] * z[0]]; const k = Math.hypot(...x); x = x.map(q => q / k);
  return [x, [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], z];
}
const turn = (P, R) => { const Q = new Float64Array(P.length); for (let i = 0; i < P.length; i += 3) for (let d = 0; d < 3; d++) Q[i + d] = P[i] * R[d][0] + P[i + 1] * R[d][1] + P[i + 2] * R[d][2]; return Q; };
export function boxOf(P) { const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]; for (let i = 0; i < P.length; i += 3) for (let d = 0; d < 3; d++) { const v = P[i + d]; if (v < b[d]) b[d] = v; if (v > b[d + 3]) b[d + 3] = v; } return b; }
// intérieur : nombre de tours compté le long de chaque colonne z ; visite(colonne, k0, k1) pour chaque tranche pleine
function columns(P, I, o, h, nx, ny, nz, visit) {
  const head = new Int32Array(nx * ny).fill(-1); let cap = 1 << 16, n = 0, Z = new Float64Array(cap), S = new Int8Array(cap), N = new Int32Array(cap);
  const jx = o[0] + h * 1.37e-4, jy = o[1] + h * 2.11e-4, inv = 1 / h;
  const side = (a, b, x, y) => { let s = 1; if (a > b) { const t = a; a = b; b = t; s = -1; } const ax = P[a * 3], ay = P[a * 3 + 1]; return s * ((P[b * 3] - ax) * (y - ay) - (P[b * 3 + 1] - ay) * (x - ax)); };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2], ax = P[a * 3], ay = P[a * 3 + 1], bx = P[b * 3], by = P[b * 3 + 1], cx = P[c * 3], cy = P[c * 3 + 1];
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - jx) * inv)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - jx) * inv)); if (i0 > i1) continue;
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - jy) * inv)), j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - jy) * inv)); if (j0 > j1) continue;
    const D = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax); if (D === 0) continue;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = jx + i * h, y = jy + j * h, u = side(b, c, x, y), v = side(c, a, x, y), w = side(a, b, x, y);
      if (D > 0 ? (u < 0 || v < 0 || w < 0) : (u > 0 || v > 0 || w > 0)) continue;
      const s = u + v + w; if (s === 0) continue;
      if (n === cap) { cap *= 2; const z = new Float64Array(cap), q = new Int8Array(cap), m = new Int32Array(cap); z.set(Z); q.set(S); m.set(N); Z = z; S = q; N = m; }
      Z[n] = (u * P[a * 3 + 2] + v * P[b * 3 + 2] + w * P[c * 3 + 2]) / s; S[n] = D < 0 ? 1 : -1; N[n] = head[j * nx + i]; head[j * nx + i] = n++;
    }
  }
  const L = [];
  for (let q = 0; q < head.length; q++) {
    if (head[q] < 0) continue;
    L.length = 0; for (let e = head[q]; e >= 0; e = N[e]) L.push(e);
    L.sort((a, b) => Z[a] - Z[b] || S[b] - S[a]);
    let w = 0, z0 = 0;
    for (const e of L) { const p = w; w += S[e]; if (p <= 0 && w > 0) z0 = Z[e]; else if (p > 0 && w <= 0) { const k0 = Math.max(0, Math.ceil((z0 - o[2]) * inv)), k1 = Math.min(nz - 1, Math.floor((Z[e] - o[2]) * inv)); if (k0 <= k1) visit(q, k0, k1); } }
  }
}
// distance² d'un point à un triangle (Ericson), sans allocation
function dist2(P, a, b, c, x, y, z) {
  const ax = P[a], ay = P[a + 1], az = P[a + 2], ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az, vx = P[c] - ax, vy = P[c + 1] - ay, vz = P[c + 2] - az, px = x - ax, py = y - ay, pz = z - az;
  const d1 = ux * px + uy * py + uz * pz, d2 = vx * px + vy * py + vz * pz;
  let s = 0, t = 0;
  if (d1 <= 0 && d2 <= 0) return px * px + py * py + pz * pz;
  const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, d3 = d1 - uu, d4 = d2 - uv, d5 = d1 - uv, d6 = d2 - vv;
  if (d3 >= 0 && d4 <= d3) s = 1; else if (d6 >= 0 && d5 <= d6) t = 1;
  else {
    const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) s = d1 / (d1 - d3); else if (vb <= 0 && d2 >= 0 && d6 <= 0) t = d2 / (d2 - d6);
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { t = (d4 - d3) / ((d4 - d3) + (d5 - d6)); s = 1 - t; }
    else { const q = 1 / (va + vb + vc); s = vb * q; t = vc * q; }
  }
  const qx = px - s * ux - t * vx, qy = py - s * uy - t * vy, qz = pz - s * uz - t * vz;
  return qx * qx + qy * qy + qz * qz;
}
// empreinte de A : surface à « gap » mm, balayée sur « run » mm dans le sens z ; renvoie un maillage dans le repère tourné
export function imprint(P, I, box, gap, run, cells = 16e6) {
  // grille : la zone de contact, plus la course de sortie
  let h = Math.max(0.07, Math.cbrt((box[3] - box[0] + 1) * (box[4] - box[1] + 1) * (box[5] - box[2] + run + 1) / cells));
  const pad = gap + 3 * h, o = [box[0] - pad, box[1] - pad, box[2] - pad];
  const nx = Math.ceil((box[3] + pad - o[0]) / h) + 1, ny = Math.ceil((box[4] + pad - o[1]) / h) + 1, nz = Math.ceil((box[5] + pad + run - o[2]) / h) + 1, nxy = nx * ny, N = nxy * nz;
  const band = gap + 2.5 * h, F = new Float32Array(N).fill(band * band), W = new Int32Array(N).fill(-1);
  const hi = [o[0] + (nx - 1) * h, o[1] + (ny - 1) * h, o[2] + (nz - 1) * h], inv = 1 / h, B = new Float64Array(9 * 64);
  // cases voisines de la surface : distance exacte (les grands triangles sont subdivisés pour ne visiter que leurs abords)
  const near = (t, ax, ay, az, bx, by, bz, cx, cy, cz, lv) => {
    const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx), y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy), z0 = Math.min(az, bz, cz), z1 = Math.max(az, bz, cz);
    if (x1 < o[0] - band || y1 < o[1] - band || z1 < o[2] - band || x0 > hi[0] + band || y0 > hi[1] + band || z0 > hi[2] + band) return;
    if (lv < 12 && Math.max(x1 - x0, y1 - y0, z1 - z0) > 6 * h) {
      const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2, px = (bx + cx) / 2, py = (by + cy) / 2, pz = (bz + cz) / 2, qx = (cx + ax) / 2, qy = (cy + ay) / 2, qz = (cz + az) / 2;
      near(t, ax, ay, az, mx, my, mz, qx, qy, qz, lv + 1); near(t, mx, my, mz, bx, by, bz, px, py, pz, lv + 1); near(t, qx, qy, qz, px, py, pz, cx, cy, cz, lv + 1); near(t, mx, my, mz, px, py, pz, qx, qy, qz, lv + 1); return;
    }
    const i0 = Math.max(0, Math.floor((x0 - o[0]) * inv)), i1 = Math.min(nx - 1, Math.ceil((x1 - o[0]) * inv)), j0 = Math.max(0, Math.floor((y0 - o[1]) * inv)), j1 = Math.min(ny - 1, Math.ceil((y1 - o[1]) * inv)), k0 = Math.max(0, Math.floor((z0 - o[2]) * inv)), k1 = Math.min(nz - 1, Math.ceil((z1 - o[2]) * inv));
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const q = k * nxy + j * nx + i, d = dist2(P, a, b, c, o[0] + i * h, o[1] + j * h, o[2] + k * h); if (d < F[q]) { F[q] = d; W[q] = t; } }
  };
  for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3; near(t, P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2], 0); }
  // puis de proche en proche jusqu'à la largeur utile
  const off = [1, nx, nxy];
  for (let pass = 0; pass < 2; pass++) for (const s of [1, -1]) for (let kk = 0; kk < nz; kk++) { const k = s > 0 ? kk : nz - 1 - kk; for (let jj = 0; jj < ny; jj++) { const j = s > 0 ? jj : ny - 1 - jj; for (let ii = 0; ii < nx; ii++) {
    const i = s > 0 ? ii : nx - 1 - ii, q = k * nxy + j * nx + i;
    for (let d = 0; d < 3; d++) { const v = d === 0 ? i : d === 1 ? j : k, lim = d === 0 ? nx : d === 1 ? ny : nz; if (s > 0 ? v === 0 : v === lim - 1) continue; const t = W[q - s * off[d]]; if (t < 0 || t === W[q]) continue; const e = dist2(P, I[t] * 3, I[t + 1] * 3, I[t + 2] * 3, o[0] + i * h, o[1] + j * h, o[2] + k * h); if (e < F[q]) { F[q] = e; W[q] = t; } }
  } } }
  for (let q = 0; q < N; q++) F[q] = Math.sqrt(F[q]);
  columns(P, I, o, h, nx, ny, nz, (c, k0, k1) => { for (let k = k0; k <= k1; k++) { const q = k * nxy + c; F[q] = -F[q]; } });
  for (let q = 0; q < N; q++) F[q] -= gap;
  // passage : minimum glissant sur la course, colonne par colonne
  const win = Math.round(run / h);
  if (win > 0) { const v = new Float32Array(nz), dq = new Int32Array(nz); for (let c = 0; c < nxy; c++) { let a = 0, b = 0; for (let k = 0; k < nz; k++) v[k] = F[k * nxy + c]; for (let k = 0; k < nz; k++) { while (b > a && v[dq[b - 1]] >= v[k]) b--; dq[b++] = k; while (dq[a] < k - win) a++; F[k * nxy + c] = v[dq[a]]; } } }
  const out = Math.max(h * 0.5, 1e-3);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!i || !j || !k || i === nx - 1 || j === ny - 1 || k === nz - 1) { const q = k * nxy + j * nx + i; if (F[q] < out) F[q] = out; }
  return { ...skin(F, o, h, nx, ny, nz), h, cells: N };
}
// surface zéro d'un champ (« surface nets ») : un sommet par case traversée, un quadrilatère par arête traversée
function skin(F, o, h, nx, ny, nz) {
  const nxy = nx * ny;
  let vc = 1 << 16, nv = 0, V = new Float32Array(vc * 3); const X = []; let ic = 1 << 18, ni = 0, J = new Uint32Array(ic);
  let prev = new Int32Array(nxy).fill(-1), cur = new Int32Array(nxy).fill(-1);
  const quad = (a, b, c, d, s) => { const f = !s; if (ni + 6 > ic) { ic *= 2; const n = new Uint32Array(ic); n.set(J); J = n; } if (f) { J[ni++] = a; J[ni++] = b; J[ni++] = c; J[ni++] = a; J[ni++] = c; J[ni++] = d; } else { J[ni++] = a; J[ni++] = c; J[ni++] = b; J[ni++] = a; J[ni++] = d; J[ni++] = c; } };
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], g = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) {
    cur.fill(-1);
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const q = k * nxy + j * nx + i; let m = 0;
      for (let c = 0; c < 8; c++) { g[c] = F[q + (c & 1) + (c & 2 ? nx : 0) + (c & 4 ? nxy : 0)]; if (g[c] < 0) m++; }
      if (m === 0 || m === 8) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (let e = 0; e < 12; e++) { const a = E[e][0], b = E[e][1]; if ((g[a] < 0) === (g[b] < 0)) continue; const t = g[a] / (g[a] - g[b]); sx += (a & 1) + t * ((b & 1) - (a & 1)); sy += ((a >> 1) & 1) + t * (((b >> 1) & 1) - ((a >> 1) & 1)); sz += (a >> 2) + t * ((b >> 2) - (a >> 2)); n++; }
      if (nv === vc) { vc *= 2; const w = new Float32Array(vc * 3); w.set(V); V = w; }
      V[nv * 3] = o[0] + (i + sx / n) * h; V[nv * 3 + 1] = o[1] + (j + sy / n) * h; V[nv * 3 + 2] = o[2] + (k + sz / n) * h; cur[j * nx + i] = nv++;
      const s = g[0] < 0;
      if (j && k && s !== g[1] < 0) quad(prev[(j - 1) * nx + i], prev[j * nx + i], cur[j * nx + i], cur[(j - 1) * nx + i], !s);
      if (i && k && s !== g[2] < 0) quad(prev[j * nx + i - 1], prev[j * nx + i], cur[j * nx + i], cur[j * nx + i - 1], s);
      if (i && j && s !== g[4] < 0) quad(cur[(j - 1) * nx + i - 1], cur[(j - 1) * nx + i], cur[j * nx + i], cur[j * nx + i - 1], !s);
    }
    const t = prev; prev = cur; cur = t;
  }
  return { V: V.slice(0, nv * 3), I: J.slice(0, ni) };
}

// ---------- Contact ----------
// Où deux pièces se rentrent dedans : volume commun compté sur une grille, d'abord grossière puis serrée sur la zone. A, B : { P, I }
export function contact(A, B, view = false) {
  const a = boxOf(A.P), b = boxOf(B.P); let box = [0, 1, 2].map(d => Math.max(a[d], b[d])).concat([3, 4, 5].map(d => Math.min(a[d], b[d])));
  if ([0, 1, 2].some(d => box[d + 3] <= box[d])) return null;
  for (let step = 0; ; step++) {
    const e = [0, 1, 2].map(d => box[d + 3] - box[d]), h = Math.max(0.05, Math.cbrt((e[0] + .1) * (e[1] + .1) * (e[2] + .1) / 3e6)), o = [0, 1, 2].map(d => box[d] - 2 * h), n = [0, 1, 2].map(d => Math.ceil(e[d] / h) + 5), nxy = n[0] * n[1], G = new Uint8Array(nxy * n[2]);
    columns(A.P, A.I, o, h, n[0], n[1], n[2], (c, k0, k1) => { for (let k = k0; k <= k1; k++) G[k * nxy + c] = 1; });
    columns(B.P, B.I, o, h, n[0], n[1], n[2], (c, k0, k1) => { for (let k = k0; k <= k1; k++) if (G[k * nxy + c]) G[k * nxy + c] = 2; });
    let m = 0; const t = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let k = 0, q = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++, q++) if (G[q] === 2) { m++; if (i < t[0]) t[0] = i; if (j < t[1]) t[1] = j; if (k < t[2]) t[2] = k; if (i > t[3]) t[3] = i; if (j > t[4]) t[4] = j; if (k > t[5]) t[5] = k; }
    if (!m) return null;
    const nb = [0, 1, 2].map(d => Math.max(box[d], o[d] + (t[d] - 1) * h)).concat([0, 1, 2].map(d => Math.min(box[d + 3], o[d] + (t[d + 3] + 1) * h)));
    const shrink = (e[0] * e[1] * e[2]) / Math.max(1e-9, (nb[3] - nb[0]) * (nb[4] - nb[1]) * (nb[5] - nb[2]));
    if (step < 3 && h > 0.051 && shrink > 1.6) { box = nb; continue; }
    // îlots de contact : centre des cases du bord, pour mesurer la profondeur dans n'importe quel sens
    const lab = new Int32Array(G.length), st = [], isles = [], off = [1, -1, n[0], -n[0], nxy, -nxy];
    for (let q = 0; q < G.length; q++) if (G[q] === 2 && !lab[q]) {
      const id = isles.length + 1, pts = []; let c = 0; st.push(q); lab[q] = id;
      while (st.length) { const x = st.pop(); c++; let edge = false; for (const f of off) { const y = x + f; if (G[y] !== 2) edge = true; else if (!lab[y]) { lab[y] = id; st.push(y); } } if (edge) { const k = Math.floor(x / nxy), r = x - k * nxy, j = Math.floor(r / n[0]); pts.push(o[0] + (r - j * n[0]) * h, o[1] + j * h, o[2] + k * h); } }
      if (c * h * h * h > 1e-3 || c > 20) isles.push({ vol: c * h * h * h, pts });
    }
    if (!isles.length) return null;
    const out = { vol: m * h * h * h, box: nb, isles, h };
    if (view) {   // zone commune adoucie, pour l'affichage
      const F = new Float32Array(G.length).fill(0.5);
      for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) { const q = k * nxy + j * n[0] + i; let c = G[q] === 2 ? 2 : 0; for (const f of off) if (G[q + f] === 2) c++; F[q] = 0.45 - c / 8; }
      Object.assign(out, skin(F, o, h, n[0], n[1], n[2]));
    }
    return out;
  }
}

// ---------- Sens de sortie ----------
// Dans chaque direction, combien de matière en plus faudrait-il enlever pour laisser passer la pièce ? Compté sur une grille grossière.
export function exitWay(A, B, box, toward) {
  const ext = [0, 1, 2].map(d => box[d + 3] - box[d]), big = Math.max(...ext, 1), reach = Math.min(big * 1.2, 60), h = (big + 2 * reach) / 90;
  const o = [0, 1, 2].map(d => box[d] - reach), n = [0, 1, 2].map(d => Math.ceil((ext[d] + 2 * reach) / h) + 1), nxy = n[0] * n[1];
  const occ = (m) => { const g = new Uint8Array(nxy * n[2]); columns(m.P, m.I, o, h, n[0], n[1], n[2], (c, k0, k1) => { for (let k = k0; k <= k1; k++) g[k * nxy + c] = 1; }); return g; };
  const a = occ(A), b = occ(B), cells = [], both = [];
  for (let k = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++) {
    const q = k * nxy + j * n[0] + i; if (!a[q]) continue;
    const p = [o[0] + i * h, o[1] + j * h, o[2] + k * h]; if (p.some((x, d) => x < box[d] - h || x > box[d + 3] + h)) continue;
    cells.push(i, j, k); if (b[q]) both.push(i, j, k);
  }
  const dirs = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
  for (let i = 0; i < 90; i++) { const z = 1 - (i + 0.5) / 45, r = Math.sqrt(1 - z * z), t = i * 2.399963; dirs.push([r * Math.cos(t), z, r * Math.sin(t)]); }
  const stamp = new Uint8Array(a.length); let best = null; const tl = Math.hypot(...toward) || 1, base = Math.max(both.length / 3, 1);
  dirs.forEach((d, id) => {
    let lo = Infinity, hi = -Infinity; for (let i = 0; i < both.length; i += 3) { const s = both[i] * d[0] + both[i + 1] * d[1] + both[i + 2] * d[2]; if (s < lo) lo = s; if (s > hi) hi = s; }
    const steps = both.length ? Math.ceil(hi - lo) + 1 : 1; let extra = 0;
    for (let i = 0; i < cells.length; i += 3) for (let s = 1; s <= steps; s++) {
      const x = Math.round(cells[i] + d[0] * s), y = Math.round(cells[i + 1] + d[1] * s), z = Math.round(cells[i + 2] + d[2] * s);
      if (x < 0 || y < 0 || z < 0 || x >= n[0] || y >= n[1] || z >= n[2]) break;
      const q = z * nxy + y * n[0] + x; if (s === 1 && a[q]) break;       // seules les cases du bord avancent
      if (b[q] && !a[q] && stamp[q] !== id + 1) { stamp[q] = id + 1; extra++; }
    }
    const lean = (1 - (d[0] * toward[0] + d[1] * toward[1] + d[2] * toward[2]) / tl) / 2, score = extra + Math.max(base, 40) * (0.3 * lean + (id < 6 ? 0 : 0.08));      // à peu près égal : du côté où est la pièce, et bien droit
    if (!best || score < best.score) best = { d, score, extra: extra * h * h * h };
  });
  return best;
}

// ---------- Creuser ----------
// B (solide) est creusée, chaque pièce de keep ({ P, I }) garde sa forme. dir : sens dans lequel elle ressort ([x,y,z], ou null = le plus facile)
export function dig(w, B, Bm, keep, opt) {
  let r = B.m; const info = [], np = r.numProp() ? 6 : 3;
  for (const [nA, A] of keep.entries()) {
    const K = contact(A, Bm); if (!K) continue;
    const { dir: want, clear } = opt.ways ? opt.ways[nA] : opt;
    let way = null, dir = want;
    if (clear && !dir) { const b = boxOf(A.P), c = [0, 1, 2].map(d => (b[d] + b[d + 3]) / 2 - (K.box[d] + K.box[d + 3]) / 2); way = exitWay(A, Bm, K.box, c); dir = way.d; }
    if (!dir) dir = [0, 1, 0];
    const R = basis(dir), P = turn(A.P, R), all = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    let run = 0;      // course de sortie : la plus grande profondeur de contact dans ce sens
    for (const c of K.isles) { const b = boxOf(turn(c.pts, R)); run = Math.max(run, b[5] - b[2] + 2 * K.h); for (let d = 0; d < 3; d++) { all[d] = Math.min(all[d], b[d] - K.h); all[d + 3] = Math.max(all[d + 3], b[d + 3] + K.h); } }
    if (!clear) run = 0;
    const s = imprint(P, A.I, all, opt.gap, run ? run + opt.gap : 0, opt.cells);
    const n = s.V.length / 3, V = new Float32Array(n * np);      // retour au repère de l'ensemble
    for (let i = 0; i < n; i++) { for (let d = 0; d < 3; d++) V[i * np + d] = s.V[i * 3] * R[0][d] + s.V[i * 3 + 1] * R[1][d] + s.V[i * 3 + 2] * R[2][d]; if (np === 6) V[i * np + 3] = V[i * np + 4] = V[i * np + 5] = 200; }
    const raw = make(w, np, V, s.I), tool = raw.simplify(Math.min(0.01, s.h * 0.08)); raw.delete();
    const next = r.subtract(tool); next.numTri(); tool.delete(); r.delete(); r = next;
    info.push({ n: nA, dir, vol: K.vol, run, h: s.h, extra: way ? way.extra : 0 });
  }
  return { r, info };
}
// maillage final : miettes laissées par la coupe retirées ; une vraie partie détachée est signalée.
// was : volumes des coques avant ; celles qui n'ont pas changé ne sont jamais touchées
export function tidy(m, was) {
  const { P, I, g } = meshOf(m), S = shellsOf(P, 3, I), old = was.filter(v => v > 0).sort((a, b) => b - a), used = new Uint8Array(old.length);
  const drop = new Uint8Array(S.vol.length), fresh = []; let crumbs = 0, loose = 0, gone = 0;
  S.vol.forEach((v, k) => { if (v < 0) return; const i = old.findIndex((o, n) => !used[n] && Math.abs(o - v) <= Math.max(1e-4, o * 1e-4)); if (i >= 0) used[i] = 1; else fresh.push(k); });
  fresh.sort((a, b) => S.vol[b] - S.vol[a]);
  const cut = old.filter((v, n) => !used[n] && v >= 2).length || 1;      // coques entamées : autant de vraies pièces attendues
  fresh.forEach((k, n) => { if (n < cut) return; if (S.vol[k] < Math.max(2, S.vol[fresh[0]] * 1e-3)) { drop[k] = 1; crumbs++; gone += S.vol[k]; } else loose++; });
  let J = I; if (crumbs) { let n = 0; J = new Uint32Array(I.length); for (let t = 0; t < S.lab.length; t++) if (!drop[S.lab[t]]) { J[n++] = I[t * 3]; J[n++] = I[t * 3 + 1]; J[n++] = I[t * 3 + 2]; } J = J.slice(0, n); }
  // sommets utiles seulement
  const to = new Int32Array(P.length / 3).fill(-1); let n = 0; for (let i = 0; i < J.length; i++) { const v = J[i]; if (to[v] < 0) to[v] = n++; }
  const pos = new Float32Array(n * 3), col = g.numProp >= 6 ? new Uint8Array(n * 3) : null;
  for (let v = 0; v < to.length; v++) if (to[v] >= 0) for (let d = 0; d < 3; d++) { pos[to[v] * 3 + d] = P[v * 3 + d]; if (col) col[to[v] * 3 + d] = Math.max(0, Math.min(255, Math.round(g.vertProperties[v * g.numProp + 3 + d]))); }
  const idx = new Uint32Array(J.length); for (let i = 0; i < J.length; i++) idx[i] = to[J[i]];
  return { pos, idx, col, crumbs, loose, gone };
}

export async function boot() { const w = await Module(); w.setup(); return w; }
export const moved = (m, M) => { const Q = new Float64Array(m.P.length); for (let i = 0; i < Q.length; i += 3) { const x = m.P[i], y = m.P[i + 1], z = m.P[i + 2]; Q[i] = M[0] * x + M[4] * y + M[8] * z + M[12]; Q[i + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; Q[i + 2] = M[2] * x + M[6] * y + M[10] * z + M[14]; } return { P: Q, I: m.I }; };
export function plain(parts) {
  const L = parts.map(p => {
    const c = closeMesh(p.pos, p.idx, null), S = shellsOf(c.V, 3, c.I);
    // une pièce évidée compte comme pleine : rien ne doit rester enfermé dans son creux
    if (S.vol.some(v => v < 0)) { let n = 0; for (let t = 0; t < S.lab.length; t++) if (S.vol[S.lab[t]] >= 0) { for (let i = 0; i < 3; i++) c.I[n * 3 + i] = c.I[t * 3 + i]; n++; } c.I = c.I.slice(0, n * 3); }
    return c;
  }); let nv = 0, ni = 0; for (const c of L) { nv += c.V.length; ni += c.I.length; }
  const P = new Float64Array(nv), I = new Uint32Array(ni); let a = 0, b = 0;
  for (const c of L) { P.set(c.V, a); for (let i = 0; i < c.I.length; i++) I[b + i] = c.I[i] + a / 3; a += c.V.length; b += c.I.length; }
  return { P, I };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let w = null; const S = new Map(); let q = Promise.resolve();
  self.onmessage = (e) => { q = q.then(() => run(e.data)).catch((err) => self.postMessage({ type: 'error', op: e.data.op, seq: e.data.seq, message: String((err && err.message) || err).slice(0, 200) })); };
  async function run(d) {
    if (d.op === 'load') { S.set(d.id, { parts: d.parts, col: d.col, m: plain(d.parts) }); self.postMessage({ type: 'loaded', id: d.id }); return; }
    const T = new Map(d.pieces.map(p => [p.id, moved(S.get(p.id).m, p.M)]));
    if (d.op === 'pairs') {
      const out = [], tr = [];
      for (let i = 0; i < d.pieces.length; i++) for (let j = i + 1; j < d.pieces.length; j++) {
        const a = d.pieces[i].id, b = d.pieces[j].id, K = contact(T.get(a), T.get(b), true); if (!K) continue;
        out.push({ a, b, vol: K.vol, size: [0, 1, 2].map(k => K.box[k + 3] - K.box[k]), pos: K.V, idx: K.I }); tr.push(K.V.buffer, K.I.buffer);
      }
      self.postMessage({ type: 'pairs', seq: d.seq, pairs: out }, tr); return;
    }
    if (d.op === 'dig') {
      if (!w) w = await boot();
      for (const job of d.jobs) {
        self.postMessage({ type: 'digging', id: job.id, seq: d.seq });
        const src = S.get(job.id), M = d.pieces.find(p => p.id === job.id).M, B = solid(w, src.parts, src.col);
        const at = B.m.transform(M); B.m.delete(); B.m = at;
        const o0 = meshOf(at), was = B.shells > 1 ? shellsOf(o0.P, 3, o0.I).vol : [at.volume()];
        const x = dig(w, B, T.get(job.id), job.by.map(k => T.get(k)), { gap: d.gap, ways: job.ways }), f = x.r.transform(job.F), o = tidy(f, was);
        x.r.delete(); f.delete();
        self.postMessage({ type: 'dug', seq: d.seq, id: job.id, info: x.info, ...o }, [o.pos.buffer, o.idx.buffer, ...(o.col ? [o.col.buffer] : [])]);
      }
      self.postMessage({ type: 'done', seq: d.seq });
    }
  }
}
