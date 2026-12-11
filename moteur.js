// ApiMorpho mobile — moteur de calcul (portage JavaScript du programme Python).
// Fonctions pures : utilisables dans le navigateur et dans Node (tests).
// Images en niveaux de gris : {w, h, d: Uint8Array | Float32Array} (ligne par ligne).

export const TAILLE_ENTREE = [512, 352];        // largeur, hauteur du réseau

// ------------------------------------------------------------ images
export function image(w, h, d) { return { w, h, d: d || new Uint8Array(w * h) }; }

/** RGBA (canvas) -> gris = canal le plus sombre (les nervures jaunes/brunes ressortent mieux). */
export function grisMin(rgba, w, h) {
  const d = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < d.length; i++, j += 4) {
    const r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
    d[i] = r < g ? (r < b ? r : b) : (g < b ? g : b);
  }
  return image(w, h, d);
}

/** Bandes noires de remplissage sur les bords (lignes / colonnes presque toutes noires). */
export function bandesNoires(im, seuil = 6, part = 0.97) {
  return bandesBord(im, v => v <= seuil, part);
}
/** Lignes et colonnes, à partir des bords, où presque tous les pixels vérifient test(valeur). */
function bandesBord(im, test, part = 0.97) {
  const { w, h, d } = im;
  const lig = new Float64Array(h), col = new Float64Array(w);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (test(d[y * w + x])) { lig[y]++; col[x]++; }
  }
  const selL = Array.from(lig, v => v / w >= part), selC = Array.from(col, v => v / h >= part);
  const bornes = sel => { let i = 0; while (i < sel.length && sel[i]) i++; let j = sel.length; while (j > i && sel[j - 1]) j--; return [i, j]; };
  const [l0, l1] = bornes(selL), [c0, c1] = bornes(selC);
  if (l0 === 0 && l1 === h && c0 === 0 && c1 === w) return null;
  const m = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (y < l0 || y >= l1 || x < c0 || x >= c1) m[y * w + x] = 1;
  }
  return m;
}

function valeurAuRang(hist, r) {                  // valeur du r-ième élément (0 = le plus petit)
  let c = 0;
  for (let v = 0; v < hist.length; v++) { c += hist[v]; if (c > r) return v; }
  return hist.length - 1;
}
function percentileEntiers(hist, n, p) {          // comme numpy.percentile (interpolation linéaire)
  const rang = (p / 100) * (n - 1), r0 = Math.floor(rang), f = rang - r0;
  const v0 = valeurAuRang(hist, r0);
  return f === 0 ? v0 : v0 + f * (valeurAuRang(hist, r0 + 1) - v0);
}

/** charger_normalise : 1er percentile -> 25, médiane -> 218 ; bandes noires -> couleur du fond. */
export function normaliser(im, pBas = 25, pMed = 218) {
  const { w, h, d } = im, n = w * h;
  const bandes = bandesNoires(im);
  const hist = new Float64Array(256);
  let nUtiles = 0;
  for (let i = 0; i < n; i++) if (!bandes || !bandes[i]) { hist[d[i]]++; nUtiles++; }
  if (bandes && nUtiles <= 100) { hist.fill(0); for (let i = 0; i < n; i++) hist[d[i]]++; nUtiles = n; }
  const bas = percentileEntiers(hist, nUtiles, 1), med = percentileEntiers(hist, nUtiles, 50);
  const k = (pMed - pBas) / Math.max(med - bas, 1);
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let v = (bandes && bandes[i]) ? pMed : pBas + (d[i] - bas) * k;
    out[i] = v <= 0 ? 0 : v >= 255 ? 255 : Math.trunc(v);
  }
  return image(w, h, out);
}

/** Redimensionnement par moyenne de surface (cv2.INTER_AREA pour une réduction). */
export function redimAire(im, nw, nh) {
  const { w, h, d } = im;
  const sx = w / nw, sy = h / nh;
  const tmp = new Float32Array(nw * h);
  for (let x = 0; x < nw; x++) {                                    // passe horizontale
    const a = x * sx, b = a + sx, i0 = Math.floor(a), i1 = Math.min(Math.ceil(b), w);
    for (let y = 0; y < h; y++) {
      let s = 0; const r = y * w;
      for (let i = i0; i < i1; i++) s += d[r + i] * (Math.min(b, i + 1) - Math.max(a, i));
      tmp[y * nw + x] = s / sx;
    }
  }
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++) {                                    // passe verticale
    const a = y * sy, b = a + sy, j0 = Math.floor(a), j1 = Math.min(Math.ceil(b), h);
    for (let x = 0; x < nw; x++) {
      let s = 0;
      for (let j = j0; j < j1; j++) s += tmp[j * nw + x] * (Math.min(b, j + 1) - Math.max(a, j));
      out[y * nw + x] = s / sy;
    }
  }
  const u = new Uint8Array(nw * nh);
  for (let i = 0; i < u.length; i++) u[i] = Math.min(255, Math.max(0, Math.round(out[i])));
  return image(nw, nh, u);
}

function mediane(im) {                             // numpy.median
  const hist = new Float64Array(256);
  for (let i = 0; i < im.d.length; i++) hist[im.d[i]]++;
  return percentileEntiers(hist, im.d.length, 50);
}

/** letterbox : image -> entrée du réseau (Float32, /255) + transformation. */
export function letterbox(im, [L, H] = TAILLE_ENTREE) {
  const s = Math.min(L / im.w, H / im.h);
  const nw = Math.round(im.w * s), nh = Math.round(im.h * s);
  const r = (nw === im.w && nh === im.h) ? im : redimAire(im, nw, nh);
  const dx = Math.floor((L - nw) / 2), dy = Math.floor((H - nh) / 2);
  const fond = Math.trunc(mediane(im));
  const x = new Float32Array(L * H).fill(fond / 255);
  for (let y = 0; y < nh; y++) for (let i = 0; i < nw; i++) x[(y + dy) * L + i + dx] = r.d[y * nw + i] / 255;
  return { x, t: { echelle: s, dx, dy } };
}
const versImage = (t, p) => p.map(([x, y]) => [(x - t.dx) / t.echelle, (y - t.dy) / t.echelle]);
const versReseau = (t, p) => p.map(([x, y]) => [x * t.echelle + t.dx, y * t.echelle + t.dy]);

/** cv2.warpAffine (bilinéaire). A : image -> sortie. bord « replicate » ou valeur constante. */
export function warpAffine(im, A, W, H, bord = "replicate") {
  const inv = inverser(A), { w, h, d } = im, out = new Uint8Array(W * H);
  const [[a, b, c], [e, f, g]] = inv;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sx = a * x + b * y + c, sy = e * x + f * y + g;
    if (bord === "replicate") { sx = Math.min(Math.max(sx, 0), w - 1); sy = Math.min(Math.max(sy, 0), h - 1); }
    else if (sx < -1 || sy < -1 || sx > w || sy > h) { out[y * W + x] = bord; continue; }
    const x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0;
    const px = (xx, yy) => (xx < 0 || yy < 0 || xx >= w || yy >= h) ? (bord === "replicate" ? d[Math.min(Math.max(yy, 0), h - 1) * w + Math.min(Math.max(xx, 0), w - 1)] : bord) : d[yy * w + xx];
    const v = (1 - fy) * ((1 - fx) * px(x0, y0) + fx * px(x0 + 1, y0)) + fy * ((1 - fx) * px(x0, y0 + 1) + fx * px(x0 + 1, y0 + 1));
    out[y * W + x] = Math.round(v);
  }
  return image(W, H, out);
}

/** Rotation par quarts de tour (sens horaire) puis miroir horizontal. */
export function orienter(im, quarts, miroir) {
  const { w, h, d } = im;
  const W = quarts % 2 ? h : w, H = quarts % 2 ? w : h, out = new Uint8Array(w * h);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const xx = miroir ? W - 1 - x : x;
    let sx, sy;
    if (quarts === 0) { sx = xx; sy = y; }
    else if (quarts === 1) { sx = y; sy = h - 1 - xx; }          // horaire
    else if (quarts === 2) { sx = w - 1 - xx; sy = h - 1 - y; }
    else { sx = w - 1 - y; sy = xx; }                             // anti-horaire
    out[y * W + x] = d[sy * w + sx];
  }
  return image(W, H, out);
}
/** Points de l'image orientée -> photo d'origine (largeur w, hauteur h). */
export function desorienter(pts, w, h, quarts, miroir) {
  const larg = quarts % 2 ? h : w;
  return pts.map(([x0, y0]) => {
    const x = miroir ? larg - 1 - x0 : x0, y = y0;
    if (quarts === 1) return [y, h - 1 - x];
    if (quarts === 2) return [w - 1 - x, h - 1 - y];
    if (quarts === 3) return [w - 1 - y, x];
    return [x, y];
  });
}

// ------------------------------------------------------------ géométrie
export const appliquer = (M, pts) => pts.map(([x, y]) => [M[0][0] * x + M[0][1] * y + M[0][2], M[1][0] * x + M[1][1] * y + M[1][2]]);
export function inverser(M) {
  const [[a, b, c], [d, e, f]] = M, det = a * e - b * d;
  const ia = e / det, ib = -b / det, id = -d / det, ie = a / det;
  return [[ia, ib, -(ia * c + ib * f)], [id, ie, -(id * c + ie * f)]];
}
export function composer(A, B) {           // A ∘ B (B d'abord)
  return [[A[0][0] * B[0][0] + A[0][1] * B[1][0], A[0][0] * B[0][1] + A[0][1] * B[1][1], A[0][0] * B[0][2] + A[0][1] * B[1][2] + A[0][2]],
          [A[1][0] * B[0][0] + A[1][1] * B[1][0], A[1][0] * B[0][1] + A[1][1] * B[1][1], A[1][0] * B[0][2] + A[1][1] * B[1][2] + A[1][2]]];
}
const moyenne2 = p => { let x = 0, y = 0; for (const q of p) { x += q[0]; y += q[1]; } return [x / p.length, y / p.length]; };

