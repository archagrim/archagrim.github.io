// Parties séparées d'un modèle : morceaux de surface qui ne touchent pas le reste (une queue en trop, un débris…).
// lab : numéro de la partie pour chaque triangle, de la plus grande (0) à la plus petite.
export function findParts(pos, idx) {
  const n = pos.length / 3, T = idx.length / 3, cap = 1 << Math.ceil(Math.log2(Math.max(16, n * 2))), tab = new Int32Array(cap).fill(-1), up = new Int32Array(n);
  const f = new Float32Array(3), u = new Uint32Array(f.buffer);
  // sommets au même endroit : confondus (un STL répète chaque sommet)
  for (let i = 0; i < n; i++) {
    const x = f[0] = pos[i * 3] + 0, y = f[1] = pos[i * 3 + 1] + 0, z = f[2] = pos[i * 3 + 2] + 0;
    let h = Math.imul(u[0], 73856093) ^ Math.imul(u[1], 19349663) ^ Math.imul(u[2], 83492791); h = (h ^ (h >>> 15)) & (cap - 1);
    for (;;) { const q = tab[h]; if (q < 0) { tab[h] = i; up[i] = i; break; } if (pos[q * 3] === x && pos[q * 3 + 1] === y && pos[q * 3 + 2] === z) { up[i] = q; break; } h = (h + 1) & (cap - 1); }
  }
  const root = (x) => { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; };
  for (let t = 0; t < T; t++) { const a = root(idx[t * 3]), b = root(idx[t * 3 + 1]); if (a !== b) up[b] = a; const c = root(idx[t * 3 + 2]); if (c !== a) up[c] = a; }
  const id = new Int32Array(n).fill(-1), lab = new Int32Array(T), L = [];
  for (let t = 0; t < T; t++) {
    const r = root(idx[t * 3]); let k = id[r]; if (k < 0) { k = id[r] = L.length; L.push({ tris: 0, box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] }); }
    lab[t] = k; const p = L[k], b = p.box; p.tris++;
    for (let i = 0; i < 3; i++) { const v = idx[t * 3 + i] * 3; for (let d = 0; d < 3; d++) { const x = pos[v + d]; if (x < b[d]) b[d] = x; if (x > b[d + 3]) b[d + 3] = x; } }
  }
  for (const p of L) p.diag = Math.hypot(p.box[3] - p.box[0], p.box[4] - p.box[1], p.box[5] - p.box[2]);
  const order = L.map((p, k) => k).sort((a, b) => L[b].diag - L[a].diag || L[b].tris - L[a].tris), to = new Int32Array(L.length); order.forEach((k, i) => { to[k] = i; });
  for (let t = 0; t < T; t++) lab[t] = to[lab[t]];
  return { lab, parts: order.map(k => L[k]) };
}
// maillage réduit aux parties voulues (want : 1 = gardée), sans sommet inutile
export function keepParts(pos, idx, col, lab, want) {
  let n = 0, m = 0; for (let t = 0; t < lab.length; t++) if (want[lab[t]]) n++;
  const to = new Int32Array(pos.length / 3).fill(-1), I = new Uint32Array(n * 3); let o = 0;
  for (let t = 0; t < lab.length; t++) if (want[lab[t]]) for (let i = 0; i < 3; i++) { const v = idx[t * 3 + i]; if (to[v] < 0) to[v] = m++; I[o++] = to[v]; }
  const P = new Float32Array(m * 3), C = col ? new Uint8Array(m * 3) : null;
  for (let v = 0; v < to.length; v++) if (to[v] >= 0) for (let d = 0; d < 3; d++) { P[to[v] * 3 + d] = pos[v * 3 + d]; if (C) C[to[v] * 3 + d] = col[v * 3 + d]; }
  return { pos: P, idx: I, col: C };
}
// triangle le plus proche d'un point cliqué
export function triangleAt(pos, idx, x, y, z) {
  let best = -1, bd = Infinity;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3, ax = pos[a], ay = pos[a + 1], az = pos[a + 2], ux = pos[b] - ax, uy = pos[b + 1] - ay, uz = pos[b + 2] - az, vx = pos[c] - ax, vy = pos[c + 1] - ay, vz = pos[c + 2] - az, px = x - ax, py = y - ay, pz = z - az;
    // trop loin pour battre le meilleur : on passe
    const l = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz), pp = px * px + py * py + pz * pz; if (Math.sqrt(pp) - Math.sqrt(l) > bd) continue;
    const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, d1 = ux * px + uy * py + uz * pz, d2 = vx * px + vy * py + vz * pz, D = uu * vv - uv * uv;
    let s = D > 0 ? (vv * d1 - uv * d2) / D : 0, r = D > 0 ? (uu * d2 - uv * d1) / D : 0;
    const cl = (v) => Math.max(0, Math.min(1, v));
    if (!(s >= 0 && r >= 0 && s + r <= 1)) {     // hors du triangle : le plus proche des trois bords
      let q = Infinity, S = 0, R = 0; const tryAt = (a1, b1) => { const e = (px - a1 * ux - b1 * vx) ** 2 + (py - a1 * uy - b1 * vy) ** 2 + (pz - a1 * uz - b1 * vz) ** 2; if (e < q) { q = e; S = a1; R = b1; } };
      tryAt(uu ? cl(d1 / uu) : 0, 0); tryAt(0, vv ? cl(d2 / vv) : 0); const w = uu - 2 * uv + vv, k = w ? cl((uu - uv - d1 + d2) / w) : 0; tryAt(1 - k, k); s = S; r = R;
    }
    const e = Math.sqrt((px - s * ux - r * vx) ** 2 + (py - s * uy - r * vy) ** 2 + (pz - s * uz - r * vz) ** 2);
    if (e < bd) { bd = e; best = t / 3; }
  }
  return best;
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = (e) => { const r = findParts(e.data.pos, e.data.idx); self.postMessage(r, [r.lab.buffer]); };
