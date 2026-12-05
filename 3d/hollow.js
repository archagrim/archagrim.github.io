// Atelier 3D : évidement des figurines pour l'impression en résine.
//
// 1. La coque intérieure (hollowShell). La figurine est découpée en petits cubes (voxels) ; un cube est dans la
//    matière quand le nombre d'enroulement du maillage y est positif (les pièces qui se chevauchent comptent
//    double). La distance exacte au bord (transformée de distance euclidienne) dit ce qui est à plus d'une
//    paroi de l'extérieur : c'est la cavité. Les canaux trop étroits pour s'égoutter et les petites cavités sont
//    retirés, la surface de la cavité est tirée des cubes (« surface nets »), lissée, tournée vers le vide.
// 2. Les trous d'évacuation (drillHoles). Pour chaque cavité, un trou au point le plus proche du plateau
//    (la ventouse se forme là) et un second plus loin, pour que l'air et l'alcool circulent. Chaque trou
//    traverse la paroi suivant sa normale : les faces sont découpées par un prisme à 24 côtés et reliées par
//    un tube, si bien que le maillage reste fermé. Une cavité sans trou possible est rebouchée.
//
// Tout se passe dans le repère du modèle (unités du fichier) : l'appelant convertit les millimètres.

const INF = 1e20;

// ---------- Distance euclidienne exacte (Felzenszwalb et Huttenlocher), une dimension ----------
function edt1d(f, d, n, v, z) {
  let k = -1;
  for (let q = 0; q < n; q++) {
    if (f[q] >= INF) continue;
    if (k < 0) { k = 0; v[0] = q; z[0] = -Infinity; z[1] = Infinity; continue; }
    let s;
    for (;;) {
      const p = v[k];
      s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p);
      if (s <= z[k] && k > 0) k--; else break;
    }
    if (s <= z[k]) { v[k] = q; z[k] = -Infinity; z[k + 1] = Infinity; continue; }
    k++; v[k] = q; z[k] = s; z[k + 1] = Infinity;
  }
  if (k < 0) { for (let q = 0; q < n; q++) d[q] = INF; return; }
  let j = 0;
  for (let q = 0; q < n; q++) {
    while (z[j + 1] < q) j++;
    const p = v[j];
    d[q] = (q - p) * (q - p) + f[p];
  }
}