/** Similitude (rotation + échelle + translation, sans miroir) src -> dst, moindres carrés. */
export function similitude(src, dst) {
  const [msx, msy] = moyenne2(src), [mdx, mdy] = moyenne2(dst);
  let a = 0, b = 0, v = 0;
  for (let i = 0; i < src.length; i++) {
    const sx = src[i][0] - msx, sy = src[i][1] - msy, dx = dst[i][0] - mdx, dy = dst[i][1] - mdy;
    a += sx * dx + sy * dy; b += sx * dy - sy * dx; v += sx * sx + sy * sy;
  }
  const r = Math.hypot(a, b), c = r ? a / r : 1, s = r ? b / r : 0, k = v > 0 ? r / v : 1;
  return [[k * c, -k * s, mdx - k * (c * msx - s * msy)], [k * s, k * c, mdy - k * (s * msx + c * msy)]];
}

/** Affine exacte envoyant 3 points sur 3 points (cv2.getAffineTransform). */
export function affine3(src, dst) {
  const [[x1, y1], [x2, y2], [x3, y3]] = src;
  const det = x1 * (y2 - y3) - y1 * (x2 - x3) + (x2 * y3 - x3 * y2);
  const res = [[0, 0, 0], [0, 0, 0]];
  for (let r = 0; r < 2; r++) {
    const [u1, u2, u3] = [dst[0][r], dst[1][r], dst[2][r]];
    res[r][0] = (u1 * (y2 - y3) - y1 * (u2 - u3) + (u2 * y3 - u3 * y2)) / det;
    res[r][1] = (x1 * (u2 - u3) - u1 * (x2 - x3) + (x2 * u3 - x3 * u2)) / det;
    res[r][2] = (x1 * (y2 * u3 - y3 * u2) - y1 * (x2 * u3 - x3 * u2) + u1 * (x2 * y3 - x3 * y2)) / det;
  }
  return res;
}

export function transformationRecadrage(M, cadrage) {
  const coins = appliquer(M, cadrage.rectangle), [w, h] = cadrage.taille;
  return affine3(coins.slice(0, 3), [[0, 0], [w, 0], [w, h]]);
}
export function fenetresZoom(L, H, part = 0.6) {
  const fw = Math.trunc(L * part), fh = Math.trunc(H * part);
  const xs = [0, Math.floor((L - fw) / 2), L - fw], ys = [0, Math.floor((H - fh) / 2), H - fh], f = [];
  for (const y of ys) for (const x of xs) f.push([x, y, x + fw, y + fh]);
  return f;
}
const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
function plusGrandeDistance(p) { let m = 0; for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) m = Math.max(m, dist(p[i], p[j])); return m; }

/** RANSAC exhaustif sur les paires de points sûrs : similitude forme moyenne -> image. */
export function estimerPose(coords, conf, cadrage, seuilConf = 0.2, tolerance = 0.06) {
  const forme = cadrage.forme_moyenne, longRef = plusGrandeDistance(forme);
  const cand = []; conf.forEach((c, i) => { if (c >= seuilConf) cand.push(i); });
  let meilleur = null, retenus = [], scoreMin = Infinity;
  for (let a = 0; a < cand.length; a++) for (let b = a + 1; b < cand.length; b++) {
    const i = cand[a], j = cand[b];
    const M = similitude([forme[i], forme[j]], [coords[i], coords[j]]);
    const ech = Math.sqrt(Math.abs(M[0][0] * M[1][1] - M[0][1] * M[1][0]));
    if (ech < 1e-6) continue;
    const proj = appliquer(M, cand.map(k => forme[k]));
    const ok = [], tol = tolerance * longRef * ech; let s = 0;
    cand.forEach((k, n) => { const e = dist(proj[n], coords[k]); if (e < tol) { ok.push(k); s += e; } });
    const score = s / (longRef * ech);
    if (ok.length > retenus.length || (ok.length === retenus.length && score < scoreMin)) { meilleur = M; retenus = ok; scoreMin = score; }
  }
  if (!meilleur || retenus.length < 3) return [null, retenus];
  return [similitude(retenus.map(k => forme[k]), retenus.map(k => coords[k])), retenus];
}

// ------------------------------------------------------------ cartes de chaleur
function decalage(g, c, d) {
  const eps = 1e-6, lg = Math.log(Math.max(g, eps)), lc = Math.log(Math.max(c, eps)), ld = Math.log(Math.max(d, eps));
  const den = lg - 2 * lc + ld;
  if (den >= 0) return 0;
  return Math.min(0.5, Math.max(-0.5, 0.5 * (lg - ld) / den));
}
/** cartes : Float32Array (19·H·W) -> {coords, conf}. */
export function decoderCartes(cartes, W, H, n = 19) {
  const coords = [], conf = [];
  for (let k = 0; k < n; k++) {
    const o = k * W * H; let im = 0, vm = -Infinity;
    for (let i = 0; i < W * H; i++) if (cartes[o + i] > vm) { vm = cartes[o + i]; im = i; }
    const y0 = Math.floor(im / W), x0 = im % W;
    const v = (x, y) => cartes[o + y * W + x];
    const dx = (x0 > 0 && x0 < W - 1) ? decalage(v(x0 - 1, y0), vm, v(x0 + 1, y0)) : 0;
    const dy = (y0 > 0 && y0 < H - 1) ? decalage(v(x0, y0 - 1), vm, v(x0, y0 + 1)) : 0;
    coords.push([x0 + dx, y0 + dy]); conf.push(vm);
  }
  return { coords, conf };
}

// ------------------------------------------------------------ détection des 19 points
/** inferer(x Float32Array 1·1·H·W) -> Promise<Float32Array 19·H·W> */
export async function cartes(im, inferer) {
  const { x, t } = letterbox(im);
  return { c: await inferer(x), t };
}
async function passe(im, inferer) {
  const { c, t } = await cartes(im, inferer);
  const r = decoderCartes(c, ...TAILLE_ENTREE);
  return { coords: versImage(t, r.coords), conf: r.conf };
}
const recadrer = (im, A, cadrage) => warpAffine(im, A, cadrage.taille[0], cadrage.taille[1], "replicate");
function sousImage(im, x0, y0, x1, y1) {
  const w = x1 - x0, h = y1 - y0, d = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) d.set(im.d.subarray((y + y0) * im.w + x0, (y + y0) * im.w + x1), y * w);
  return image(w, h, d);
}

/** detecter_auto : passe 1 (photo entière, puis sous-fenêtres), passes 2, passe finale contrainte. */
export async function detecterAuto(im, cadrage, inferer, { affinages = 2, rayon = 0.06, seuilDouteux = 0.3, zoom = true, depart = null, minRetenus = 6 } = {}) {
  let { coords, conf } = depart || await passe(im, inferer);
  let [M, retenus] = estimerPose(coords, conf, cadrage);
  if (zoom && (!M || retenus.length < minRetenus)) {
    for (const [x0, y0, x1, y1] of fenetresZoom(im.w, im.h)) {
      const r = await passe(sousImage(im, x0, y0, x1, y1), inferer);
      const [M2, r2] = estimerPose(r.coords.map(([x, y]) => [x + x0, y + y0]), r.conf, cadrage);
      if (M2 && r2.length > retenus.length) { M = M2; retenus = r2; }
    }
  }
  if (!M) return { coords, conf, localisee: false, passe1: 0, douteux: coords.map(() => true) };
  const passe1 = retenus.length;
  for (let i = 0; i < affinages; i++) {
    const A = transformationRecadrage(M, cadrage);
    const r = await passe(recadrer(im, A, cadrage), inferer);
    coords = appliquer(inverser(A), r.coords); conf = r.conf;
    const [Mn] = estimerPose(coords, conf, cadrage);
    if (!Mn) break;
    M = Mn;
  }
  const A = transformationRecadrage(M, cadrage);
  const { c, t } = await cartes(recadrer(im, A, cadrage), inferer);
  const [W, H] = TAILLE_ENTREE;
  const attendu = versReseau(t, appliquer(A, appliquer(M, cadrage.forme_moyenne)));
  const r2 = (rayon * plusGrandeDistance(attendu)) ** 2;
  for (let k = 0; k < 19; k++) {
    const [ax, ay] = attendu[k], o = k * W * H;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x - ax) ** 2 + (y - ay) ** 2 > r2) c[o + y * W + x] = 0;
  }
  const dec = decoderCartes(c, W, H);
  coords = appliquer(inverser(A), versImage(t, dec.coords));
  return { coords, conf: dec.conf, localisee: true, passe1, douteux: dec.conf.map(v => v < seuilDouteux) };
}

/** Rectangle de l'aile dans la photo (avant la détection) : pixels nettement plus sombres que le
 *  fond, sur une version réduite, plus grande tache après dilatation. null si rien de net, ou si
 *  l'aile occupe déjà presque toute la photo. */
