// Projection des vues de référence sur un modèle, avec occlusion — UN SEUL calcul pour l'usine (src/gltf.ts, le .glb
// assemblé) et la visionneuse (web/viewer3d.js) : mêmes UV des deux côtés.
// Repère : celui de l'assemblage (Godot : Y en haut, avant −Z). `box` : boîte englobante de l'assemblage ; `vues` :
// {vue: [u0, v0, largeur, hauteur]} = cadre de chaque vue dans la planche (0..1, v vers le bas comme glTF).
// Chaque sommet prend, parmi les vues vers lesquelles sa normale est tournée, la mieux orientée où il est VISIBLE
// (pas caché par une autre partie du modèle dans cette vue) : un propulseur devant la coque ne se peint plus sur elle.

/** Où tombe un point (fractions de la boîte) dans l'image de chaque vue (mêmes caméras que factory/godot/comparer.gd). */
export const VUE_UV = {
  cote_gauche: (_x, y, z) => [z, 1 - y],
  cote_droit: (_x, y, z) => [1 - z, 1 - y],
  dessus: (x, _y, z) => [x, z],
  dessous: (x, _y, z) => [1 - x, z],
  face: (x, y) => [1 - x, 1 - y],
  arriere: (x, y) => [x, 1 - y],
};

/** Direction vers la caméra de chaque vue. */
const DIR = {
  cote_gauche: [-1, 0, 0], cote_droit: [1, 0, 0], dessus: [0, 1, 0], dessous: [0, -1, 0], face: [0, 0, -1], arriere: [0, 0, 1],
};
/** Vue de remplacement (objet symétrique gauche/droite) : l'image de l'autre côté, avec ses propres coordonnées. */
const MIROIR = { cote_gauche: "cote_droit", cote_droit: "cote_gauche" };

const RES = 512;

/** Taille de la carte de profondeur d'une vue (pixels), proportionnelle à la boîte vue de cette direction. */
function mapSize(vue, size) {
  const [a, b] = vue === "dessus" || vue === "dessous" ? [size[0], size[2]] : vue === "face" || vue === "arriere" ? [size[0], size[1]] : [size[2], size[1]];
  const k = RES / Math.max(a, b, 1e-6);
  return [Math.max(8, Math.round(a * k)), Math.max(8, Math.round(b * k))];
}

/**
 * Cartes de profondeur des 6 directions : pour chaque pixel (u, v) de la vue, la plus grande « proximité » (distance
 * vers la caméra) des triangles du modèle. `tris` : positions monde, 9 nombres par triangle.
 */
export function depthMaps(tris, box) {
  const size = [0, 1, 2].map((k) => Math.max(1e-6, box.max[k] - box.min[k]));
  const maps = {};
  for (const vue of Object.keys(DIR)) {
    const [w, h] = mapSize(vue, size);
    const data = new Float32Array(w * h).fill(-Infinity);
    const d = DIR[vue], uvf = VUE_UV[vue];
    const P = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let t = 0; t < tris.length; t += 9) {
      for (let i = 0; i < 3; i++) {
        const x = tris[t + i * 3], y = tris[t + i * 3 + 1], z = tris[t + i * 3 + 2];
        const [u, v] = uvf((x - box.min[0]) / size[0], (y - box.min[1]) / size[1], (z - box.min[2]) / size[2]);
        P[i][0] = u * w; P[i][1] = v * h; P[i][2] = x * d[0] + y * d[1] + z * d[2];
      }
      const x0 = Math.max(0, Math.floor(Math.min(P[0][0], P[1][0], P[2][0]))), x1 = Math.min(w - 1, Math.ceil(Math.max(P[0][0], P[1][0], P[2][0])));
      const y0 = Math.max(0, Math.floor(Math.min(P[0][1], P[1][1], P[2][1]))), y1 = Math.min(h - 1, Math.ceil(Math.max(P[0][1], P[1][1], P[2][1])));
      const den = (P[1][1] - P[2][1]) * (P[0][0] - P[2][0]) + (P[2][0] - P[1][0]) * (P[0][1] - P[2][1]);
      if (Math.abs(den) < 1e-12) continue;
      for (let py = y0; py <= y1; py++) {
        for (let px = x0; px <= x1; px++) {
          const sx = px + 0.5, sy = py + 0.5;
          const a = ((P[1][1] - P[2][1]) * (sx - P[2][0]) + (P[2][0] - P[1][0]) * (sy - P[2][1])) / den;
          const b = ((P[2][1] - P[0][1]) * (sx - P[2][0]) + (P[0][0] - P[2][0]) * (sy - P[2][1])) / den;
          const c = 1 - a - b;
          if (a < -1e-4 || b < -1e-4 || c < -1e-4) continue;
          const z = a * P[0][2] + b * P[1][2] + c * P[2][2];
          const k = py * w + px;
          if (z > data[k]) data[k] = z;
        }
      }
    }
    maps[vue] = { w, h, data };
  }
  return maps;
}