// ---------- Coque intérieure ----------
// pos, idx : le maillage (repère du modèle) ; wall : épaisseur de paroi ; opt.h : taille visée d'un voxel ;
// opt.maxVox : nombre de voxels au plus ; opt.minVol : volume minimal d'une cavité gardée ; opt.channel : largeur
// minimale d'un canal de cavité (en dessous, il est rebouché).
export function hollowShell(pos, idx, wall, opt = {}) {
  const T = idx.length / 3;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  let h = opt.h || wall / 5;
  const maxVox = opt.maxVox || 8e6;
  const dims = () => [Math.ceil((x1 - x0) / h) + 5, Math.ceil((y1 - y0) / h) + 5, Math.ceil((z1 - z0) / h) + 5];
  let [nx, ny, nz] = dims();
  while (nx * ny * nz > maxVox) { h *= 1.08; [nx, ny, nz] = dims(); }
  const gx = x0 - 2.5 * h, gy = y0 - 2.5 * h, gz = z0 - 2.5 * h;     // origine : 2 voxels et demi de marge
  const N = nx * ny * nz;
  const G = (i, j, k) => (i * nz + k) * ny + j;                      // colonnes verticales contiguës

  // 1. intérieur : croisements de chaque colonne verticale avec les triangles, puis nombre d'enroulement
  const jx = 0.5 + 0.000123, jz = 0.5 + 0.000371;                     // centres décalés : jamais pile sur une arête
  const cols = nx * nz, cnt = new Uint32Array(cols + 1);
  const each = (fn) => {
    for (let t = 0; t < T; t++) {
      const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
      const ax = pos[a], az = pos[a + 2], bx = pos[b], bz = pos[b + 2], cx = pos[c], cz = pos[c + 2];
      const ny_ = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);      // composante y de (B−A)×(C−A)
      if (Math.abs(ny_) < 1e-18) continue;
      const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - gx) / h - jx)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - gx) / h - jx));
      const k0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - gz) / h - jz)), k1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - gz) / h - jz));
      for (let i = i0; i <= i1; i++) {
        const px = gx + (i + jx) * h;
        for (let k = k0; k <= k1; k++) {
          const pz = gz + (k + jz) * h;
          const w0 = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
          const w1 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx);
          const w2 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx);
          if (!((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0))) continue;
          const s = w0 + w1 + w2;
          if (Math.abs(s) < 1e-30) continue;
          const y = (w1 * pos[a + 1] + w2 * pos[b + 1] + w0 * pos[c + 1]) / s;
          fn(i * nz + k, y, ny_ < 0 ? 1 : -1);
        }
      }
    }
  };
  each((c) => { cnt[c + 1]++; });
  for (let c = 0; c < cols; c++) cnt[c + 1] += cnt[c];
  const cy = new Float32Array(cnt[cols]), cd = new Int8Array(cnt[cols]), fill = cnt.slice(0, cols);
  each((c, y, d) => { const o = fill[c]++; cy[o] = y; cd[o] = d; });
  // code : 0 dehors, 1 dans la matière, 2 deux pièces qui se chevauchent ; bits 4, 8, 16 : cavité, voisinage, gardée
  const code = new Uint8Array(N);
  const oy = [], od = [];
  for (let c = 0; c < cols; c++) {
    const a = cnt[c], b = cnt[c + 1];
    if (a === b) continue;
    oy.length = 0; od.length = 0;
    for (let o = a; o < b; o++) { oy.push(cy[o]); od.push(cd[o]); }
    const ord = oy.map((_, i) => i).sort((p, q) => oy[p] - oy[q]);
    let sum = 0;
    for (const o of ord) sum += od[o];
    const base = c * ny;
    let w = 0, n = 0, o = 0;
    for (let j = 0; j < ny; j++) {
      const yc = gy + (j + 0.5) * h;
      while (o < ord.length && oy[ord[o]] < yc) { w += od[ord[o]]; n++; o++; }
      let v;
      if (sum !== 0) v = n & 1 ? 1 : 0;              // colonne qui ne se referme pas : pair ou impair
      else { const aw = Math.abs(w); v = aw === 0 ? 0 : aw === 1 ? 1 : 2; }
      code[base + j] = v;
    }
  }

  // 2. distance au plus proche voxel qui n'est pas « matière simple » (dehors ou chevauchement)
  const D = new Float32Array(N);
  for (let i = 0; i < N; i++) D[i] = code[i] === 1 ? INF : 0;
  const L = Math.max(nx, ny, nz), f = new Float64Array(L), d = new Float64Array(L), v = new Int32Array(L), zz = new Float64Array(L + 1);
  for (let c = 0; c < cols; c++) {                               // le long de y
    const base = c * ny;
    let any = false;
    for (let j = 0; j < ny; j++) { f[j] = D[base + j]; if (f[j] >= INF) any = true; }
    if (!any) continue;
    edt1d(f, d, ny, v, zz);
    for (let j = 0; j < ny; j++) D[base + j] = d[j];
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {     // le long de z
    for (let k = 0; k < nz; k++) f[k] = D[G(i, j, k)];
    edt1d(f, d, nz, v, zz);
    for (let k = 0; k < nz; k++) D[G(i, j, k)] = d[k];
  }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) {     // le long de x
    for (let i = 0; i < nx; i++) f[i] = D[G(i, j, k)];
    edt1d(f, d, nx, v, zz);
    for (let i = 0; i < nx; i++) D[G(i, j, k)] = d[i];
  }

  // 3. cavité, puis ouverture : un canal plus étroit que « channel » ne s'égoutterait pas, il est rebouché
  const Tv = wall / h + 0.5;
  const ro = Math.max(1, Math.round((opt.channel || wall * 0.5) / h / 2));
  const T2 = Tv * Tv, Te = (Tv + ro) * (Tv + ro);
  let seed = 0;
  for (let i = 0; i < N; i++) {
    if (D[i] > T2) { code[i] |= 4; if (D[i] > Te) { code[i] |= 8; seed++; } }
  }
  const nbr = [ny * nz, -ny * nz, ny, -ny, 1, -1];               // voisins : x, z, y (index G)
  for (let r = 0; r < ro; r++) {
    const add = [];
    for (let i = 0; i < N; i++) {
      if (!(code[i] & 8)) continue;
      for (const o of nbr) { const q = i + o; if ((code[q] & 12) === 4) add.push(q); }
    }
    for (const q of add) code[q] |= 8;
  }

  // 4. cavités séparées ; les petites sont rebouchées
  const lab = new Int32Array(N).fill(-1);
  const cav = [];
  const minVox = Math.max(8, (opt.minVol || 0) / (h * h * h));
  const queue = new Int32Array(Math.max(1, seed * 2 + 1024));
  let qbuf = queue;
  for (let i = 0; i < N; i++) {
    if (!(code[i] & 8) || lab[i] >= 0) continue;
    const id = cav.length;
    let head = 0, tail = 0;
    qbuf[tail++] = i; lab[i] = id;
    while (head < tail) {
      const p = qbuf[head++];
      for (const o of nbr) {
        const q = p + o;
        if ((code[q] & 8) && lab[q] < 0) {
          lab[q] = id;
          if (tail >= qbuf.length) { const nq = new Int32Array(qbuf.length * 2); nq.set(qbuf); qbuf = nq; }
          qbuf[tail++] = q;
        }
      }
    }
    cav.push({ vox: tail, keep: tail >= minVox });
  }
  let dropped = 0, keptVox = 0;
  for (const c of cav) { if (c.keep) keptVox += c.vox; else dropped++; }
  for (let i = 0; i < N; i++) if ((code[i] & 8) && cav[lab[i]].keep) code[i] |= 16;
  const keptIds = [];
  cav.forEach((c, k) => { if (c.keep) { c.id = keptIds.length; keptIds.push(k); } });

  // 5. surface de la cavité : un sommet par cube traversé, un quadrilatère par arête traversée
  const P = [], comp = [], cell = new Map();
  const phi = (q) => { const s = Math.sqrt(D[q]) - Tv; return code[q] & 16 ? Math.max(s, 0.02) : Math.min(s, -0.02); };
  const kept = (q) => (code[q] & 16) !== 0;
  const cellVert = (i, j, k) => {
    const key = G(i, j, k);
    let vi = cell.get(key);
    if (vi !== undefined) return vi;
    let sx = 0, sy = 0, sz = 0, n = 0, cid = -1;
    const cq = [], cp = [];
    for (let c = 0; c < 8; c++) {
      const di = c & 1, dj = (c >> 1) & 1, dk = (c >> 2) & 1;
      const q = G(i + di, j + dj, k + dk);
      cq.push(q); cp.push(phi(q));
      if (cid < 0 && kept(q)) cid = cav[lab[q]].id;
    }
    // les 12 arêtes du cube
    for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) {
      const pa = cp[a], pb = cp[b];
      if ((pa > 0) === (pb > 0)) continue;
      const t = pa / (pa - pb);
      const ax = (a & 1), ay = (a >> 1) & 1, az = (a >> 2) & 1, bx = (b & 1), by = (b >> 1) & 1, bz = (b >> 2) & 1;
      sx += ax + (bx - ax) * t; sy += ay + (by - ay) * t; sz += az + (bz - az) * t; n++;
    }
    vi = P.length / 3;
    P.push(gx + (i + 0.5 + sx / n) * h, gy + (j + 0.5 + sy / n) * h, gz + (k + 0.5 + sz / n) * h);
    comp.push(cid);
    cell.set(key, vi);
    return vi;
  };
  const I = [];
  const quad = (a, b, c, e) => {
    const A = cellVert(...a), B = cellVert(...b), C = cellVert(...c), E = cellVert(...e);
    const d1 = (P[A * 3] - P[C * 3]) ** 2 + (P[A * 3 + 1] - P[C * 3 + 1]) ** 2 + (P[A * 3 + 2] - P[C * 3 + 2]) ** 2;
    const d2 = (P[B * 3] - P[E * 3]) ** 2 + (P[B * 3 + 1] - P[E * 3 + 1]) ** 2 + (P[B * 3 + 2] - P[E * 3 + 2]) ** 2;
    if (d1 <= d2) I.push(A, B, C, A, C, E); else I.push(A, B, E, B, C, E);
  };
  for (let i = 1; i < nx - 1; i++) for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) {
    const p = G(i, j, k), kp = kept(p);
    // arête +x
    if (kp !== kept(G(i + 1, j, k))) {
      const c = [[i, j - 1, k - 1], [i, j, k - 1], [i, j, k], [i, j - 1, k]];
      if (!kp) quad(...c); else quad(c[3], c[2], c[1], c[0]);
    }
    // arête +y
    if (kp !== kept(G(i, j + 1, k))) {
      const c = [[i - 1, j, k - 1], [i - 1, j, k], [i, j, k], [i, j, k - 1]];
      if (!kp) quad(...c); else quad(c[3], c[2], c[1], c[0]);
    }
    // arête +z
    if (kp !== kept(G(i, j, k + 1))) {
      const c = [[i - 1, j - 1, k], [i, j - 1, k], [i, j, k], [i - 1, j, k]];
      if (!kp) quad(...c); else quad(c[3], c[2], c[1], c[0]);
    }
  }
  const pos2 = new Float32Array(P), idx2 = new Uint32Array(I);

  // 6. lissage de Taubin (sans rétrécir) pour effacer les marches des cubes
  const V = pos2.length / 3, deg = new Uint32Array(V + 1);
  for (let t = 0; t < idx2.length; t++) deg[idx2[t] + 1] += 2;
  for (let i = 0; i < V; i++) deg[i + 1] += deg[i];
  const nb = new Uint32Array(deg[V]), fl = deg.slice(0, V);
  for (let t = 0; t < idx2.length; t += 3) {
    const a = idx2[t], b = idx2[t + 1], c = idx2[t + 2];
    nb[fl[a]++] = b; nb[fl[a]++] = c; nb[fl[b]++] = a; nb[fl[b]++] = c; nb[fl[c]++] = a; nb[fl[c]++] = b;
  }
  const tmp = new Float32Array(pos2.length);
  for (let it = 0; it < 8; it++) {
    const lam = it & 1 ? -0.53 : 0.5;
    for (let i = 0; i < V; i++) {
      let sx = 0, sy = 0, sz = 0;
      const a = deg[i], b = deg[i + 1];
      for (let e = a; e < b; e++) { const q = nb[e] * 3; sx += pos2[q]; sy += pos2[q + 1]; sz += pos2[q + 2]; }
      const n = b - a || 1;
      tmp[i * 3] = pos2[i * 3] + lam * (sx / n - pos2[i * 3]);
      tmp[i * 3 + 1] = pos2[i * 3 + 1] + lam * (sy / n - pos2[i * 3 + 1]);
      tmp[i * 3 + 2] = pos2[i * 3 + 2] + lam * (sz / n - pos2[i * 3 + 2]);
    }
    pos2.set(tmp);
  }
  return {
    pos: pos2, idx: idx2, comp: new Int32Array(comp), ncomp: keptIds.length, h,
    cavities: keptIds.map(k => ({ vol: cav[k].vox * h * h * h })), dropped, cavVol: keptVox * h * h * h,
  };
}