export function cadrerAile(im, cote = 320, seuil = 165) {
  const f = Math.min(1, cote / Math.max(im.w, im.h));
  const p = f < 1 ? redimAire(im, Math.max(1, Math.round(im.w * f)), Math.max(1, Math.round(im.h * f))) : im;
  const { w, h, d } = p;
  let m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) m[i] = d[i] < seuil ? 1 : 0;
  for (let it = 0; it < 3; it++) {                       // dilatation 3x3 : relie les nervures
    const n = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!m[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h) n[yy * w + xx] = 1;
      }
    }
    m = n;
  }
  const etiq = new Int32Array(w * h), pile = [];
  let meilleur = null;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || etiq[s]) continue;
    let n = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, bord = false;
    etiq[s] = 1; pile.push(s);
    while (pile.length) {
      const q = pile.pop(), x = q % w, y = (q - x) / w;
      n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) bord = true;
      for (const r of [q - 1, q + 1, q - w, q + w]) {
        if (r < 0 || r >= m.length || (r === q - 1 && x === 0) || (r === q + 1 && x === w - 1)) continue;
        if (m[r] && !etiq[r]) { etiq[r] = 1; pile.push(r); }
      }
    }
    if (!meilleur || n > meilleur.n) meilleur = { n, x0, y0, x1, y1, bord };
  }
  if (!meilleur) return null;
  const bw = meilleur.x1 - meilleur.x0 + 1, bh = meilleur.y1 - meilleur.y0 + 1;
  if (bw * bh > 0.6 * w * h || meilleur.n < 0.002 * w * h) return null;
  const marge = 0.3 * Math.max(bw, bh);
  const X0 = Math.max(0, Math.floor((meilleur.x0 - marge) / f)), Y0 = Math.max(0, Math.floor((meilleur.y0 - marge) / f));
  const X1 = Math.min(im.w, Math.ceil((meilleur.x1 + 1 + marge) / f)), Y1 = Math.min(im.h, Math.ceil((meilleur.y1 + 1 + marge) / f));
  if ((X1 - X0) * (Y1 - Y0) > 0.7 * im.w * im.h) return null;
  return [X0, Y0, X1, Y1];
}

/** Aile placée dans la photo retournée -> même aile dans l'autre sens (symétrie autour de son grand axe). */
function retournerSurAxe(q, largeur) {
  const p = q.map(([x, y]) => [largeur - 1 - x, y]), c = moyenne2(p), X = p.map(([x, y]) => [x - c[0], y - c[1]]);
  let sxx = 0, sxy = 0, syy = 0;
  for (const [x, y] of X) { sxx += x * x; sxy += x * y; syy += y * y; }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), u = [Math.cos(ang), Math.sin(ang)];   // grand axe
  return X.map(([x, y]) => { const s = x * u[0] + y * u[1]; return [c[0] + 2 * s * u[0] - x, c[1] + 2 * s * u[1] - y]; });
}
const meilleureNote = (a, b) => { const i = a.findIndex((v, k) => v !== b[k]); return i >= 0 && a[i] > b[i]; };

/** Recherche lente (detecter_partout d'ApiMorpho PC) : photo tournée par pas de 45° (et retournée),
 *  chaque aile trouvée est mesurée de près et jugée par juge(res) ; on garde la meilleure, et on
 *  s'arrête dès que assez(note). Deux niveaux : image entière sous les 16 orientations, puis fenêtres
 *  de 60 % (grille 3 x 3). Pour les photos au microscope où plusieurs ailes se chevauchent. */
export async function chercherAileEntiere(im, cadrage, inferer, juge, assez, { minPoints = 4, progression = () => {} } = {}) {
  const w0 = im.w, h0 = im.h, essayees = { false: [], true: [] }, total = 16 * 10, retournee = orienter(im, 0, true), vues = new Map();
  const miroirPts = p => p.map(([x, y]) => [w0 - 1 - x, y]);
  const vue = (angle, miroir) => {
    const cle = angle + (miroir ? "m" : "");
    if (!vues.has(cle)) {
      const src = miroir ? retournee : im;
      const t = angle * Math.PI / 180, a = Math.cos(t), b = Math.sin(t), cx = w0 / 2, cy = h0 / 2;
      const W = angle ? Math.trunc(h0 * Math.abs(b) + w0 * Math.abs(a)) : w0, H = angle ? Math.trunc(h0 * Math.abs(a) + w0 * Math.abs(b)) : h0;
      const R = [[a, b, (1 - a) * cx - b * cy + W / 2 - w0 / 2], [-b, a, b * cx + (1 - a) * cy + H / 2 - h0 / 2]];
      vues.set(cle, { tournee: angle ? warpAffine(src, R, W, H, 0) : src, Ri: angle ? inverser(R) : null });
    }
    return vues.get(cle);
  };
  let meilleur = null, n = 0;
  for (const niveau of [(W, H) => [[0, 0, W, H]], (W, H) => fenetresZoom(W, H)])
    for (let angle = 0; angle < 360; angle += 45) for (const miroir of [false, true]) {
      const { tournee, Ri } = vue(angle, miroir), W = tournee.w, H = tournee.h;
      for (const [x0, y0, x1, y1] of niveau(W, H)) {
        const entiere = !x0 && !y0 && x1 === W && y1 === H;
        const r = await passe(entiere ? tournee : sousImage(tournee, x0, y0, x1, y1), inferer);
        progression(Math.min(++n, total), total);
        const cr = r.coords.map(([x, y]) => [x + x0, y + y0]);
        const [Mp, ret] = estimerPose(cr, r.conf, cadrage);
        if (!Mp || ret.length < minPoints) continue;     // seuil bas : une aile vue de loin parmi d'autres
        const co = Ri ? appliquer(Ri, cr) : cr;          // photo non tournée (encore retournée si miroir)
        // aile droite ou gauche ? on la mesure dans le sens où elle a été vue, puis dans l'autre
        const [M0, ret0] = estimerPose(co, r.conf, cadrage);
        if (!M0 || ret0.length < minPoints) continue;
        for (const sens of [miroir, !miroir]) {
          // autre sens : même place, même taille, même grand axe, aile retournée autour de cet axe
          const M = sens === miroir ? M0 : similitude(cadrage.forme_moyenne, retournerSurAxe(appliquer(M0, cadrage.forme_moyenne), w0));
          const pts = sens === miroir ? co : appliquer(M, cadrage.forme_moyenne);
          const confDepart = sens === miroir ? r.conf : pts.map(() => 1);
          const forme = appliquer(M, cadrage.forme_moyenne);
          let centre = moyenne2(forme);
          if (sens) centre = [w0 - 1 - centre[0], centre[1]];
          const rayon = 0.1 * plusGrandeDistance(forme);   // ailes qui se chevauchent : centres parfois proches
          if (essayees[sens].some(e => dist(centre, e) < rayon)) continue;
          const d = await detecterAuto(sens ? retournee : im, cadrage, inferer, { depart: { coords: pts, conf: confDepart }, minRetenus: minPoints, zoom: false });
          const coords = sens ? miroirPts(d.coords) : d.coords;
          essayees[sens].push(centre, moyenne2(coords));
          const res = { ...d, coords, miroir: sens }, note = juge(res);
          if (!meilleur || meilleureNote(note, meilleur.note)) meilleur = { note, res };
          if (assez(note)) return meilleur;
        }
      }
    }
  return meilleur;
}

/** Pour chaque point, part du voisinage occupée par le noir autour du champ du microscope (1 : hors
 *  de la photo). im : photo normalisée. Le noir est une grande zone sombre reliée au bord de la photo ;
 *  les nervures, fines, sont effacées par une ouverture ; une tache sombre dans l'aile ne touche pas le bord. */
export function partNoirAutour(im, points, seuil = 60) {   // 60 : le noir du microscope, normalisé, va jusqu'à 45-50
  const f = Math.min(1, 800 / Math.max(im.w, im.h)), w = Math.max(1, Math.round(im.w * f)), h = Math.max(1, Math.round(im.h * f));
  const p = f < 1 ? redimAire(im, w, h) : im, noir = new Uint8Array(w * h);
  // normaliser a repeint en couleur de fond (218) les lignes et colonnes entièrement noires du bord
  // (au-dessus et au-dessous du cercle du microscope) : elles comptent comme noir
  const remplies = bandesBord(im, v => v === 218);
  for (let i = 0; i < noir.length; i++) noir[i] = p.d[i] < seuil ? 1 : 0;
  if (remplies) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
    if (remplies[Math.min(im.h - 1, Math.trunc(y / f)) * im.w + Math.min(im.w - 1, Math.trunc(x / f))]) noir[y * w + x] = 1;
  const rk = Math.max(4.5, 0.015 * Math.min(w, h));
  const ouvert = dilaterDisque(eroderDisque(noir, w, h, rk), w, h, rk);
  const { etiq } = etiqueter(ouvert, w, h), auBord = new Set();
  for (let x = 0; x < w; x++) { auBord.add(etiq[x]); auBord.add(etiq[(h - 1) * w + x]); }
  for (let y = 0; y < h; y++) { auBord.add(etiq[y * w]); auBord.add(etiq[y * w + w - 1]); }
  auBord.delete(0);
  const fond = new Uint8Array(w * h);
  for (let i = 0; i < fond.length; i++) fond[i] = auBord.has(etiq[i]) ? 1 : 0;
  const r = Math.max(4, Math.floor(0.015 * Math.max(w, h)));
  return points.map(([x, y]) => {
    const xi = Math.round(x * f), yi = Math.round(y * f);
    if (xi < 0 || yi < 0 || xi >= w || yi >= h) return 1;
    let s = 0, n = 0;
    for (let v = Math.max(0, yi - r); v <= Math.min(h - 1, yi + r); v++) for (let u = Math.max(0, xi - r); u <= Math.min(w - 1, xi + r); u++) { s += fond[v * w + u]; n++; }
    return s / n;
  });
}
export const SEUIL_BORD = 0.05;   // point dont le voisinage touche le noir autour du cercle
/** Numéros (1..19) des points hors de la photo ou dans le noir autour du champ (aile coupée). */
export const pointsHorsChamp = (im, points, part = 0.65) => partNoirAutour(im, points).flatMap((v, k) => v > part ? [k + 1] : []);
/** Numéros des points tout au bord du champ du microscope (aile peut-être coupée juste là) : à vérifier. */
export const pointsAuBord = (im, points, bas = SEUIL_BORD, haut = 0.65) => partNoirAutour(im, points).flatMap((v, k) => v > bas && v <= haut ? [k + 1] : []);

