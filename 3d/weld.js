// Soude les coques fermées qui se chevauchent (bras posé dans un corps, aile enfoncée dans le dos…) en une seule surface,
// pour qu'un contour puisse passer de l'une à l'autre et que la coupe soit pleine. Bibliothèque Manifold (Apache-2.0).
// Travailleur à part : la mémoire du calcul est rendue dès qu'il s'arrête.
import Module from './lib/manifold.js';
import { DynMesh, shells } from './loopcut.js';

export async function weld(pos, idx, col) {
  const M = new DynMesh(pos, idx, col), S = shells(M), big = S.filter(s => s.tris.length >= 100 && !s.open);
  if (big.length < 2) return null;
  const w = await Module(); w.setup();
  const np = col ? 6 : 3, plus = [], minus = [], rest = S.filter(s => !big.includes(s));
  const map = new Int32Array(M.nV);
  let sign = 0;
  for (const s of big) {
    map.fill(-1);
    const P = [], I = new Uint32Array(s.tris.length * 3); let n = 0, vol = 0;
    s.tris.forEach((t, a) => {
      for (let i = 0; i < 3; i++) { const v = M.T[t * 3 + i]; if (map[v] < 0) { map[v] = n++; P.push(M.P[v * 3], M.P[v * 3 + 1], M.P[v * 3 + 2]); if (col) P.push(M.col[v * 3], M.col[v * 3 + 1], M.col[v * 3 + 2]); } I[a * 3 + i] = map[v]; }
      const A = M.at(M.T[t * 3]), B = M.at(M.T[t * 3 + 1]), C = M.at(M.T[t * 3 + 2]);
      vol += A[0] * (B[1] * C[2] - B[2] * C[1]) + A[1] * (B[2] * C[0] - B[0] * C[2]) + A[2] * (B[0] * C[1] - B[1] * C[0]);
    });
    s.vol = vol; sign += vol;
    s.P = Float32Array.from(P); s.I = I; s.tris = null;
  }
  for (const s of big) {
    // une coque retournée dans une figurine à l'endroit est un creux : elle se soustrait
    const neg = s.vol < 0;
    if (neg) for (let i = 0; i < s.I.length; i += 3) { const x = s.I[i + 1]; s.I[i + 1] = s.I[i + 2]; s.I[i + 2] = x; }
    try { (neg === sign < 0 ? plus : minus).push(new w.Manifold(new w.Mesh({ numProp: np, vertProperties: s.P, triVerts: s.I }))); } catch (e) { return null; }
    s.P = s.I = null;
  }
  let r = plus.length > 1 ? w.Manifold.union(plus) : plus[0];
  if (minus.length) r = r.subtract(minus.length > 1 ? w.Manifold.union(minus) : minus[0]);
  if (r.status() !== 'NoError' || !r.numTri()) return null;
  const g = r.getMesh(), V = g.vertProperties, nv = V.length / g.numProp, to = new Uint32Array(nv);
  for (let i = 0; i < nv; i++) to[i] = i;
  if (g.mergeFromVert) for (let i = 0; i < g.mergeFromVert.length; i++) to[g.mergeFromVert[i]] = g.mergeToVert[i];
  // petites coques et coques ouvertes : gardées telles quelles
  const extra = rest.flatMap(s => s.tris.map(t => t)), P2 = new Float32Array(nv * 3 + extra.length * 9), I2 = new Uint32Array(g.triVerts.length + extra.length * 3), C2 = col ? new Uint8Array(P2.length) : null;
  for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) { P2[i * 3 + k] = V[i * g.numProp + k]; if (col) C2[i * 3 + k] = Math.max(0, Math.min(255, Math.round(V[i * g.numProp + 3 + k]))); }
  for (let i = 0; i < g.triVerts.length; i++) I2[i] = to[g.triVerts[i]];
  map.fill(-1); let n = nv, q = g.triVerts.length;
  for (const t of extra) for (let i = 0; i < 3; i++) { const v = M.T[t * 3 + i]; if (map[v] < 0) { map[v] = n; for (let k = 0; k < 3; k++) { P2[n * 3 + k] = M.P[v * 3 + k]; if (col) C2[n * 3 + k] = M.col[v * 3 + k]; } n++; } I2[q++] = map[v]; }
  return { pos: P2.slice(0, n * 3), idx: I2, col: C2 && C2.slice(0, n * 3), shells: big.length };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async (e) => {
    let r = null;
    try { r = await weld(e.data.pos, e.data.idx, e.data.col); } catch (err) { r = null; }
    self.postMessage(r, r ? [r.pos.buffer, r.idx.buffer, ...(r.col ? [r.col.buffer] : [])] : []);
  };
}