// ---------- Trous d'évacuation ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mulS = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// outer : { pos, idx } la figurine ; shell : la coque intérieure (hollowShell) ; Grid : la grille de rayons.
// opt : { r : rayon du trou, wall, down : direction du plateau dans le repère du modèle, gap : écart minimal
// entre les deux trous d'une cavité, m : côtés du prisme }.
export function drillHoles(outer, shell, Grid, opt) {
  const Vo = outer.pos.length / 3, To = outer.idx.length / 3, Vi = shell.pos.length / 3, Ti = shell.idx.length / 3;
  // maillage commun : figurine puis coque intérieure
  const P0 = new Float32Array((Vo + Vi) * 3); P0.set(outer.pos); P0.set(shell.pos, Vo * 3);
  const I0 = new Uint32Array((To + Ti) * 3); I0.set(outer.idx);
  for (let i = 0; i < Ti * 3; i++) I0[To * 3 + i] = shell.idx[i] + Vo;
  const triComp = new Int32Array(To + Ti).fill(-1);
  for (let t = 0; t < Ti; t++) triComp[To + t] = shell.comp[shell.idx[t * 3]];
  const grid = new Grid(P0, I0);
  const T = To + Ti;
  const tn = new Float32Array(T * 3);
  for (let t = 0; t < T; t++) {
    const a = I0[t * 3] * 3, b = I0[t * 3 + 1] * 3, c = I0[t * 3 + 2] * 3;
    const n = unit(cross([P0[b] - P0[a], P0[b + 1] - P0[a + 1], P0[b + 2] - P0[a + 2]], [P0[c] - P0[a], P0[c + 1] - P0[a + 1], P0[c + 2] - P0[a + 2]]));
    tn[t * 3] = n[0]; tn[t * 3 + 1] = n[1]; tn[t * 3 + 2] = n[2];
  }
  // normales des sommets de la coque (vers la cavité)
  const vnI = new Float32Array(Vi * 3);
  for (let t = 0; t < Ti; t++) for (let j = 0; j < 3; j++) { const v = shell.idx[t * 3 + j] * 3; vnI[v] += tn[(To + t) * 3]; vnI[v + 1] += tn[(To + t) * 3 + 1]; vnI[v + 2] += tn[(To + t) * 3 + 2]; }
  const hits = (o, d, len) => {
    const out = [];
    let tmin = 0;
    for (let n = 0; n < 12; n++) {
      const h = grid.hit(o, d, len, tmin);
      if (!h) break;
      out.push(h);
      tmin = h.t + 1e-5;
    }
    return out;
  };
  const m = opt.m || 24, wall = opt.wall;
  let r = opt.r;
  const removed = new Uint8Array(T);
  const NP = [], NI = [];                       // sommets et triangles ajoutés
  let nv = Vo + Vi;
  const PX = (id) => id < Vo + Vi ? [P0[id * 3], P0[id * 3 + 1], P0[id * 3 + 2]] : [NP[(id - Vo - Vi) * 3], NP[(id - Vo - Vi) * 3 + 1], NP[(id - Vo - Vi) * 3 + 2]];
  const holes = [], undrained = [];

  // Essai d'un trou d'axe a (vers l'intérieur) passant par C, sur la surface extérieure ; renvoie les changements
  // à appliquer, ou null s'il ne traverse pas proprement une seule paroi.
  const tryHole = (C, a, cid) => {
    const [u0] = [Math.abs(a[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]];
    const u = unit(cross(u0, a)), v = cross(a, u);
    const eOut = Math.max(r, wall * 0.5), sMax = wall * 2.4;
    let sOut0 = Infinity, sOut1 = -Infinity, sIn0 = Infinity, sIn1 = -Infinity;
    // rayons parallèles à l'axe : exactement la peau extérieure, puis la coque de cette cavité, puis du vide
    const probe = [[0, 0, 1]];
    for (let j = 0; j < m; j++) { const th = j / m * Math.PI * 2; probe.push([Math.cos(th) * r, Math.sin(th) * r, 0]); }
    for (let j = 0; j < 12; j++) { const th = (j + 0.5) / 12 * Math.PI * 2; probe.push([Math.cos(th) * r * 0.5, Math.sin(th) * r * 0.5, 1], [Math.cos(th) * r * 1.12, Math.sin(th) * r * 1.12, 0]); }
    for (const [px, py, mid] of probe) {
      const o = add(add(C, add(mulS(u, px), mulS(v, py))), mulS(a, -eOut));
      const hs = hits(o, a, eOut + sMax + wall * 0.6);
      if (hs.length < 2) return null;
      const h1 = hs[0], h2 = hs[1];
      const o1 = h1.tri < To, n1 = [tn[h1.tri * 3], tn[h1.tri * 3 + 1], tn[h1.tri * 3 + 2]];
      if (!o1 || dot(n1, a) >= 0) return null;                          // d'abord la peau, en entrant
      if (h2.tri < To || triComp[h2.tri] !== cid) return null;          // puis la coque de cette cavité
      const s1 = h1.t - eOut, s2 = h2.t - eOut;
      if (s2 - s1 < wall * 0.5 || s2 - s1 > wall * 2.2) return null;
      if (hs.length > 2 && hs[2].t - eOut < s2 + wall * (mid ? 0.6 : 0.25)) return null; // de la place derrière, dans la cavité
      sOut0 = Math.min(sOut0, s1); sOut1 = Math.max(sOut1, s1); sIn0 = Math.min(sIn0, s2); sIn1 = Math.max(sIn1, s2);
    }
    if (sOut1 >= sIn0) return null;
    const sLo = sOut0 - Math.min(eOut * 0.8, (sIn0 - sOut1) * 0.4 + 0.05), sMid = (sOut1 + sIn0) / 2, sHi = sIn1 + wall * 0.5;
    // triangles dans l'empreinte du prisme
    const loc = (p) => { const q = sub(p, C); return [dot(q, u), dot(q, v), dot(q, a)]; };
    const cand = [];
    const reach = r * 1.3 + Math.max(Math.abs(sLo), Math.abs(sHi));
    const near = [];
    grid.inBox(sub(C, [reach, reach, reach]), add(C, [reach, reach, reach]), near);
    for (const t of near) {
      if (removed[t]) continue;
      const ia = I0[t * 3], ib = I0[t * 3 + 1], ic = I0[t * 3 + 2];
      const A = loc(PX(ia)), B = loc(PX(ib)), Cc = loc(PX(ic));
      // tri rapide : boîte englobante
      if (Math.min(A[0], B[0], Cc[0]) > r * 1.3 || Math.max(A[0], B[0], Cc[0]) < -r * 1.3) continue;
      if (Math.min(A[1], B[1], Cc[1]) > r * 1.3 || Math.max(A[1], B[1], Cc[1]) < -r * 1.3) continue;
      const smin = Math.min(A[2], B[2], Cc[2]), smax = Math.max(A[2], B[2], Cc[2]);
      if (smax < sLo - reach || smin > sHi + reach) continue;
      // le triangle touche-t-il le polygone du trou ? (sinon il ne change pas)
      let outside = false;
      for (let k = 0; k < m && !outside; k++) {
        const th = (k + 0.5) / m * Math.PI * 2, nx = Math.cos(th), ny = Math.sin(th), c = r * Math.cos(Math.PI / m);
        if (A[0] * nx + A[1] * ny > c && B[0] * nx + B[1] * ny > c && Cc[0] * nx + Cc[1] * ny > c) outside = true;
      }
      if (outside) continue;
      // seulement la paroi traversée : la peau devant le milieu de la paroi, la coque derrière
      if (smax < sLo || smin > sHi) continue;
      const sheet = t < To ? 0 : 1;
      if (sheet === 1 && triComp[t] !== cid) return null;
      if (sheet === 0 && smax > sMid) return null;
      if (sheet === 1 && smin < sMid) return null;
      cand.push({ t, ids: [ia, ib, ic], loc: [A, B, Cc], sheet });
    }
    // découpe : chaque triangle perd sa partie dans le polygone du trou
    const keyOf = (p) => p[0].toFixed(6) + ',' + p[1].toFixed(6) + ',' + p[2].toFixed(6);
    const made = new Map(), addP = [], addI = [], kill = [];
    let vid = nv;
    const newV = (key, p3) => { let id = made.get(key); if (id !== undefined) return id; id = vid++; made.set(key, id); addP.push(p3[0], p3[1], p3[2]); return id; };
    const getP = (id) => id < nv ? PX(id) : [addP[(id - nv) * 3], addP[(id - nv) * 3 + 1], addP[(id - nv) * 3 + 2]];
    const splits = new Map();                                                // arête du maillage → points ajoutés dessus
    const faces = [[], []].map(() => Array.from({ length: m }, () => []));     // [feuille][face] : { id, t }
    const corner = [[], []].map(() => new Array(m).fill(-1));
    const cornerXY = [];
    for (let j = 0; j < m; j++) { const th = j / m * Math.PI * 2; cornerXY.push([Math.cos(th) * r, Math.sin(th) * r]); }
    const faceT = (k, x, y) => { const A = cornerXY[k], B = cornerXY[(k + 1) % m]; const dx = B[0] - A[0], dy = B[1] - A[1]; return ((x - A[0]) * dx + (y - A[1]) * dy) / (dx * dx + dy * dy); };
    for (const c of cand) {
      // polygone : sommets { id, x, y, p3 } ; étiquette de l'arête qui suit : { e : clé d'arête du maillage } ou { k : côté du prisme }
      let poly = c.ids.map((id, j) => ({ id, x: c.loc[j][0], y: c.loc[j][1], p: getP(id) }));
      const pk = poly.map(q => keyOf(q.p));
      let tags = [0, 1, 2].map(j => { const a = pk[j], b = pk[(j + 1) % 3]; return { e: a < b ? a + '|' + b : b + '|' + a, ends: a < b ? [poly[j], poly[(j + 1) % 3]] : [poly[(j + 1) % 3], poly[j]] }; });
      const pieces = [];
      const onLine = Array.from({ length: m }, () => []);   // sommets créés dans ce triangle, sur chaque côté prolongé
      let clipped = false;
      for (let k = 0; k < m; k++) {
        const th = (k + 0.5) / m * Math.PI * 2, nx = Math.cos(th), ny = Math.sin(th), cc = r * Math.cos(Math.PI / m);
        const g = poly.map(q => q.x * nx + q.y * ny - cc);
        if (g.every(x => x > 0)) { pieces.push([poly, tags]); poly = null; break; }
        if (g.every(x => x <= 0)) continue;
        clipped = true;
        const outP = [], outT = [], inP = [], inT = [];
        const n = poly.length;
        for (let i = 0; i < n; i++) {
          const A = poly[i], B = poly[(i + 1) % n], gA = g[i], gB = g[(i + 1) % n], tag = tags[i];
          if (gA > 0) { outP.push(A); outT.push(tag); } else { inP.push(A); inT.push(tag); }
          if ((gA > 0) !== (gB > 0)) {
            let X;
            if (tag.e) {
              // point d'une arête du maillage : calculé une seule fois depuis ses deux bouts, partagé par les deux triangles
              const [E0, E1] = tag.ends, g0 = E0.x * nx + E0.y * ny - cc, g1 = E1.x * nx + E1.y * ny - cc;
              const tt = g0 / (g0 - g1);
              const p3 = add(E0.p, mulS(sub(E1.p, E0.p), tt));
              const key = 'm' + tag.e + '|' + k, fresh = !made.has(key);
              X = { id: newV(key, p3), x: E0.x + (E1.x - E0.x) * tt, y: E0.y + (E1.y - E0.y) * tt, p: p3 };
              if (fresh) { let L = splits.get(tag.e); if (!L) splits.set(tag.e, L = { a: E0.p, b: E1.p, pts: [] }); L.pts.push({ id: X.id, f: tt }); }
              const ft = faceT(k, X.x, X.y);
              if (ft > -1e-9 && ft < 1 + 1e-9) faces[c.sheet][k].push({ id: X.id, t: ft });
            } else {
              // rencontre de deux côtés du prisme, à l'intérieur de ce triangle : un coin du trou s'ils sont voisins,
              // sinon un point hors du trou (prolongements de deux côtés), simple sommet de découpe
              const j = tag.k === (k + m - 1) % m ? k : tag.k === (k + 1) % m ? (k + 1) % m : -1;
              const tt = gA / (gA - gB);
              const p3 = add(A.p, mulS(sub(B.p, A.p), tt));
              if (j >= 0) {
                X = { id: newV('c' + c.t + '|' + j, p3), x: cornerXY[j][0], y: cornerXY[j][1], p: p3 };
                if (corner[c.sheet][j] >= 0 && corner[c.sheet][j] !== X.id) return null;
                corner[c.sheet][j] = X.id;
              } else {
                const lo = Math.min(tag.k, k), hi = Math.max(tag.k, k);
                X = { id: newV('x' + c.t + '|' + lo + '|' + hi, p3), x: A.x + (B.x - A.x) * tt, y: A.y + (B.y - A.y) * tt, p: p3 };
              }
              onLine[tag.k].push(X); onLine[k].push(X);
            }
            // arête coupée : les deux moitiés gardent l'étiquette, le passage d'un côté à l'autre suit le côté k
            if (gA > 0) { outP.push(X); outT.push({ k }); inP.push(X); inT.push(tag); }
            else { inP.push(X); inT.push({ k }); outP.push(X); outT.push(tag); }
          }
        }
        if (outP.length >= 3) pieces.push([outP, outT]);
        poly = inP; tags = inT;
        if (poly.length < 3) { poly = null; break; }
      }
      if (!clipped && poly === null) continue;            // entièrement hors du trou : inchangé
      kill.push(c.t);                                       // sinon : remplacé par ses morceaux (aucun s'il est dans le trou)
      for (const [pp, tt] of pieces) {
        // un côté de la pièce posé sur un côté du prisme reçoit tous les sommets créés sur ce côté entre ses bouts
        // (coins du trou, croisements de prolongements) : pas de sommet en T, le maillage reste fermé
        const full = [];
        for (let i = 0; i < pp.length; i++) {
          const A = pp[i], B = pp[(i + 1) % pp.length], tag = tt[i];
          full.push(A);
          if (tag.k === undefined) continue;
          const k = tag.k, tA = faceT(k, A.x, A.y), tB = faceT(k, B.x, B.y);
          const ins = [];
          for (const V of onLine[k]) {
            if (V.id === A.id || V.id === B.id || ins.some(q => q[1].id === V.id)) continue;
            const tv = faceT(k, V.x, V.y);
            if ((tA - tv) * (tB - tv) < 0 && Math.abs(tA - tv) > 1e-9 && Math.abs(tB - tv) > 1e-9) ins.push([(tv - tA) / (tB - tA), V]);
          }
          ins.sort((p, q) => p[0] - q[0]);
          for (const [, V] of ins) full.push(V);
        }
        if (full.length === pp.length) { for (let i = 1; i + 1 < full.length; i++) addI.push(full[0].id, full[i].id, full[i + 1].id); continue; }
        // sommets alignés ajoutés : éventail autour du centre de la pièce (convexe), sans triangle plat
        const cen = mulS(full.reduce((acc, q) => add(acc, q.p), [0, 0, 0]), 1 / full.length);
        const ci = vid++; addP.push(cen[0], cen[1], cen[2]);
        for (let i = 0; i < full.length; i++) addI.push(ci, full[i].id, full[(i + 1) % full.length].id);
      }
    }
    // Les voisins non découpés qui partagent une arête coupée la reçoivent aussi (sinon : sommet en T, maillage ouvert).
    // Le triangle est refait en éventail autour de son centre.
    if (splits.size) {
      const killed = new Set(kill), seen = new Set();
      for (const [e, L] of splits) {
        const mid = mulS(add(L.a, L.b), 0.5), ext = dist(L.a, L.b) / 2 + 1e-6;
        const near2 = grid.inBox(sub(mid, [ext, ext, ext]), add(mid, [ext, ext, ext]), []);
        for (const t of near2) {
          if (removed[t] || killed.has(t) || seen.has(t)) continue;
          const ids = [I0[t * 3], I0[t * 3 + 1], I0[t * 3 + 2]], ks = ids.map(id => keyOf(getP(id)));
          let hit = false;
          for (let j = 0; j < 3 && !hit; j++) { const a = ks[j], b = ks[(j + 1) % 3]; if ((a < b ? a + '|' + b : b + '|' + a) === e) hit = true; }
          if (!hit) continue;
          seen.add(t);
          const ring = [];
          for (let j = 0; j < 3; j++) {
            ring.push(ids[j]);
            const a = ks[j], b = ks[(j + 1) % 3], ek = a < b ? a + '|' + b : b + '|' + a, S = splits.get(ek);
            if (!S) continue;
            // points dans le sens du triangle (de ids[j] vers ids[j+1])
            const fw = a < b;
            const pts = S.pts.slice().sort((p, q) => fw ? p.f - q.f : q.f - p.f);
            for (const q of pts) ring.push(q.id);
          }
          if (ring.length === 3) continue;
          kill.push(t);
          const P3 = ring.map(getP);
          const cen = mulS(P3.reduce((acc, p) => add(acc, p), [0, 0, 0]), 1 / P3.length);
          const ci = vid++; addP.push(cen[0], cen[1], cen[2]);
          for (let i = 0; i < ring.length; i++) addI.push(ci, ring[i], ring[(i + 1) % ring.length]);
        }
      }
    }
    // les coins appartiennent aux deux faces qu'ils séparent
    for (let s = 0; s < 2; s++) for (let j = 0; j < m; j++) {
      if (corner[s][j] < 0) return null;
      faces[s][j].push({ id: corner[s][j], t: 0 });
      faces[s][(j + m - 1) % m].push({ id: corner[s][j], t: 1 });
    }
    // tube : sur chaque face du prisme, une bande entre le bord de la peau et celui de la coque
    for (let k = 0; k < m; k++) {
      const th = (k + 0.5) / m * Math.PI * 2, nk = add(mulS(u, Math.cos(th)), mulS(v, Math.sin(th)));
      const L = faces.map(f => {
        const seen = new Set(), out = [];
        for (const q of f[k].sort((p, q) => p.t - q.t)) if (!seen.has(q.id)) { seen.add(q.id); out.push(q); }
        return out;
      });
      const O = L[0], Q = L[1];
      const k1 = (k + 1) % m;
      if (O.length < 2 || Q.length < 2 || O[0].id !== corner[0][k] || Q[0].id !== corner[1][k] || O[O.length - 1].id !== corner[0][k1] || Q[Q.length - 1].id !== corner[1][k1]) return null;
      let i = 0, j = 0;
      const tri = (a, b, c) => {
        const A = getP(a), B = getP(b), Cc = getP(c), n = cross(sub(B, A), sub(Cc, A));
        if (dot(n, nk) > 0) addI.push(a, c, b); else addI.push(a, b, c);     // normale vers l'axe du trou
      };
      while (i < O.length - 1 || j < Q.length - 1) {
        if (j === Q.length - 1 || (i < O.length - 1 && O[i + 1].t <= Q[j + 1].t)) { tri(O[i].id, O[i + 1].id, Q[j].id); i++; }
        else { tri(O[i].id, Q[j + 1].id, Q[j].id); j++; }
      }
    }
    return { kill, addP, addI, nAdd: vid - nv, u, v, s0: (sOut0 + sOut1) / 2, s1: (sIn0 + sIn1) / 2 };
  };

  const apply = (res) => {
    for (const t of res.kill) removed[t] = 1;
    for (const x of res.addP) NP.push(x);
    for (const x of res.addI) NI.push(x);
    nv += res.nAdd;
  };

  const down = opt.down;
  for (let cid = 0; cid < shell.ncomp; cid++) {
    // sommets de la coque de cette cavité, du plus proche du plateau au plus loin
    const vs = [];
    for (let i = 0; i < Vi; i++) if (shell.comp[i] === cid) vs.push(i);
    vs.sort((p, q) => (shell.pos[q * 3] * down[0] + shell.pos[q * 3 + 1] * down[1] + shell.pos[q * 3 + 2] * down[2]) - (shell.pos[p * 3] * down[0] + shell.pos[p * 3 + 1] * down[1] + shell.pos[p * 3 + 2] * down[2]));
    const got = [];
    // trou au diamètre demandé ; s'il ne passe nulle part, un peu plus petit (jamais sous 2,5 mm : la résine s'écoule mal)
    for (const k of [1, 0.75]) {
      if (got.length || opt.r * k < opt.rMin) break;
      r = opt.r * k;
    const tried = [];
    for (let n = 0, tries = 0; n < vs.length && got.length < 2 && tries < 600; n++) {
      const i = vs[n], q = [shell.pos[i * 3], shell.pos[i * 3 + 1], shell.pos[i * 3 + 2]];
      if (tried.some(p => dist(p, q) < r * 0.8)) continue;
      if (got.length && got.some(g => dist(g.C, q) < Math.max(opt.gap, r * 2 + wall))) continue;
      tried.push(q); tries++;
      const nIn = unit([vnI[i * 3], vnI[i * 3 + 1], vnI[i * 3 + 2]]);
      // vers la peau, à travers la paroi
      const back = mulS(nIn, -1);
      const h = grid.hit(add(q, mulS(back, 1e-4)), back, wall * 2.5);
      if (!h || h.tri >= To) continue;
      const C = add(q, mulS(back, h.t + 1e-4));
      const nOut = [tn[h.tri * 3], tn[h.tri * 3 + 1], tn[h.tri * 3 + 2]];
      if (dot(nOut, back) < 0.3) continue;
      const a = mulS(nOut, -1);
      if (dot(a, nIn) < 0.4) continue;
      const res = tryHole(C, a, cid);
      if (!res) continue;
      apply(res);
      got.push({ C, a, cid, r });
    }
    }
    r = opt.r;
    if (!got.length) undrained.push(cid);
    for (const g of got) holes.push(g);
  }
  // coques rebouchées faute de trou : on retire leurs faces
  const drop = new Set(undrained);
  const outIdx = [];
  for (let t = 0; t < T; t++) {
    if (removed[t]) continue;
    if (t >= To && drop.has(triComp[t])) continue;
    outIdx.push(I0[t * 3], I0[t * 3 + 1], I0[t * 3 + 2]);
  }
  for (const x of NI) outIdx.push(x);
  const pos = new Float32Array(P0.length + NP.length);
  pos.set(P0); pos.set(NP, P0.length);
  // sommets de la coque intérieure (et des bords de trous côté cavité) : marqués pour les supports
  const inner = new Uint8Array(pos.length / 3);
  for (let i = Vo; i < Vo + Vi; i++) inner[i] = 1;
  return { pos, idx: new Uint32Array(outIdx), inner, holes, undrained, Vo };
}

// ---------- Ventouses ----------
// Une cavité fermée côté plateau et ouverte vers la cuve fait ventouse : à chaque couche, la résine piégée
// dans le creux colle au film et tire sur la pièce. On remonte les couches depuis le plateau (y vers le haut)
// en suivant les zones vides de chaque couche ; une zone vide qui ne rejoint l'extérieur ni par le côté ni par
// les couches déjà imprimées est une ventouse à cette couche. Rend les ventouses avec leur pire surface, leur
// volume et le point où elles sont les plus larges (même repère que les positions reçues).
export function findCups(pos, idx, opt = {}) {
  const T = idx.length / 3;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  let h = opt.h || 0.35;
  const maxVox = opt.maxVox || 5e6;
  const dims = () => [Math.ceil((x1 - x0) / h) + 4, Math.ceil((y1 - y0) / h) + 3, Math.ceil((z1 - z0) / h) + 4];
  let [nx, ny, nz] = dims();
  while (nx * ny * nz > maxVox) { h *= 1.08; [nx, ny, nz] = dims(); }
  const gx = x0 - 2 * h, gy = y0 - 1.5 * h, gz = z0 - 2 * h;
  const cols = nx * nz;
  // matière : croisements de chaque colonne verticale avec les triangles, pair / impair
  const jx = 0.5 + 0.000173, jz = 0.5 + 0.000291;
  const lists = new Array(cols);
  for (let t = 0; t < T; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const ax = pos[a], az = pos[a + 2], bx = pos[b], bz = pos[b + 2], cx = pos[c], cz = pos[c + 2];
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - gx) / h - jx)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - gx) / h - jx));
    const k0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - gz) / h - jz)), k1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - gz) / h - jz));
    for (let i = i0; i <= i1; i++) {
      const px = gx + (i + jx) * h;
      for (let k = k0; k <= k1; k++) {
        const pz = gz + (k + jz) * h;
        const w0 = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
        const w1 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx);
        const w2 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx);
        if (!((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0))) continue;
        const s = w0 + w1 + w2;
        if (Math.abs(s) < 1e-30) continue;
        const y = (w1 * pos[a + 1] + w2 * pos[b + 1] + w0 * pos[c + 1]) / s;
        const ci = i * nz + k;
        (lists[ci] || (lists[ci] = [])).push(y);
      }
    }
  }
  const solid = new Uint8Array(cols * ny);          // index : j * cols + ci, une couche après l'autre
  for (let ci = 0; ci < cols; ci++) {
    const L = lists[ci];
    if (!L) continue;
    L.sort((p, q) => p - q);
    let o = 0, inside = 0;
    for (let j = 0; j < ny; j++) {
      const yc = gy + (j + 0.5) * h;
      while (o < L.length && L[o] < yc) { inside ^= 1; o++; }
      if (inside) solid[j * cols + ci] = 1;
    }
  }
  // zones vides : union-find sur les cases, couche par couche
  const par = new Int32Array(cols * 2).fill(-1);    // deux couches : la précédente et la courante
  const P = [];                                     // parents globaux des zones
  const vent = [];
  const stat = new Map();
  const find = (a) => { while (P[a] !== a) { P[a] = P[P[a]]; a = P[a]; } return a; };
  const union = (a, b) => {
    a = find(a); b = find(b);
    if (a === b) return a;
    if (a > b) { const t = a; a = b; b = t; }
    P[b] = a; vent[a] = vent[a] || vent[b];
    const sa = stat.get(a), sb = stat.get(b);
    if (sb) { if (!sa) stat.set(a, sb); else { sa.vol += sb.vol; if (sb.max > sa.max) { sa.max = sb.max; sa.at = sb.at; } } stat.delete(b); }
    return a;
  };
  const lab = [new Int32Array(cols).fill(-1), new Int32Array(cols).fill(-1)];
  const area = new Map(), sx = new Map(), sz = new Map();
  for (let j = 0; j < ny; j++) {
    const cur = lab[j & 1], prev = lab[(j + 1) & 1];
    cur.fill(-1);
    const base = j * cols;
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const ci = i * nz + k;
      if (solid[base + ci]) continue;
      let r = -1;
      if (i > 0 && cur[ci - nz] >= 0) r = cur[ci - nz];
      if (k > 0 && cur[ci - 1] >= 0) r = r < 0 ? cur[ci - 1] : union(r, cur[ci - 1]);
      if (j > 0 && prev[ci] >= 0) r = r < 0 ? prev[ci] : union(r, prev[ci]);
      if (r < 0) { r = P.length; P.push(r); vent.push(false); }
      cur[ci] = r;
      if (i === 0 || k === 0 || i === nx - 1 || k === nz - 1 || j === 0) vent[find(r)] = true;
    }
    // cases vides de cette couche qui ne mènent pas dehors : ventouse à cette couche
    area.clear(); sx.clear(); sz.clear();
    for (let ci = 0; ci < cols; ci++) {
      const r = cur[ci];
      if (r < 0) continue;
      const R = find(r);
      if (vent[R]) continue;
      area.set(R, (area.get(R) || 0) + 1);
      sx.set(R, (sx.get(R) || 0) + Math.floor(ci / nz)); sz.set(R, (sz.get(R) || 0) + ci % nz);
    }
    for (const [R, n] of area) {
      const a = n * h * h;
      let st = stat.get(R);
      if (!st) { st = { max: 0, vol: 0, at: null, from: j }; stat.set(R, st); }
      st.vol += a * h;
      if (a > st.max) { st.max = a; st.at = [gx + (sx.get(R) / n + 0.5) * h, gy + (j + 0.5) * h, gz + (sz.get(R) / n + 0.5) * h]; }
    }
  }
  const minA = opt.minArea || 2, minV = opt.minVol || 3;
  return [...stat.values()].filter(s => s.max >= minA && s.vol >= minV).sort((a, b) => b.vol - a.vol)
    .map(s => ({ area: +s.max.toFixed(1), vol: +s.vol.toFixed(1), at: s.at }));
}