/** Analyse d'une photo : recadrage sur l'aile, recherche du sens (rotations, miroir) par une
 *  passe rapide, puis les 19 points dans les sens les plus prometteurs. */
export async function analyserPhoto(im, cadrage, inferer, { maxDouteux = 6, progression = () => {}, recadrage = true, lente = false } = {}) {
  const cadre = recadrage ? cadrerAile(im) : null;
  const sub = cadre ? sousImage(im, ...cadre) : im, [ox, oy] = cadre ? cadre : [0, 0];
  // l'aile est allongée : si le cadre l'est aussi, seuls les sens qui la couchent sont plausibles
  const rapport = Math.max(sub.w, sub.h) / Math.min(sub.w, sub.h);
  const couchants = sub.h > sub.w ? [1, 3] : [0, 2], autres = sub.h > sub.w ? [0, 2] : [1, 3];
  const groupes = rapport >= 1.25 ? [couchants, autres] : [[...couchants, ...autres]];
  const essais = [];
  let n = 0, total = 8 + 3;
  for (const groupe of groupes) {                      // passe rapide : image entière seulement
    for (const quarts of groupe) for (const miroir of [false, true]) {
      const vue = orienter(sub, quarts, miroir), r = await passe(vue, inferer);
      const [M, ret] = estimerPose(r.coords, r.conf, cadrage);
      const confRet = ret.length ? ret.reduce((s, k) => s + r.conf[k], 0) / ret.length : 0;
      essais.push({ quarts, miroir, vue, r, M, note: [M ? 1 : 0, ret.length, confRet] });
      progression(++n, total);
    }
    if (essais.some(e => e.M && e.note[1] >= 4)) break;  // un sens plausible : inutile d'essayer les autres
  }
  total = n + 3;
  essais.sort((a, b) => (b.note[0] - a.note[0]) || (b.note[1] - a.note[1]) || (b.note[2] - a.note[2]));
  let meilleur = null;
  for (const e of essais.slice(0, 4)) {                 // détection complète, du sens le plus prometteur au moins
    const r = await detecterAuto(e.vue, cadrage, inferer, { depart: e.M ? e.r : null, minRetenus: e.M ? 4 : 6 });
    const nd = r.douteux.filter(Boolean).length, cm = r.conf.reduce((s, v) => s + v, 0) / 19;
    const possible = ecartForme(r.coords, cadrage.forme_moyenne) <= SEUIL_FORME ? 1 : 0;
    const note = [r.localisee ? 1 : 0, possible, -nd, cm];
    const i = meilleur ? note.findIndex((v, k) => v !== meilleur.note[k]) : -1;
    if (!meilleur || (i >= 0 && note[i] > meilleur.note[i]))
      meilleur = { note, e, r };
    progression(Math.min(++n, total), total);
    if (r.localisee && possible && nd <= 3) break;
    total += 3;
  }
  const { e } = meilleur;
  let r = meilleur.r, miroir = e.miroir;
  let points = desorienter(r.coords, sub.w, sub.h, e.quarts, e.miroir).map(([x, y]) => [x + ox, y + oy]);
  if (lente) {
    // aile non trouvée, coupée ou mélangée avec une voisine : chercher toutes les ailes de la photo
    const juge = d => {
      if (!d.localisee) return [0, 0, 0, -19, -19];
      const f = partNoirAutour(im, d.coords);
      return [1, f.some(v => v > 0.65) ? 0 : 1, ecartForme(d.coords, cadrage.forme_moyenne) <= SEUIL_FORME && !pointsConfondus(d.coords, cadrage.forme_moyenne).some(([i, j]) => j >= 16) ? 1 : 0,
              -f.filter(v => v > SEUIL_BORD && v <= 0.65).length, -d.douteux.filter(Boolean).length];
    };
    const assez = nt => nt[0] && nt[1] && nt[2] && nt[3] === 0 && -nt[4] <= maxDouteux;
    const avant = juge({ ...r, coords: points });
    if (!assez(avant)) {
      const trouve = await chercherAileEntiere(im, cadrage, inferer, juge, assez, { progression });
      if (trouve && meilleureNote(trouve.note, avant)) { r = trouve.res; points = r.coords; miroir = r.miroir; }
    }
  }
  const res = { points, auto: points.map(p => p.slice()), retournee: miroir, largeur: im.w, conf: r.conf };
  if (!r.localisee) return { ...res, statut: "non_trouvee", douteux: points.map(() => true), ecartee: true, raison: "aile non trouvée sur la photo" };
  const hors = pointsHorsChamp(im, points);
  if (hors.length)              // aile coupée par le bord de la photo ou du champ du microscope
    return { ...res, statut: "auto", douteux: points.map((_, k) => hors.includes(k + 1) || r.douteux[k]), ecartee: true,
             raison: `aile incomplète : point${hors.length > 1 ? "s" : ""} ${hors.join(", ")} hors du champ de la photo` };
  if (ecartForme(points, cadrage.forme_moyenne) > SEUIL_FORME)   // points répartis sur deux ailes qui se touchent, ou aile coupée
    return { ...res, statut: "auto", douteux: points.map(() => true), ecartee: true,
             raison: "19 points sur 19 à vérifier (les points ne forment pas une aile : plusieurs ailes qui se touchent, ou aile coupée ?)" };
  // points confondus à la base ou au bout de l'aile (16 à 19) : aile coupée par le bord du cercle ;
  // ailleurs (12 et 13, 9 et 10…), plutôt un point mal placé : il passe simplement en rouge
  const toutes = pointsConfondus(points, cadrage.forme_moyenne), paires = toutes.filter(([i, j]) => j >= 16);
  if (paires.length) {          // 16, 17, 18 entassés : base de l'aile coupée par le bord du cercle
    const douteux = r.douteux.map((d, k) => d || paires.some(([i, j]) => k === i - 1 || k === j - 1));
    return { ...res, statut: "auto", douteux, ecartee: true,
             raison: `${douteux.filter(Boolean).length} points sur 19 à vérifier (points ${paires.slice(0, 3).map(([i, j]) => `${i} et ${j}`).join(", ")} confondus : base ou bout de l'aile coupé ?)` };
  }
  const bord = pointsAuBord(im, points);           // tout au bord du cercle : l'aile y est peut-être coupée
  const douteux = r.douteux.map((d, k) => d || bord.includes(k + 1) || toutes.some(([i, j]) => k === i - 1 || k === j - 1)), nd = douteux.filter(Boolean).length;
  return { ...res, statut: "auto", douteux, ecartee: nd > maxDouteux,
           raison: nd > maxDouteux ? `${nd} points sur 19 à vérifier (aile coupée, floue, abîmée ou mal éclairée ?)` : "" };
}

/** Sens de l'aile d'après ses points (aile gauche ou photo retournée) ; null si on ne peut trancher. */
export const SEUIL_CONFONDUS = 0.3;   // deux points 3 fois plus proches que d'habitude (3 ailes sur 9 548 de référence)
/** Paires de points (1..19) beaucoup plus proches que dans la forme moyenne (distances rapportées à la
 *  longueur de l'aile) : base ou bout de l'aile coupé par le bord du cercle, les points s'y entassent. */
export function pointsConfondus(points, formeMoyenne, seuil = SEUIL_CONFONDUS) {
  const n = points.length, lp = plusGrandeDistance(points) || 1, lf = plusGrandeDistance(formeMoyenne), res = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++)
    if ((dist(points[i], points[j]) / lp) / (dist(formeMoyenne[i], formeMoyenne[j]) / lf) < seuil) res.push([i + 1, j + 1]);
  return res;
}
export const SEUIL_FORME = 0.15;   // au-delà : 19 points qui ne forment pas une aile (référence : maximum 0,08)
/** Écart entre les 19 points et la forme moyenne d'une aile (taille, position, rotation et sens retirés),
 *  rapporté à la taille de l'aile. Points répartis sur deux ailes qui se touchent : environ 0,5. */
export function ecartForme(points, formeMoyenne) {
  let meilleur = Infinity;
  for (const q of [points, points.map(([x, y]) => [-x, y])]) {
    const mx = q.reduce((s, p) => s + p[0], 0) / q.length, my = q.reduce((s, p) => s + p[1], 0) / q.length;
    const taille = Math.sqrt(q.reduce((s, p) => s + (p[0] - mx) ** 2 + (p[1] - my) ** 2, 0)) + 1e-9;
    const P = appliquer(similitude(formeMoyenne, q), formeMoyenne);
    meilleur = Math.min(meilleur, Math.sqrt(P.reduce((s, p, i) => s + (p[0] - q[i][0]) ** 2 + (p[1] - q[i][1]) ** 2, 0)) / taille);
  }
  return meilleur;
}
export function enMiroir(points, largeur, formeMoyenne, net = 0.8) {
  const q = points.map(([x, y]) => [largeur - 1 - x, y]);
  const ecart = r => { const P = appliquer(similitude(formeMoyenne, r), formeMoyenne); let s = 0; P.forEach((p, i) => { s += (p[0] - r[i][0]) ** 2 + (p[1] - r[i][1]) ** 2; }); return Math.sqrt(s); };
  const eTel = ecart(points), eMir = ecart(q);
  if (Math.min(eTel, eMir) > net * Math.max(eTel, eMir)) return null;
  return eMir < eTel;
}
export const pointsAnalyse = a => a.retournee ? a.points.map(([x, y]) => [a.largeur - 1 - x, y]) : a.points;