/** Étendue verticale (fractions, v vers le bas) de la silhouette du modèle dans chaque colonne d'une carte. */
export function modelColumns(m) {
  if (m.cols) return m.cols;
  const cols = new Float32Array(m.w * 2).fill(-1);
  for (let x = 0; x < m.w; x++) {
    let first = -1, last = -1;
    for (let y = 0; y < m.h; y++) if (m.data[y * m.w + x] > -Infinity) { if (first < 0) first = y; last = y; }
    if (first >= 0) { cols[x * 2] = first / m.h; cols[x * 2 + 1] = (last + 1) / m.h; }
  }
  m.cols = cols;
  return cols;
}

/**
 * Calage sur la silhouette : dans la colonne u, l'étendue verticale du modèle [m0, m1] est ramenée sur celle de la
 * référence [r0, r1] (`ref` : 2 nombres par colonne, −1 = vide). Les bords de l'image tombent sur les bords du
 * modèle : plus de fond étiré en traînées quand le modèle déborde un peu de l'image ou l'inverse.
 */
function caler(u, v, m, ref) {
  if (!m || !ref?.length) return v;
  const n = ref.length / 2, ci = Math.min(n - 1, Math.max(0, Math.floor(u * n)));
  const r0 = ref[ci * 2], r1 = ref[ci * 2 + 1];
  if (!(r0 >= 0 && r1 > r0)) return v;
  const mc = modelColumns(m), px = Math.min(m.w - 1, Math.max(0, Math.floor(u * m.w)));
  const m0 = mc[px * 2], m1 = mc[px * 2 + 1];
  if (!(m0 >= 0 && m1 > m0)) return v;
  return r0 + ((v - m0) / (m1 - m0)) * (r1 - r0);
}

/**
 * UV des sommets (positions et normales DÉJÀ dans le repère de l'assemblage). `maps` : cartes de profondeur
 * (depthMaps) ; sans elles, pas d'occlusion (la vue la mieux orientée disponible). `colonnes` : étendues de la
 * silhouette de référence par colonne et par vue (mesurer_references), pour caler l'image sur le modèle.
 */
export function projectVertices(pos, nrm, box, vues, maps, colonnes) {
  const size = [0, 1, 2].map((k) => Math.max(1e-6, box.max[k] - box.min[k]));
  const eps = 0.02 * Math.max(...size);
  const source = (vue) => (vues[vue] ? vue : vues[MIROIR[vue]] ? MIROIR[vue] : null);
  const fallback = Object.keys(vues)[0];
  const out = new Float32Array((pos.length / 3) * 2);
  const cands = [];
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    const nx = nrm ? nrm[i * 3] : 0, ny = nrm ? nrm[i * 3 + 1] : 1, nz = nrm ? nrm[i * 3 + 2] : 0;
    const fx = (x - box.min[0]) / size[0], fy = (y - box.min[1]) / size[1], fz = (z - box.min[2]) / size[2];
    cands.length = 0;
    for (const vue in DIR) {
      const d = DIR[vue];
      const dot = nx * d[0] + ny * d[1] + nz * d[2];
      if (source(vue)) cands.push([dot, vue]);
    }
    cands.sort((p, q) => q[0] - p[0]);
    let pick = null;
    for (const [dot, vue] of cands) {
      if (dot < 0.15) break;
      const m = maps?.[vue];
      if (!m) { pick = vue; break; }
      const [u, v] = VUE_UV[vue](fx, fy, fz);
      const px = Math.min(m.w - 1, Math.max(0, Math.floor(u * m.w))), py = Math.min(m.h - 1, Math.max(0, Math.floor(v * m.h)));
      const d = DIR[vue];
      if (x * d[0] + y * d[1] + z * d[2] >= m.data[py * m.w + px] - eps) { pick = vue; break; }
    }
    pick ??= cands[0]?.[1] ?? fallback;
    const src = source(pick) ?? fallback;
    const [u, v0] = VUE_UV[src](fx, fy, fz);
    const v = caler(Math.min(1, Math.max(0, u)), v0, maps?.[src], colonnes?.[src]);
    const r = vues[src];
    out[i * 2] = r[0] + Math.min(1, Math.max(0, u)) * r[2];
    out[i * 2 + 1] = r[1] + Math.min(1, Math.max(0, v)) * r[3];
  }
  return out;
}