/** Vue alignée (comme le programme PC) : aile horizontale, pointe à gauche, même cadrage. */
export function transformationVue(aile, cadrage, marge = [0.08, 0.16]) {
  const M = similitude(cadrage.forme_moyenne, pointsAnalyse(aile));
  const A = transformationRecadrage(M, cadrage);
  const F = aile.retournee ? [[-1, 0, aile.largeur - 1], [0, 1, 0]] : [[1, 0, 0], [0, 1, 0]];
  let V = composer(A, F);
  const ech = Math.sqrt(Math.abs(V[0][0] * V[1][1] - V[0][1] * V[1][0]));
  const k = ech < 1 ? 1 / ech : 1, [w, h] = cadrage.taille;
  V = V.map(r => r.map(v => v * k));
  V[0][2] += marge[0] * w * k; V[1][2] += marge[1] * h * k;
  return { V, W: Math.round(w * k * (1 + 2 * marge[0])), H: Math.round(h * k * (1 + 2 * marge[1])) };
}

// ------------------------------------------------------------ classement des sous-espèces
function normaliserForme(f) {
  const [mx, my] = moyenne2(f); let s = 0;
  const c = f.map(([x, y]) => { const p = [x - mx, y - my]; s += p[0] ** 2 + p[1] ** 2; return p; });
  s = Math.sqrt(s); return c.map(([x, y]) => [x / s, y / s]);
}
/** Procruste orthogonal sans réflexion vers la référence (normalisée). */
function alignerSur(f, ref) {
  const x = normaliserForme(f); let a = 0, b = 0;
  for (let i = 0; i < x.length; i++) { a += x[i][0] * ref[i][0] + x[i][1] * ref[i][1]; b += x[i][0] * ref[i][1] - x[i][1] * ref[i][0]; }
  const r = Math.hypot(a, b) || 1, c = a / r, s = b / r;
  return x.map(([u, v]) => [c * u - s * v, s * u + c * v]);
}
export const SEUIL_ABERRANT = 6;   // 0,1 % des ailes des colonies de référence (Oberursel) le dépassent
/** Ailes dont un point est très loin de sa place dans la forme moyenne de la colonie (contrôle
 *  « Outliers » d'IdentiFly) : [[indice de l'aile, numéro du point 1..19, rapport]], du pire au moins grave. */
export function ailesAberrantes(formes, seuil = SEUIL_ABERRANT, minAiles = 8) {
  const n = formes.length;
  if (n < minAiles) return [];
  const moyForme = F => F[0].map((_, j) => [F.reduce((s, f) => s + f[j][0], 0) / n, F.reduce((s, f) => s + f[j][1], 0) / n]);
  let ref = normaliserForme(moyForme(formes)), al = formes;
  for (let it = 0; it < 3; it++) { al = formes.map(f => alignerSur(f, ref)); ref = normaliserForme(moyForme(al)); }
  const ecart = al.map(f => f.map((p, j) => Math.hypot(p[0] - ref[j][0], p[1] - ref[j][1])));
  const med = ref.map((_, j) => { const v = ecart.map(e => e[j]).sort((a, b) => a - b); return (n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2) + 1e-12; });
  const res = [];
  ecart.forEach((e, i) => { const r = e.map((d, j) => d / med[j]), m = Math.max(...r); if (m > seuil) res.push([i, r.indexOf(m) + 1, m]); });
  return res.sort((a, b) => b[2] - a[2]);
}
function alignerAffine(f, ref) {
  const x = normaliserForme(f), n = x.length;
  // A (3x2) = (XᵀX)⁻¹ Xᵀ ref, X = [x y 1]
  const G = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [[0, 0], [0, 0], [0, 0]];
  for (let i = 0; i < n; i++) {
    const r = [x[i][0], x[i][1], 1];
    for (let p = 0; p < 3; p++) { for (let q = 0; q < 3; q++) G[p][q] += r[p] * r[q]; B[p][0] += r[p] * ref[i][0]; B[p][1] += r[p] * ref[i][1]; }
  }
  const Gi = inverse3(G), A = [0, 1, 2].map(p => [0, 1].map(c => Gi[p][0] * B[0][c] + Gi[p][1] * B[1][c] + Gi[p][2] * B[2][c]));
  return x.map(([u, v]) => [u * A[0][0] + v * A[1][0] + A[2][0], u * A[0][1] + v * A[1][1] + A[2][1]]);
}
function inverse3(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C;
  return [[A / det, -(b * i - c * h) / det, (b * f - c * e) / det],
          [B / det, (a * i - c * g) / det, -(a * f - c * d) / det],
          [C / det, -(a * h - b * g) / det, (a * e - b * d) / det]];
}
function etirementAile(f, ref) {                 // rapport des axes de l'affine ref -> aile
  const n = ref.length, G = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], B = [[0, 0], [0, 0], [0, 0]];
  for (let i = 0; i < n; i++) {
    const r = [ref[i][0], ref[i][1], 1];
    for (let p = 0; p < 3; p++) { for (let q = 0; q < 3; q++) G[p][q] += r[p] * r[q]; B[p][0] += r[p] * f[i][0]; B[p][1] += r[p] * f[i][1]; }
  }
  const Gi = inverse3(G), A = [0, 1].map(p => [0, 1].map(c => Gi[p][0] * B[0][c] + Gi[p][1] * B[1][c] + Gi[p][2] * B[2][c]));
  const [[a, c], [b, d]] = A;                    // L = Aᵀ (2x2)
  const s1 = a * a + b * b + c * c + d * d, det = Math.abs(a * d - b * c);
  const r = Math.sqrt(Math.max(s1 * s1 / 4 - det * det, 0));
  const g = Math.sqrt(s1 / 2 + r), p = Math.sqrt(Math.max(s1 / 2 - r, 1e-30));
  return g / p;
}
const projeter = (vec, moy, axes) => axes.map(ax => { let s = 0; for (let i = 0; i < vec.length; i++) s += (vec[i] - moy[i]) * ax[i]; return s; });
const mahalanobis = (e, P) => { let s = 0; for (let i = 0; i < e.length; i++) { let t = 0; for (let j = 0; j < e.length; j++) t += P[i][j] * e[j]; s += e[i] * t; } return s; };

export class Classifieur {
  constructor(json) { Object.assign(this, json); }
  espace(formes) {
    return formes.map(f => projeter(alignerSur(this.points.map(k => f[k]), this.procruste_moyenne).flat(), this.pca_moyenne, this.pca_axes));
  }
  probas(z) {
    return z.map(v => {
      const s = this.lda_coef.map((c, k) => c.reduce((t, ci, i) => t + ci * v[i], this.lda_intercept[k]));
      const m = Math.max(...s), e = s.map(x => Math.exp(x - m)), t = e.reduce((a, b) => a + b, 0);
      return e.map(x => x / t);
    });
  }
  probasAiles(formes) { return this.probas(this.espace(formes)); }
  /** Centre, précision, seuil et distances de référence de la sous-espèce k (référence propre si elle existe). */
  reference(k) {
    const r = (this.par_classe || {})[k];
    return r ? [r.centre, r.precision, r.seuil, r.distances_reference]
             : [this.centres[k], this.precision, this.seuil, this.distances_reference];
  }
  evaluerColonie(formes) {
    const z = this.espace(formes), pr = this.probas(z), n = z.length, nc = this.classes.length;
    const moy = this.classes.map((_, k) => pr.reduce((s, p) => s + p[k], 0) / n);
    const ki = moy.indexOf(Math.max(...moy)), k = this.classes[ki];
    const zm = z[0].map((_, i) => z.reduce((s, v) => s + v[i], 0) / n);
    const [centre, precision, seuil, ref] = this.reference(k);
    const dist = mahalanobis(zm.map((v, i) => v - centre[i]), precision);
    const limite = this.facteur_limite * seuil;
    const niveau = dist <= seuil ? "typique" : dist <= limite ? "proche" : "hors";
    const votes = {};
    pr.forEach(p => { const c = this.classes[p.indexOf(Math.max(...p))]; votes[c] = (votes[c] || 0) + 1; });
    const res = { prediction: k, niveau, distance: dist, seuil, limite,
                  percentile_reference: 100 * ref.filter(d => d < dist).length / ref.length,
                  probas: Object.fromEntries(this.classes.map((c, i) => [c, moy[i]])),
                  votes: Object.fromEntries(Object.entries(votes).sort((a, b) => b[1] - a[1])),
                  par_aile: pr.map(p => [this.classes[p.indexOf(Math.max(...p))], Math.max(...p)]),
                  // forme moyenne de la colonie classée d'un bloc (méthode d'IdentiFly)
                  probas_forme_moyenne: Object.fromEntries(this.classes.map((c, i) => [c, this.probas([zm])[0][i]])),
                  aberrantes: ailesAberrantes(formes) };
    if (this.affine && this.affine.centres[k]) {
      const af = this.affine;
      const za = formes.map(f => projeter(alignerAffine(this.points.map(i => f[i]), af.moyenne).flat(), af.pca_moyenne, af.pca_axes));
      const m = za[0].map((_, i) => za.reduce((s, v) => s + v[i], 0) / n);
      res.distance_corrigee = mahalanobis(m.map((v, i) => v - af.centres[k][i]), af.precision);
      res.seuil_corrige = af.seuil;
    }
    if (this.etirement) {
      res.etirement = formes.reduce((s, f) => s + etirementAile(this.points.map(i => f[i]), this.procruste_moyenne), 0) / n;
      res.seuil_etirement = this.etirement.seuil;
    }
    return res;
  }
}

// ------------------------------------------------------------ indices classiques
export const REFERENCES = {
  carnica:   { CI: [2.56, 0.40, 2.38, 2.85], HI: [1.06, 0.08, 0.97, 1.13], DsA: [4.72, 2.27, 2.19, 6.49] },
  ligustica: { CI: [2.37, 0.37, 2.08, 2.61], HI: [1.02, 0.07, 0.96, 1.06], DsA: [3.63, 2.10, 2.13, 5.56] },
  caucasia:  { CI: [2.05, 0.29, 1.81, 2.25], HI: [0.80, 0.06, 0.77, 0.84], DsA: [-2.22, 2.63, -4.84, -0.46] },
  mellifera: { CI: [1.73, 0.26, 1.57, 2.12], HI: [0.87, 0.08, 0.78, 0.99], DsA: [-3.00, 2.27, -5.67, -1.00] },
};
export const STANDARD_MELLIFERA = { CI: [1.0, 2.1], DsA: [-10.0, 0.0], HI: [0.7, 0.923] };
const VERS_EXTREME = { mellifera: { CI: -1, DsA: -1 }, carnica: { CI: 1, DsA: 1 } };

export function indicesAile(p) {
  const P = k => p[k - 1];
  const a = dist(P(2), P(4)), b = dist(P(1), P(2)), corde = dist(P(1), P(4)), haut = dist(P(3), P(6));
  const ax = [P(19)[0] - (P(7)[0] + P(8)[0]) / 2, P(19)[1] - (P(7)[1] + P(8)[1]) / 2], n = Math.hypot(...ax);
  if (Math.min(a, b, haut, n) < 1e-9) return { CI: NaN, HI: NaN, DsA: NaN };
  const u = [ax[0] / n, ax[1] / n], v = [P(5)[0] - P(3)[0], P(5)[1] - P(3)[1]];
  const long = v[0] * u[0] + v[1] * u[1], cote = Math.abs(u[0] * v[1] - u[1] * v[0]);
  return { CI: a / b, HI: corde / haut, DsA: Math.atan2(long, cote) * 180 / Math.PI };
}
export const conforme = ind => ind && ["CI", "HI", "DsA"].every(k => isFinite(ind[k])) ? Object.entries(STANDARD_MELLIFERA).every(([k, [a, b]]) => a <= ind[k] && ind[k] <= b) : null;
export function compatible(ss, cle, v) {
  const [, , bas, haut] = REFERENCES[ss][cle], sens = (VERS_EXTREME[ss] || {})[cle] || 0;
  return (v >= bas || sens < 0) && (v <= haut || sens > 0);
}
// Répartition des ailes par classe d'indice cubital (comme les éleveurs) : chez l'abeille noire, environ
// 4 % des ailes dépassent 2,2 ; nettement plus signale un apport étranger possible.
const BORNES_CI = [1.4, 1.6, 1.8, 2.0, 2.2, 2.4, 2.6, 2.8, 3.0];
export const CI_HAUT = 2.2, CI_HAUT_ATTENDU = 4, CI_HAUT_ALERTE = 10;
const virgule = x => String(x).replace(".", ",");
export function classesCI(valeurs) {
  const ci = valeurs.map(x => x.CI).filter(isFinite), b = [-Infinity, ...BORNES_CI, Infinity];
  return b.slice(0, -1).map((a, i) => ({
    classe: a === -Infinity ? `< ${virgule(b[i + 1].toFixed(1))}` : b[i + 1] === Infinity ? `≥ ${virgule(a.toFixed(1))}`
            : `${virgule(a.toFixed(1))}–${virgule(b[i + 1].toFixed(1))}`,
    n: ci.filter(x => x >= a && x < b[i + 1]).length, haut: a >= CI_HAUT }));
}
export function phraseCiHaut(res) {
  const p = res.ci_haut_pct;
  const suite = p > 50 ? "la plupart des ailes sont hors de la plage de l'abeille noire"
              : p > CI_HAUT_ALERTE ? "à surveiller : apport étranger possible" : "normal pour l'abeille noire";
  return `Ailes à CI > 2,2 : ${p.toFixed(0)} % (abeille noire : environ ${CI_HAUT_ATTENDU} %) — ${suite}`;
}
// Risque qu'une hybridation ne se voie pas à l'indice cubital moyen, d'après Fresnaye J. (1965),
// Annales de l'Abeille 8 : 271-283 (abeille noire française, CI moyen 1,70).
const RISQUE_FRESNAYE = [[1.72, null], [1.76, 7], [1.80, 12], [1.84, 14], [1.88, 16], [1.92, 33], [1.96, 50]];
export function phraseFresnaye(res) {
  const ci = res.CI.moyenne;
  if (!isFinite(ci)) return "";
  const c = virgule(ci.toFixed(2));
  for (const [borne, r] of RISQUE_FRESNAYE)
    if (ci < borne) return r === null ? `Indice cubital ${c} : risque d'hybridation non visible très faible (Fresnaye 1965)`
                                      : `Indice cubital ${c} : risque d'hybridation non visible d'environ ${r} % (Fresnaye 1965)`;
  return `Indice cubital ${c} : au-delà des colonies noires pures étudiées par Fresnaye (1965), hybridation probable`;
}
export function resumer(valeurs) {
  const v = valeurs.filter(x => ["CI", "HI", "DsA"].every(k => isFinite(x[k])));
  if (!v.length) return null;
  const res = { n: v.length };
  for (const k of ["CI", "HI", "DsA"]) {
    const t = v.map(x => x[k]), m = t.reduce((a, b) => a + b, 0) / t.length;
    const sd = t.length > 1 ? Math.sqrt(t.reduce((s, x) => s + (x - m) ** 2, 0) / (t.length - 1)) : 0;
    res[k] = { moyenne: m, ecart_type: sd, min: Math.min(...t), max: Math.max(...t),
               dans_plage: Object.keys(REFERENCES).filter(s => REFERENCES[s][k][2] <= m && m <= REFERENCES[s][k][3]) };
  }
  res.DsA_negatif = 100 * v.filter(x => x.DsA < 0).length / v.length;
  res.classes_ci = classesCI(v);
  res.ci_haut_pct = 100 * v.filter(x => x.CI > CI_HAUT).length / v.length;
  res.conformes = v.filter(x => conforme(x)).length;
  res.conformes_pct = 100 * res.conformes / v.length;
  res.compatibles = Object.keys(REFERENCES).filter(s => ["CI", "HI", "DsA"].every(k => compatible(s, k, res[k].moyenne)));
  return res;
}

// ------------------------------------------------------------ verdict nuancé
// B = Buckfast : lignée d'élevage, seulement si le classifieur a une classe « buckfast »
const LIGNEES = { mellifera: "M", carnica: "C", ligustica: "C", caucasia: "O", buckfast: "B" };
export const EXPLICATIONS = {
  typique: "Forme typique de cette sous-espèce.",
  proche: "Un peu au-delà du seuil : probablement cette sous-espèce, à confirmer (plus d'ailes, photos à vérifier, légère hybridation possible).",
  probable: "Presque toutes les ailes et les trois indices classiques désignent cette sous-espèce, mais la forme d'ensemble s'écarte des colonies de référence : photos un peu déformées (prises de biais ?) ou population locale différente des références. À confirmer.",
  hybride: "Les ailes se partagent entre la lignée M (mellifera) et la lignée C (carnica, ligustica) : croisement probable (une Buckfast donne aussi ce résultat). Seul un test ADN peut le confirmer avec certitude.",
  hybride_buckfast: "Les ailes se partagent entre le type mellifera et le type Buckfast : croisement probable avec des abeilles Buckfast. Seul un test ADN peut le confirmer avec certitude.",
  hors: "Ne ressemble à aucune des 4 sous-espèces de référence : hybride, Buckfast, autre sous-espèce, ou photos à revoir.",
};
export function partsLignees(votes) {
  const n = Object.values(votes).reduce((a, b) => a + b, 0), p = { M: 0, C: 0, O: 0, B: 0 };
  for (const [s, k] of Object.entries(votes)) p[LIGNEES[s] || "O"] += n ? k / n : 0;
  return p;
}
export function pourcentages(votes) {
  const n = Object.values(votes).reduce((a, b) => a + b, 0) || 1;
  return Object.entries(votes).map(([s, k]) => [s, 100 * k / n]).sort((a, b) => b[1] - a[1]);
}
export function nuancer(v, indices) {
  v = { ...v };
  const k = v.prediction, n = Object.values(v.votes).reduce((a, b) => a + b, 0), parts = partsLignees(v.votes);
  v.lignees = parts; v.niveau_base = v.niveau;
  v.verdict = { typique: k, proche: `proche de ${k} (à confirmer)` }[v.niveau] || "hors référence";
  if (n && parts.M >= 0.2 && parts.C + parts.B >= 0.2 && parts.O <= 0.1) {   // Buckfast comptée avec la lignée C
    v.niveau = "hybride"; v.verdict = parts.B > parts.C ? "probable hybride (mellifera × Buckfast)" : "probable hybride (mellifera × carnica/ligustica)";
  } else if (v.niveau === "hors" && n) {
    const unanime = (v.votes[k] || 0) / n >= 0.8 && (v.probas[k] || 0) >= 0.75;
    const indOk = !!indices && k in REFERENCES && ["CI", "HI", "DsA"].every(c => compatible(k, c, indices[c].moyenne));
    const corrOk = "distance_corrigee" in v && v.distance_corrigee <= 1.25 * v.seuil_corrige;
    if (unanime && indOk && (v.distance <= 2.5 * v.seuil || corrOk)) { v.niveau = "probable"; v.verdict = `${k} probable (forme atypique)`; }
  }
  // titre sans pourcentage : la sous-espèce la plus probable selon le logiciel (la nuance suit dessous)
  const quoi = v.niveau === "hybride" ? (parts.B > parts.C ? "hybride mellifera × Buckfast" : "hybride mellifera × carnica/ligustica")
             : v.niveau === "hors" ? "hors référence" : k;
  v.titre = `Sous-espèce probable : ${quoi}`;
  v.cle_explication = v.niveau === "hybride" && parts.B > parts.C ? "hybride_buckfast" : v.niveau;
  v.explication = v.verdict[0].toUpperCase() + v.verdict.slice(1) + " — " + EXPLICATIONS[v.cle_explication];
  v.photos_etirees = "etirement" in v && v.etirement > v.seuil_etirement;
  if (v.photos_etirees) v.explication += " Ailes plus étirées que 95 % des colonies de référence : photos peut-être prises de biais. Si possible, reprenez-les bien à plat (téléphone parallèle à l'aile).";
  if (["typique", "proche", "probable"].includes(v.niveau) && k === "mellifera" && parts.C > 0)
    v.explication += ` Ailes de type carnica / ligustica : ${(parts.C * 100).toFixed(0)} %.`;
  if (["typique", "proche", "probable"].includes(v.niveau) && k === "mellifera" && parts.B > 0)
    v.explication += ` Ailes de type Buckfast : ${(parts.B * 100).toFixed(0)} %.`;
  if (k === "buckfast" && ["typique", "proche", "probable"].includes(v.niveau))
    v.explication += " La Buckfast est une lignée d'élevage, pas une sous-espèce : ce verdict dit seulement que les ailes ressemblent à celles des colonies Buckfast de référence.";
  return v;
}
export const COULEURS = { carnica: "#8a5a00", ligustica: "#c99700", caucasia: "#5b6770", mellifera: "#2b2b2b", buckfast: "#1f6f8b" };
export function couleurVerdict(niveau, prediction) {
  if (niveau === "typique") return COULEURS[prediction] || "#2b2b2b";
  return { proche: "#d97706", probable: "#d97706", hybride: "#6a3d9a" }[niveau] || "#b3261e";
}

/** Verdict d'une colonie à partir de ses ailes ({points, retournee, largeur, ecartee, statut}). */
export function verdictColonie(ailes, clf) {
  const ok = ailes.filter(a => !a.ecartee && a.points && a.statut !== "a_analyser" && a.statut !== "non_trouvee");
  if (!ok.length) return null;
  const formes = ok.map(pointsAnalyse);
  const ind = resumer(formes.map(indicesAile));
  const v = nuancer(clf.evaluerColonie(formes), ind);
  v.n_ailes = ok.length; v.indices = ind;
  v.ailes_aberrantes = (v.aberrantes || []).map(([i, p, r]) => ({ aile: ok[i], point: p, rapport: r }));
  v.avertissement = ok.length < 10 ? "moins de 10 ailes : verdict peu sûr, analysez-en 10 à 20" : "";
  return v;
}

// =============================================================================== planches
// Photos à plusieurs ailes : même méthode que apimorpho/planche.py (fond lissé, seuil d'Otsu,
// nervures + membrane, fermeture, trous bouchés, ailes allongées et entières seulement).

/** Distance euclidienne au carré au plus proche pixel « cible » (Felzenszwalb et Huttenlocher). */
function distance2(cible, w, h) {
  const INF = 1e20, f = new Float64Array(Math.max(w, h)), d = new Float64Array(Math.max(w, h));
  const v = new Int32Array(Math.max(w, h)), z = new Float64Array(Math.max(w, h) + 1), out = new Float64Array(w * h);
  const passe = n => {                                    // enveloppe inférieure de paraboles, 1 dimension
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
  };
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = cible[y * w + x] ? 0 : INF; passe(h); for (let y = 0; y < h; y++) out[y * w + x] = d[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = out[y * w + x]; passe(w); for (let x = 0; x < w; x++) out[y * w + x] = d[x]; }
  return out;
}
const dilaterDisque = (m, w, h, r) => { const d = distance2(m, w, h), o = new Uint8Array(w * h); for (let i = 0; i < o.length; i++) o[i] = d[i] <= r * r ? 1 : 0; return o; };
const eroderDisque = (m, w, h, r) => {
  const fond = new Uint8Array(w * h); let a = false;
  for (let i = 0; i < fond.length; i++) { fond[i] = m[i] ? 0 : 1; a = a || !!fond[i]; }
  if (!a) return m.slice();
  const d = distance2(fond, w, h), o = new Uint8Array(w * h);
  for (let i = 0; i < o.length; i++) o[i] = d[i] > r * r ? 1 : 0;
  return o;
};
function carre3(m, w, h, dilater) {                       // érosion / dilatation 3x3 (bord neutre)
  const t = new Uint8Array(w * h), o = new Uint8Array(w * h), hors = dilater ? 0 : 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = x > 0 ? m[y * w + x - 1] : hors, b = m[y * w + x], c = x < w - 1 ? m[y * w + x + 1] : hors;
    t[y * w + x] = dilater ? (a | b | c) : (a & b & c);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = y > 0 ? t[(y - 1) * w + x] : hors, b = t[y * w + x], c = y < h - 1 ? t[(y + 1) * w + x] : hors;
    o[y * w + x] = dilater ? (a | b | c) : (a & b & c);
  }
  return o;
}
/** Étiquettes des taches (8 voisins). Renvoie {etiq, n}. */
function etiqueter(m, w, h) {
  const etiq = new Int32Array(w * h), pile = new Int32Array(w * h);
  let n = 0;
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || etiq[s]) continue;
    n++; let sp = 0; pile[sp++] = s; etiq[s] = n;
    while (sp) {
      const q = pile[--sp], x = q % w, y = (q - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const r = yy * w + xx;
        if (m[r] && !etiq[r]) { etiq[r] = n; pile[sp++] = r; }
      }
    }
  }
  return { etiq, n };
}
function boucherTrous(m, w, h) {                          // fond non relié au bord (4 voisins) -> objet
  const vu = new Uint8Array(w * h), pile = new Int32Array(w * h);
  let sp = 0;
  const pousser = i => { if (!m[i] && !vu[i]) { vu[i] = 1; pile[sp++] = i; } };
  for (let x = 0; x < w; x++) { pousser(x); pousser((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { pousser(y * w); pousser(y * w + w - 1); }
  while (sp) {
    const q = pile[--sp], x = q % w, y = (q - x) / w;
    if (x > 0) pousser(q - 1); if (x < w - 1) pousser(q + 1); if (y > 0) pousser(q - w); if (y < h - 1) pousser(q + w);
  }
  const o = new Uint8Array(w * h);
  for (let i = 0; i < o.length; i++) o[i] = m[i] || !vu[i] ? 1 : 0;
  return o;
}
function resoudre(A, b) {                                 // petit système linéaire (pivot partiel)
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const piv = M[c][c] || 1e-12;
    for (let r = c + 1; r < n; r++) { const f = M[r][c] / piv; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = M[r][n]; for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k]; x[r] = s / (M[r][r] || 1e-12); }
  return x;
}
/** Éclairage du fond : surface de degré 3 ajustée sur les pixels clairs (robuste au vignettage). */
function fondLisse(g) {
  const f = 200 / Math.max(g.w, g.h), p = redimAire(g, Math.max(1, Math.round(g.w * f)), Math.max(1, Math.round(g.h * f)));
  const pw = p.w, ph = p.h, n = pw * ph, exps = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4 - i; j++) exps.push([i, j]);
  const T = exps.length, termes = new Float64Array(n * T), v = new Float64Array(n);
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const k = y * pw + x, X = x / pw - 0.5, Y = y / ph - 0.5;
    exps.forEach(([i, j], t) => { termes[k * T + t] = X ** i * Y ** j; });
    v[k] = p.d[k];
  }
  const tri = Float64Array.from(v).sort(), seuil0 = tri[Math.floor(0.4 * (n - 1))];
  let garde = Array.from(v, x => x >= seuil0), coef = new Array(T).fill(0);
  for (let it = 0; it < 4; it++) {
    const A = Array.from({ length: T }, () => new Array(T).fill(0)), b = new Array(T).fill(0);
    for (let k = 0; k < n; k++) if (garde[k]) for (let a = 0; a < T; a++) { const ta = termes[k * T + a]; b[a] += ta * v[k]; for (let c = a; c < T; c++) A[a][c] += ta * termes[k * T + c]; }
    for (let a = 0; a < T; a++) for (let c = 0; c < a; c++) A[a][c] = A[c][a];
    coef = resoudre(A, b);
    const res = new Float64Array(n), absr = [];
    for (let k = 0; k < n; k++) { let s = 0; for (let t = 0; t < T; t++) s += coef[t] * termes[k * T + t]; res[k] = v[k] - s; if (garde[k]) absr.push(Math.abs(res[k])); }
    absr.sort((a, b2) => a - b2);
    const s = 1.48 * absr[Math.floor(absr.length / 2)] + 1e-3;
    garde = Array.from(res, r => r > -2.5 * s);
  }
  const out = new Float32Array(g.w * g.h);                // évaluée directement à la taille de g
  for (let y = 0; y < g.h; y++) {
    const Y = ((y + 0.5) * ph / g.h - 0.5) / ph - 0.5;
    for (let x = 0; x < g.w; x++) {
      const X = ((x + 0.5) * pw / g.w - 0.5) / pw - 0.5;
      let s = 0; exps.forEach(([i, j], t) => { s += coef[t] * X ** i * Y ** j; });
      out[y * g.w + x] = s;
    }
  }
  return out;
}
function flou5(g) {                                       // gaussien 5x5 (noyau 1 4 6 4 1, bords en miroir)
  const K = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16], { w, h, d } = g, t = new Float32Array(w * h), o = new Float32Array(w * h);
  const rx = i => (i < 0 ? -i : i >= w ? 2 * w - 2 - i : i), ry = i => (i < 0 ? -i : i >= h ? 2 * h - 2 - i : i);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -2; k <= 2; k++) s += K[k + 2] * d[y * w + rx(x + k)]; t[y * w + x] = s; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -2; k <= 2; k++) s += K[k + 2] * t[ry(y + k) * w + x]; o[y * w + x] = s; }
  return o;
}
function otsu(hist, n) {
  let somme = 0; for (let i = 0; i < 256; i++) somme += i * hist[i];
  let sB = 0, wB = 0, meilleur = 0, seuil = 0;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = n - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (somme - sB) / wF, between = wB * wF * (mB - mF) ** 2;
    if (between > meilleur) { meilleur = between; seuil = t; }
  }
  return seuil;
}
const medianeHist = (hist, n) => valeurAuRang(hist, Math.floor((n - 1) / 2));
/** Masque des objets plus sombres que le fond (ailes). */
function masqueAiles(g, fraction = 0) {
  const { w, h } = g, fond = fondLisse(g), fl = flou5(g), ecart = new Uint8Array(w * h), hist = new Float64Array(256);
  for (let i = 0; i < ecart.length; i++) { const e = Math.min(255, Math.max(0, fond[i] - fl[i])) | 0; ecart[i] = e; hist[e]++; }
  const n = w * h, seuil = otsu(hist, n), fort = new Uint8Array(n);
  for (let i = 0; i < n; i++) fort[i] = ecart[i] > Math.max(seuil, 10) ? 1 : 0;
  const med = medianeHist(hist, n), hd = new Float64Array(256);
  for (let i = 0; i < n; i++) hd[Math.abs(ecart[i] - med)]++;
  const bruit = medianeHist(hd, n) * 1.48;
  let faible = new Uint8Array(n);
  // fraction > 0 : membrane pâle seulement si nettement visible (ailes serrées qui se touchent presque)
  for (let i = 0; i < n; i++) faible[i] = ecart[i] > Math.max(4, 3 * bruit, fraction * seuil) ? 1 : 0;
  faible = carre3(carre3(faible, w, h, false), w, h, true);
  const union = new Uint8Array(n);
  for (let i = 0; i < n; i++) union[i] = faible[i] | fort[i];
  const { etiq, n: nb } = etiqueter(union, w, h), garder = new Uint8Array(nb + 1);
  for (let i = 0; i < n; i++) if (fort[i]) garder[etiq[i]] = 1;
  let m = new Uint8Array(n);
  for (let i = 0; i < n; i++) m[i] = garder[etiq[i]] && etiq[i] ? 1 : 0;
  const diag = Math.hypot(h, w), kf = Math.max(3, Math.floor(diag * 0.012)) | 1, ko = Math.max(3, Math.floor(diag * 0.004)) | 1;
  m = eroderDisque(dilaterDisque(m, w, h, kf / 2), w, h, kf / 2);
  m = boucherTrous(m, w, h);
  return dilaterDisque(eroderDisque(m, w, h, ko / 2), w, h, ko / 2);
}
/** Enveloppe convexe (chaîne monotone d'Andrew). */
export function enveloppe(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const bas = [], haut = [];
  for (const q of p) { while (bas.length >= 2 && cr(bas[bas.length - 2], bas[bas.length - 1], q) <= 0) bas.pop(); bas.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (haut.length >= 2 && cr(haut[haut.length - 2], haut[haut.length - 1], q) <= 0) haut.pop(); haut.push(q); }
  return bas.slice(0, -1).concat(haut.slice(0, -1));
}
const airePoly = P => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; };
/** Plus petit rectangle tourné qui contient une enveloppe convexe : {cx, cy, lo, la, angle} (angle de la longueur, radians). */
export function rectangleMin(H) {
  let best = null;
  for (let i = 0; i < H.length; i++) {
    const a = H[i], b = H[(i + 1) % H.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!L) continue;
    const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of H) { const u = x * ux + y * uy, v = -x * uy + y * ux; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const aire = (u1 - u0) * (v1 - v0);
    if (!best || aire < best.aire) {
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      best = { aire, cx: um * ux - vm * uy, cy: um * uy + vm * ux, du: u1 - u0, dv: v1 - v0, ang: Math.atan2(uy, ux) };
    }
  }
  if (!best) return { cx: H[0][0], cy: H[0][1], lo: 1, la: 1, angle: 0 };
  const longU = best.du >= best.dv;
  return { cx: best.cx, cy: best.cy, lo: Math.max(best.du, best.dv), la: Math.max(1, Math.min(best.du, best.dv)), angle: longU ? best.ang : best.ang + Math.PI / 2 };
}
/** Repère les ailes antérieures d'une photo (image grise). Liste vide ou d'un élément : photo
 *  ordinaire. Coordonnées dans l'image donnée. Ailes postérieures et débris ignorés. */
// essais quand une photo ne donne pas plusieurs ailes : ailes serrées dont les membranes se soudent
const FRACTIONS_SERREES = [0.7, 1.0];
// deux ailes seulement avec le masque strict : longueur minimale (pixels de la photo d'origine)
const LONGUEUR_MIN_DEUX = 500;
/** echelle : pixels de la photo d'origine par pixel de « gris » (si l'appelant l'a déjà réduite). */
export function trouverAiles(gris, coteMax = 1600, echelle = 1) {
  // image très allongée (une rangée d'ailes) : on la réduit moins, pour garder assez de pixels par aile
  const f = Math.min(1, Math.max(coteMax / Math.max(gris.w, gris.h), Math.sqrt(coteMax * coteMax * 0.75 / (gris.w * gris.h))));
  const g = f < 1 ? redimAire(gris, Math.round(gris.w * f), Math.round(gris.h * f)) : gris;
  let res = chercherAiles(g, f, 0);
  if (res.length <= 2)
    for (const fr of FRACTIONS_SERREES) {
      const autres = chercherAiles(g, f, fr);
      const assezGrandes = autres.length >= 3 || (autres.length === 2 && Math.min(...autres.map(r => r.lo)) * echelle >= LONGUEUR_MIN_DEUX);
      if (autres.length >= 2 && autres.length > res.length && assezGrandes) res = autres;
    }
  return res;
}
function chercherAiles(g, f, fraction) {
  const { w, h } = g, m = masqueAiles(g, fraction), { etiq, n } = etiqueter(m, w, h);
  const bords = Array.from({ length: n + 1 }, () => []), compte = new Float64Array(n + 1), bord = new Uint8Array(n + 1);
  const x0 = new Float64Array(n + 1).fill(Infinity), x1 = new Float64Array(n + 1).fill(-1), y0 = new Float64Array(n + 1).fill(Infinity), y1 = new Float64Array(n + 1).fill(-1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const e = etiq[y * w + x];
    if (!e) continue;
    compte[e]++; x0[e] = Math.min(x0[e], x); x1[e] = Math.max(x1[e], x); y0[e] = Math.min(y0[e], y); y1[e] = Math.max(y1[e], y);
    const surBord = x === 0 || y === 0 || x === w - 1 || y === h - 1 || etiq[y * w + x - 1] !== e || etiq[y * w + x + 1] !== e || etiq[(y - 1) * w + x] !== e || etiq[(y + 1) * w + x] !== e;
    if (surBord) { bords[e].push([x, y]); bord[e]++; }
  }
  const cands = [], petites = [];
  for (let e = 1; e <= n; e++) {
    const aire = compte[e] - bord[e] / 2;                  // proche de l'aire du contour (centres des pixels)
    if (aire < w * h * 0.0003) continue;
    const H = enveloppe(bords[e]), r = rectangleMin(H), env = airePoly(H);
    const solidite = env ? aire / env : 0;
    if (!(r.lo / r.la >= 1.7 && r.lo / r.la <= 7) || solidite < 0.45) continue;
    if (x0[e] <= 1 || y0[e] <= 1 || x1[e] + 1 >= w - 1 || y1[e] + 1 >= h - 1) continue;   // aile coupée par le bord
    if (aire < w * h * 0.004) { petites.push(r.lo / f); continue; }                       // forme d'aile, mais trop petite
    cands.push({ aire, H });
  }
  const sansAile = () => { const v = []; v.petites = petites.length; v.longueurPetites = petites.length ? petites.sort((a, b) => a - b)[Math.floor(petites.length / 2)] : 0; return v; };
  if (!cands.length) return sansAile();
  const amax = Math.max(...cands.map(c => c.aire)), grandes = cands.map(c => c.aire).filter(a => a >= 0.5 * amax).sort((a, b) => a - b);
  const ref = grandes.length % 2 ? grandes[(grandes.length - 1) / 2] : (grandes[grandes.length / 2 - 1] + grandes[grandes.length / 2]) / 2;
  const regions = [];
  for (const c of cands) {
    if (c.aire < 0.55 * ref) continue;
    const hull = c.H.map(([x, y]) => [x / f, y / f]), r = rectangleMin(hull);
    const xs = hull.map(p => p[0]), ys = hull.map(p => p[1]);
    regions.push({ hull, ...r, aire: c.aire / f / f, collees: c.aire > 1.6 * ref, boite: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
  }
  // ordre de lecture : rangées de haut en bas, puis de gauche à droite
  const hauts = regions.map(r => r.boite[3] - r.boite[1]).sort((a, b) => a - b);
  const haut = hauts.length % 2 ? hauts[(hauts.length - 1) / 2] : (hauts[hauts.length / 2 - 1] + hauts[hauts.length / 2]) / 2;
  const reste = regions.slice().sort((a, b) => a.cy - b.cy), rangs = [];
  let courant = [reste[0]];
  for (const r of reste.slice(1)) {
    const moy = courant.reduce((s, q) => s + q.cy, 0) / courant.length;
    if (Math.abs(r.cy - moy) < 0.5 * haut) courant.push(r); else { rangs.push(courant); courant = [r]; }
  }
  rangs.push(courant);
  const ordre = rangs.flatMap(rg => rg.sort((a, b) => a.cx - b.cx));
  ordre.forEach((r, i) => { r.numero = i + 1; });
  ordre.petites = petites.length;
  ordre.longueurPetites = sansAile().longueurPetites;
  return ordre;
}
