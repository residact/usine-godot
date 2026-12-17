// Ébauche automatique d'un objet à partir des silhouettes de référence (dessus, côté, face) : le code découpe les
// vues en volumes simples et écrit une pièce sculta lisse par volume. L'agent part de là au lieu de deviner des zones.
//  - coque : le corps central de la vue de face (ouverture morphologique : les ailes fines, mâts et antennes partent),
//    lofté le long de Y avec les profils dessus/côté ;
//  - nacelles : les corps ronds détachés de la coque dans la vue de face (propulseurs, réservoirs) → révolution ;
//  - ailes : ce qui reste de la vue de dessus hors coque, à la hauteur et l'épaisseur lues sur la vue de face ;
//  - dérive : la partie fine au-dessus de la coque (vue de face), contour de la vue de côté ;
//  - panneaux de bout d'aile : les parties hautes et fines au bout des ailes (vue de face).
// Repère sculta : X à droite, Y vers l'avant, Z en haut, mètres.

import { harmoniser, loftSculta, plaqueSculta, type Contours, type Zone } from "./silhouettes.ts";

type Grid = { w: number; h: number; a0: number; b0: number; s: number; d: Uint8Array };

/** Remplissage pair-impair des contours (a, b) sur une grille de pas `s`. */
function raster(polys: number[][][], a0: number, a1: number, b0: number, b1: number, s: number): Grid {
  const w = Math.ceil((a1 - a0) / s) + 1, h = Math.ceil((b1 - b0) / s) + 1;
  const d = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) {
    const v = b0 + (j + 0.5) * s;
    const xs: number[] = [];
    for (const p of polys) for (let i = 0; i < p.length; i++) {
      const [ax, ay] = p[i]!, [bx, by] = p[(i + 1) % p.length]!;
      if ((ay! <= v && by! > v) || (by! <= v && ay! > v)) xs.push(ax! + ((v - ay!) / (by! - ay!)) * (bx! - ax!));
    }
    xs.sort((x, y) => x - y);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k]! - a0) / s - 0.5)), i1 = Math.min(w - 1, Math.floor((xs[k + 1]! - a0) / s - 0.5));
      for (let i = i0; i <= i1; i++) d[j * w + i] = 1;
    }
  }
  return { w, h, a0, b0, s, d };
}

/** Distance (en cases, chanfrein 3-4) de chaque case pleine au vide le plus proche. */
function distance(g: Grid, plein: (i: number) => boolean): Float32Array {
  const { w, h } = g, D = new Float32Array(w * h);
  const INF = 1e9;
  for (let i = 0; i < w * h; i++) D[i] = plein(i) ? INF : 0;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : D[y * w + x]!);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!D[i]) continue;
    D[i] = Math.min(D[i]!, at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (!D[i]) continue;
    D[i] = Math.min(D[i]!, at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  for (let i = 0; i < w * h; i++) D[i] = D[i]! / 3;
  return D;
}

/** Masque → contours (un rectangle par suite pleine de chaque rangée) : lisible par les profils (pair-impair). */
function rectangles(g: Grid, m: Uint8Array): number[][][] {
  const out: number[][][] = [];
  for (let j = 0; j < g.h; j++) {
    let st = -1;
    for (let i = 0; i <= g.w; i++) {
      const on = i < g.w && m[j * g.w + i];
      if (on && st < 0) st = i;
      if (!on && st >= 0) {
        const a0 = g.a0 + st * g.s, a1 = g.a0 + i * g.s, b0 = g.b0 + j * g.s, b1 = b0 + g.s;
        out.push([[a0, b0], [a1, b0], [a1, b1], [a0, b1]]);
        st = -1;
      }
    }
  }
  return out;
}

/** Ouverture morphologique par un disque de rayon r (cases) : enlève tout ce qui est plus fin que 2r. */
function ouvrir(g: Grid, r: number): Uint8Array {
  const D = distance(g, (i) => !!g.d[i]);
  const core = (i: number) => D[i]! >= r;
  const E = distance(g, (i) => !core(i)); // distance au cœur
  const o = new Uint8Array(g.w * g.h);
  for (let i = 0; i < o.length; i++) o[i] = g.d[i] && E[i]! <= r + 0.5 ? 1 : 0;
  return o;
}

type Comp = { n: number; i0: number; i1: number; j0: number; j1: number; ca: number; cb: number; cells: number[] };

/** Composantes 4-connexes d'un masque. */
function composantes(g: Grid, m: Uint8Array): Comp[] {
  const lab = new Int32Array(g.w * g.h).fill(-1), out: Comp[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || lab[s]! >= 0) continue;
    const c: Comp = { n: 0, i0: 1e9, i1: -1, j0: 1e9, j1: -1, ca: 0, cb: 0, cells: [] };
    const st = [s];
    lab[s] = out.length;
    while (st.length) {
      const k = st.pop()!, x = k % g.w, y = (k - x) / g.w;
      c.cells.push(k); c.n++; c.ca += x; c.cb += y;
      c.i0 = Math.min(c.i0, x); c.i1 = Math.max(c.i1, x); c.j0 = Math.min(c.j0, y); c.j1 = Math.max(c.j1, y);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx, ny = y + dy, nk = ny * g.w + nx;
        if (nx >= 0 && ny >= 0 && nx < g.w && ny < g.h && m[nk] && lab[nk]! < 0) { lab[nk] = out.length; st.push(nk); }
      }
    }
    c.ca /= c.n; c.cb /= c.n;
    out.push(c);
  }
  return out;
}

const A = (g: Grid, i: number) => g.a0 + (i + 0.5) * g.s;
const B = (g: Grid, j: number) => g.b0 + (j + 0.5) * g.s;
const f = (n: number) => (Math.round(n * 1000) / 1000).toString();
const bornes = (polys: number[][][]) => {
  const p = polys.flat();
  return [Math.min(...p.map((q) => q[0]!)), Math.max(...p.map((q) => q[0]!)), Math.min(...p.map((q) => q[1]!)), Math.max(...p.map((q) => q[1]!))] as const;
};

export type PieceEbauche = {
  piece: string; type: "loft" | "revolution" | "plaque"; zone: Zone; materiau: string; couleur: [number, number, number];
  source: string; miroir: boolean; note: string;
};

/** Intervalles pleins d'une ligne d'une grille (indices de cases), en coordonnées. */
function plein(g: Grid, m: Uint8Array, ligne: number, horizontale = true): [number, number][] {
  const out: [number, number][] = [];
  const n = horizontale ? g.w : g.h;
  let start = -1;
  for (let k = 0; k <= n; k++) {
    const on = k < n && (horizontale ? m[ligne * g.w + k] : m[k * g.w + ligne]);
    if (on && start < 0) start = k;
    if (!on && start >= 0) {
      out.push(horizontale ? [A(g, start) - g.s / 2, A(g, k - 1) + g.s / 2] : [B(g, start) - g.s / 2, B(g, k - 1) + g.s / 2]);
      start = -1;
    }
  }
  return out;
}

/**
 * Nacelle de révolution d'axe Y en (cx, cz), rayon R : longueur = plus longue suite de stations où les vues de dessus
 * et de côté couvrent le cœur de la nacelle ; profil = rayon borné par la vue de dessus, bouts arrondis.
 */
function nacelle(nom: string, top: Grid, side: Grid, cx: number, cz: number, R: number, couleur: [number, number, number]): { src: string; y0: number; y1: number } | null {
  const rows: { y: number; r: number }[] = [];
  for (let j = 0; j < top.h; j++) {
    const y = B(top, j);
    const tj = top.d.subarray(j * top.w, (j + 1) * top.w);
    const ok = (x: number) => { const i = Math.floor((x - top.a0) / top.s); return i >= 0 && i < top.w && !!tj[i]; };
    if (!ok(cx) || !ok(cx - R * 0.5) || !ok(cx + R * 0.5)) { rows.push({ y, r: 0 }); continue; }
    // Côté : la ligne y, entre cz − R/2 et cz + R/2, doit être pleine.
    const si = Math.floor((y - side.a0) / side.s);
    let cov = si >= 0 && si < side.w;
    for (let z = cz - R * 0.5; cov && z <= cz + R * 0.5; z += side.s) {
      const sj = Math.floor((z - side.b0) / side.s);
      cov = sj >= 0 && sj < side.h && !!side.d[sj * side.w + si];
    }
    if (!cov) { rows.push({ y, r: 0 }); continue; }
    // Demi-largeur pleine autour de cx (vue de dessus), bornée à R.
    let l = cx, rr = cx;
    while (l - cx > -R && ok(l - top.s)) l -= top.s;
    while (rr - cx < R && ok(rr + top.s)) rr += top.s;
    rows.push({ y, r: Math.min(R, cx - l, rr - cx) });
  }
  // Plus longue suite non vide.
  let best: typeof rows = [], cur: typeof rows = [];
  for (const r of rows) { if (r.r > 0) { cur.push(r); if (cur.length > best.length) best = [...cur]; } else cur = []; }
  if (best.length < 4) return null;
  // Un vrai corps rond est aussi large vu de dessus que vu de face, et plus long que large.
  const moy = best.reduce((t, r) => t + r.r, 0) / best.length;
  if (moy < R * 0.6 || best[best.length - 1]!.y - best[0]!.y < R * 1.5) return null;
  // Lissage du rayon, puis arrondi des deux bouts (quart d'ellipse sur ~R/2).
  let rs = best.map((r) => r.r);
  for (let p = 0; p < 4; p++) rs = rs.map((x, i) => (i === 0 || i === rs.length - 1 ? x : (rs[i - 1]! + 2 * x + rs[i + 1]!) / 4));
  const y0 = best[0]!.y, y1 = best[best.length - 1]!.y;
  const cap = Math.min(R * 0.5, (y1 - y0) / 4);
  const prof: [number, number][] = [];
  best.forEach((r, i) => {
    const dEnd = Math.min(r.y - y0, y1 - r.y);
    const k = dEnd < cap ? Math.sqrt(1 - (1 - dEnd / cap) ** 2) : 1;
    prof.push([Math.max(0.01, rs[i]! * (0.35 + 0.65 * k)), -r.y]);
  });
  prof.reverse();
  const pts = [[0.001, prof[0]![1]], ...prof, [0.001, prof[prof.length - 1]![1]]];
  const src = `${nom} = revolve([${pts.map(([r, z]) => `(${f(r!)},${f(z!)})`).join(",")}], segs=48) | rot(90,0,0) | move(${f(cx)},0,${f(cz)}) | smooth(60) | mat("${nom}", color=(${couleur.map(f).join(",")}))\n`;
  return { src, y0, y1 };
}

/** Plaque verticale (plan YZ) aux coins abattus, épaisseur e en x, centrée en cx. */
function panneau(nom: string, cx: number, e: number, y0: number, y1: number, z0: number, z1: number, couleur: [number, number, number]): string {
  const c = Math.min(y1 - y0, z1 - z0) * 0.25;
  const pts = [[y0 + c, z0], [y1 - c, z0], [y1, z0 + c], [y1, z1 - c], [y1 - c, z1], [y0 + c, z1], [y0, z1 - c], [y0, z0 + c]];
  // extrude2d(pts, a, b) | rot(90,0,90) : polygone (a, b) → (Y, Z), épaisseur le long de X.
  return `${nom} = extrude2d([${pts.map(([a, b]) => `(${f(a!)},${f(b!)})`).join(",")}], ${f(cx - e / 2)}, ${f(cx + e / 2)}) | rot(90,0,90) | mat("${nom}", color=(${couleur.map(f).join(",")}))\n`;
}

export type Ebauche = { pieces: PieceEbauche[]; rapport: string[] };

/** Découpe les silhouettes en pièces lisses. Il faut les vues de dessus, de côté et de face. */
export function ebauche(c0: Contours): Ebauche {
  if (!c0.xy || !c0.yz || !c0.xz) throw new Error("il faut les vues de dessus (ou dessous), de côté et de face mesurées");
  const c = harmoniser(c0);
  const [fx0, fx1, fz0, fz1] = bornes(c.xz!), [tx0, tx1, ty0, ty1] = bornes(c.xy!), [sy0, sy1, sz0, sz1] = bornes(c.yz!);
  const span = Math.max(fx1 - fx0, ty1 - ty0, sz1 - sz0);
  const s = span / 320;
  const face = raster(c.xz!, fx0 - s * 2, fx1 + s * 2, fz0 - s * 2, fz1 + s * 2, s);
  const top = raster(c.xy!, tx0 - s * 2, tx1 + s * 2, ty0 - s * 2, ty1 + s * 2, s);
  const side = raster(c.yz!, sy0 - s * 2, sy1 + s * 2, sz0 - s * 2, sz1 + s * 2, s);
  const rapport: string[] = [];
  const pieces: PieceEbauche[] = [];
  const crem: [number, number, number] = [0.86, 0.83, 0.76], sombre: [number, number, number] = [0.32, 0.32, 0.34], accent: [number, number, number] = [0.85, 0.4, 0.18];

  // 1. Vue de face ouverte : corps épais (coque, nacelles) ; le reste (ailes, mâts, antennes) est fin.
  const rOpen = Math.max(3, Math.round((span * 0.035) / s));
  const O = ouvrir(face, rOpen);
  // Silhouettes sans leurs parties fines (pieds du train, canons, antennes) : base des volumes lofts.
  const rFin = Math.max(2, Math.round((span * 0.022) / s));
  const topO = ouvrir(top, rFin);
  const cv: Contours = { xz: rectangles(face, O), xy: rectangles(top, topO), yz: rectangles(side, ouvrir(side, rFin)) };
  // Demi-largeur de la coque : vue de dessus, colonne par colonne depuis l'axe, la coque est ce qui court sur presque
  // toute la longueur ; elle s'arrête où la colonne pleine tombe sous 60 % de la longueur au centre.
  const colLen = (x: number) => {
    const i = Math.round((x - top.a0) / s - 0.5);
    if (i < 0 || i >= top.w) return 0;
    return Math.max(0, ...plein(top, top.d, i, false).map(([p, q]) => q - p));
  };
  const L0 = Math.max(colLen(0), colLen(-s), colLen(s));
  let halfW = s * 4;
  for (let x = 0; x < tx1; x += s) { if (colLen(x) < L0 * 0.6 && colLen(-x) < L0 * 0.6) break; halfW = x + s / 2; }
  // Hauteur de la coque : face ouverte par un disque à l'échelle de la coque (mâts, dérive, train disparaissent) ;
  // le dessus est pris aux épaules (percentile des colonnes) : la bulle centrale devient la verrière.
  const OH = ouvrir(face, Math.max(rOpen, Math.round((halfW * 0.3) / s)));
  const tops: number[] = [], bots: number[] = [];
  for (let i = 0; i < face.w; i++) {
    const x = A(face, i);
    if (Math.abs(x) > halfW * 0.85) continue;
    const runs = plein(face, OH, i, false);
    if (!runs.length) continue;
    const r = runs.reduce((p, q) => (q[1] - q[0] > p[1] - p[0] ? q : p));
    tops.push(r[1]); bots.push(r[0]);
  }
  if (!tops.length) throw new Error("vue de face : pas de corps central");
  const pct = (v: number[], q: number) => [...v].sort((p, q2) => p - q2)[Math.min(v.length - 1, Math.floor(v.length * q))]!;
  const zLo = pct(bots, 0.2), zHi = pct(tops, 0.6);
  const zoneCoque: Zone = { x: [-halfW, halfW], y: [ty0, ty1], z: [zLo, zHi] };
  pieces.push({
    piece: "coque", type: "loft", zone: zoneCoque, materiau: "coque", couleur: crem, miroir: false,
    source: loftSculta(cv, { nom: "coque", materiau: "coque", couleur: crem, zone: zoneCoque, symetrique: true, lissage: 6, section: "face" }),
    note: `corps central, demi-largeur ${halfW.toFixed(2)} m, z ${zLo.toFixed(2)}..${zHi.toFixed(2)}`,
  });
  rapport.push(`coque : loft symétrique |x| ≤ ${halfW.toFixed(2)}, z ${zLo.toFixed(2)}..${zHi.toFixed(2)}`);

  // Au-dessus des épaules, vue de côté : des bosses le long de Y. La plus en avant → verrière ; une autre plus en
  // arrière et fine de face → dérive.
  const marge = (zHi - zLo) * 0.04;
  const bosses: [number, number][] = [];
  {
    let start: number | null = null, prev = 0;
    for (let i = 0; i < side.w; i++) {
      const y = A(side, i);
      const runs = plein(side, side.d, i, false);
      const haut = runs.some(([p, q]) => q > zHi + marge && p < zHi + marge);
      if (haut && start === null) start = y;
      if (!haut && start !== null) { bosses.push([start, prev]); start = null; }
      prev = y;
    }
    if (start !== null) bosses.push([start, prev]);
  }
  // La plus longue bosse : le dos (caisson large de face) surmonté d'une dérive (lame fine de face).
  const dosY = bosses.filter(([p, q]) => q - p > span * 0.04).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
  if (dosY) {
    // Largeur de face au-dessus des épaules, rangée par rangée : on coupe où elle devient une lame.
    const largeur = (z: number) => {
      const j = Math.round((z - face.b0) / s - 0.5);
      if (j < 0 || j >= face.h) return 0;
      const r = plein(face, face.d, j, true).filter(([p, q]) => p < halfW * 0.3 && q > -halfW * 0.3);
      return r.length ? Math.max(...r.map(([p, q]) => q - p)) : 0;
    };
    let zSplit = zHi, wDos = 0;
    for (let z = zHi + marge; z < fz1; z += s) { const w = largeur(z); if (w < halfW * 0.6) break; zSplit = z; wDos = Math.max(wDos, w); }
    if (zSplit > zHi + marge * 2 && wDos > 0) {
      const zone: Zone = { x: [-wDos / 2, wDos / 2], y: [dosY[0] - span * 0.01, dosY[1] + span * 0.01], z: [zHi - marge * 4, zSplit] };
      try {
        pieces.push({ piece: "dos", type: "loft", zone, materiau: "dos", couleur: accent, miroir: false,
          source: loftSculta(cv, { nom: "dos", materiau: "dos", couleur: accent, zone, symetrique: true, lissage: 4, exposant: 3.5 }),
          note: `caisson dorsal, y ${zone.y[0].toFixed(2)}..${zone.y[1].toFixed(2)}` });
        rapport.push(`dos : loft carré arrondi |x| ≤ ${(wDos / 2).toFixed(2)}, y ${zone.y[0].toFixed(2)}..${zone.y[1].toFixed(2)}, z ${zone.z[0].toFixed(2)}..${zSplit.toFixed(2)}`);
      } catch { /* trop fin */ }
    }
    // Dérive : la lame au-dessus, épaisseur = largeur de face à mi-hauteur.
    if (sz1 - zSplit > span * 0.04) {
      const wl = largeur((zSplit + fz1) / 2);
      const e = Math.min(Math.max(span * 0.01, (wl || span * 0.02) * 0.8), halfW * 0.4);
      const zone: Zone = { x: [-e / 2, e / 2], y: [dosY[0] - span * 0.03, dosY[1] + span * 0.01], z: [zSplit - marge * 2, sz1] };
      pieces.push({ piece: "derive", type: "plaque", zone, materiau: "derive", couleur: accent, miroir: false,
        source: plaqueSculta(c, { nom: "derive", materiau: "derive", couleur: accent, zone, vue: "cote", epaisseur: e, centre: 0 }),
        note: `contour de la vue de côté au-dessus de z ${zone.z[0].toFixed(2)}` });
      rapport.push(`derive : plaque (contour du côté) y ${zone.y[0].toFixed(2)}..${zone.y[1].toFixed(2)}, z ${zone.z[0].toFixed(2)}..${sz1.toFixed(2)}, épaisseur ${e.toFixed(2)}`);
    }
  }

  // 2. Nacelles : disques pleins de la vue de face à droite de la coque (maxima de la distance au bord, du plus gros
  //    au plus petit) ; rondes (la face autour du disque n'est pas pleine) et confirmées par la vue de dessus.
  const pods: { cx: number; cz: number; R: number; src: string; y0: number; y1: number }[] = [];
  const Dface = distance(face, (i) => !!face.d[i]);
  const remplissage = (cx: number, cz: number, r: number) => {
    let n = 0, t = 0;
    for (let j = Math.floor((cz - r - face.b0) / s); j <= (cz + r - face.b0) / s; j++) for (let i = Math.floor((cx - r - face.a0) / s); i <= (cx + r - face.a0) / s; i++) {
      if (i < 0 || j < 0 || i >= face.w || j >= face.h || Math.hypot(A(face, i) - cx, B(face, j) - cz) > r) continue;
      t++; if (face.d[j * face.w + i]) n++;
    }
    return t ? n / t : 1;
  };
  const cand: number[] = [];
  for (let i = 0; i < Dface.length; i++) if (A(face, i % face.w) > halfW + s && Dface[i]! * s >= span * 0.025) cand.push(i);
  cand.sort((p, q) => Dface[q]! - Dface[p]!);
  const vus: { cx: number; cz: number; R: number }[] = [];
  for (const ci of cand) {
    if (pods.length >= 3) break;
    const R0 = Dface[ci]! * s, cx = A(face, ci % face.w), cz = B(face, Math.floor(ci / face.w));
    if (cx - R0 * 0.7 < halfW) continue;
    if (vus.some((p) => Math.hypot(p.cx - cx, p.cz - cz) < (p.R + R0) * 0.9)) continue;
    vus.push({ cx, cz, R: R0 });
    const fill = remplissage(cx, cz, R0 * 1.4);
    if (fill > 0.8) { rapport.push(`(x ${cx.toFixed(2)} z ${cz.toFixed(2)} : corps plein de face, pas rond — laissé à l'aile/au flanc)`); continue; }
    const nom = `nacelle_${pods.length + 1}`;
    const res = nacelle(nom, top, side, cx, cz, R0, sombre);
    if (!res) continue;
    pods.push({ cx, cz, R: R0, ...res });
  }
  pods.sort((p, q) => p.cx - q.cx);
  pods.forEach((p, n) => {
    const nom = pods.length > 1 ? `nacelle_${n + 1}` : "nacelle";
    const src = p.src.replace(/^nacelle_\d+ = /, `${nom} = `).replace(/mat\("nacelle_\d+"/, `mat("${nom}"`);
    const zone: Zone = { x: [p.cx - p.R, p.cx + p.R], y: [p.y0, p.y1], z: [p.cz - p.R, p.cz + p.R] };
    pieces.push({ piece: nom, type: "revolution", zone, materiau: nom, couleur: sombre, miroir: true, source: src, note: `rond, rayon ${p.R.toFixed(2)} m, axe en x ${p.cx.toFixed(2)} z ${p.cz.toFixed(2)}, y ${p.y0.toFixed(2)}..${p.y1.toFixed(2)}` });
    rapport.push(`${nom} : révolution rayon ${p.R.toFixed(2)} en x ±${p.cx.toFixed(2)}, z ${p.cz.toFixed(2)}, y ${p.y0.toFixed(2)}..${p.y1.toFixed(2)} (miroir)`);
  });

  // Flanc : entre la coque et la première nacelle, un caisson (loft à section carrée arrondie) s'il y a de la place.
  const xIn = pods.length ? pods[0]!.cx - pods[0]!.R * 0.6 : halfW;
  if (xIn - halfW > span * 0.04) {
    const fb: number[] = [], ft: number[] = [];
    for (let i = 0; i < face.w; i++) {
      const x = A(face, i);
      if (x < halfW || x > xIn) continue;
      const runs = plein(face, O, i, false);
      if (!runs.length) continue;
      const r = runs.reduce((p, q) => (q[1] - q[0] > p[1] - p[0] ? q : p));
      fb.push(r[0]); ft.push(r[1]);
    }
    if (fb.length > 2) {
      // Longueur : les rangées du dessus (épais) qui couvrent au moins 40 % de la largeur du flanc.
      let fy0 = 1e9, fy1 = -1e9;
      for (let j = 0; j < top.h; j++) {
        let n = 0, t = 0;
        for (let i = 0; i < top.w; i++) { const x = A(top, i); if (x < halfW || x > xIn) continue; t++; if (topO[j * top.w + i]) n++; }
        if (t && n / t >= 0.4) { fy0 = Math.min(fy0, B(top, j)); fy1 = Math.max(fy1, B(top, j)); }
      }
      if (fy1 < fy0) { fy0 = ty0; fy1 = ty1; }
      const zone: Zone = { x: [halfW * 0.85, xIn], y: [fy0, fy1], z: [pct(fb, 0.3), pct(ft, 0.7)] };
      if (zone.z[1] - zone.z[0] > span * 0.03) try {
        pieces.push({ piece: "flanc", type: "loft", zone, materiau: "flanc", couleur: accent, miroir: true,
          source: loftSculta(cv, { nom: "flanc", materiau: "flanc", couleur: accent, zone, lissage: 4, exposant: 4 }),
          note: `caisson latéral x ${zone.x[0].toFixed(2)}..${zone.x[1].toFixed(2)}` });
        rapport.push(`flanc : loft carré arrondi x ${zone.x[0].toFixed(2)}..${xIn.toFixed(2)}, z ${zone.z[0].toFixed(2)}..${zone.z[1].toFixed(2)} (miroir)`);
      } catch { /* zone vide */ }
    }
  }

  // 3. Aile : la plaque du contour de dessus, à la hauteur des nacelles ; épaisseur = la plus fine barre de face
  //    entre la coque et le bout d'aile.
  const zRef = pods.length ? pods[0]!.cz : (zLo + zHi) / 2;
  const xOut = pods.length ? pods[0]!.cx + pods[0]!.R : halfW * 1.5;
  const eps: number[] = [], zcs: number[] = [];
  for (let x = halfW + s * 2; x < fx1; x += s * 3) {
    if (pods.some((p) => Math.abs(x - p.cx) < p.R * 1.2)) continue;
    const col = plein(face, face.d, Math.round((x - face.a0) / s - 0.5), false);
    if (!col.length) continue;
    const w = col.reduce((b, k) => (Math.abs((k[0] + k[1]) / 2 - zRef) < Math.abs((b[0] + b[1]) / 2 - zRef) ? k : b));
    if (w[0] <= zRef + span * 0.05 && w[1] >= zRef - span * 0.05) { eps.push(w[1] - w[0]); zcs.push((w[0] + w[1]) / 2); }
  }
  if (eps.length) {
    const k = eps.indexOf(Math.min(...eps));
    const ep = Math.min(Math.max(span * 0.012, eps[k]!), span * 0.03), zc = zcs[k]!;
    // Étendue en Y de la partie épaisse du dessus hors coque : les canons et antennes qui dépassent n'en font pas partie.
    let wy0 = 1e9, wy1 = -1e9;
    for (let j = 0; j < top.h; j++) for (let i = 0; i < top.w; i++) if (topO[j * top.w + i] && A(top, i) > halfW * 1.1) { wy0 = Math.min(wy0, B(top, j)); wy1 = Math.max(wy1, B(top, j)); }
    if (wy1 < wy0) { wy0 = ty0; wy1 = ty1; }
    const zone: Zone = { x: [halfW * 0.6, tx1], y: [wy0, wy1], z: [zc - ep / 2, zc + ep / 2] };
    pieces.push({ piece: "aile", type: "plaque", zone, materiau: "aile", couleur: accent, miroir: true,
      source: plaqueSculta(c, { nom: "aile", materiau: "aile", couleur: accent, zone, vue: "dessus", epaisseur: ep, centre: zc }),
      note: `contour de la vue de dessus au-delà de x ${zone.x[0].toFixed(2)}, épaisseur ${ep.toFixed(2)} m à z ${zc.toFixed(2)}` });
    rapport.push(`aile : plaque (contour du dessus) x ${zone.x[0].toFixed(2)}..${tx1.toFixed(2)}, z ${zc.toFixed(2)}, épaisseur ${ep.toFixed(2)} (miroir)`);
  }

  // 4. Panneau de bout d'aile : la plus grande partie de la face au-delà des nacelles, si elle est haute.
  const bout = new Uint8Array(face.w * face.h);
  for (let i = 0; i < bout.length; i++) bout[i] = face.d[i] && A(face, i % face.w) > xOut + s * 2 ? 1 : 0;
  // Colonne la plus haute au-delà de la première nacelle : le panneau, s'il est nettement plus haut que l'aile.
  const hcol = (i: number) => plein(face, bout, i, false).reduce((t, [p, q]) => t + q - p, 0);
  let bi = -1, bh = 0;
  for (let i = 0; i < face.w; i++) { const h = hcol(i); if (h > bh) { bh = h; bi = i; } }
  if (bi >= 0 && bh > span * 0.1) {
    let i0 = bi, i1 = bi;
    while (i0 > 0 && hcol(i0 - 1) > bh * 0.75) i0--;
    while (i1 < face.w - 1 && hcol(i1 + 1) > bh * 0.75) i1++;
    const cx = (A(face, i0) + A(face, i1)) / 2, e = Math.max(span * 0.012, (i1 - i0 + 1) * s);
    const zr = plein(face, bout, bi, false), z0 = Math.min(...zr.map((r) => r[0])), z1 = Math.max(...zr.map((r) => r[1]));
    const ti = Math.round((cx - top.a0) / s - 0.5);
    const run = plein(top, top.d, Math.min(top.w - 1, Math.max(0, ti)), false).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
    if (run) {
      pieces.push({ piece: "panneau", type: "plaque", zone: { x: [cx - e / 2, cx + e / 2], y: run, z: [z0, z1] }, materiau: "panneau", couleur: accent, miroir: true,
        source: panneau("panneau", cx, e, run[0], run[1], z0, z1, accent), note: `panneau vertical en x ${cx.toFixed(2)}` });
      rapport.push(`panneau : vertical x ±${cx.toFixed(2)}, y ${run[0].toFixed(2)}..${run[1].toFixed(2)}, z ${z0.toFixed(2)}..${z1.toFixed(2)} (miroir)`);
    }
  }
  // 5. Tubes : les parties fines et longues (selon Y) de la vue de dessus, côté x > 0 hors coque → cylindres
  //    (canons, antennes) à la hauteur lue sur la face.
  const fins = new Uint8Array(top.w * top.h);
  for (let i = 0; i < fins.length; i++) fins[i] = top.d[i] && !topO[i] && A(top, i % top.w) > halfW ? 1 : 0;
  const tubes = composantes(top, fins)
    .filter((k) => { const L = (k.j1 - k.j0 + 1) * s, W = (k.i1 - k.i0 + 1) * s; return L > span * 0.06 && L > W * 4; })
    .sort((p, q) => q.n - p.n).slice(0, 4);
  tubes.forEach((k, n) => {
    const nom = tubes.length > 1 ? `tube_${n + 1}` : "tube";
    // Rayon : largeur médiane des rangées (vue de dessus).
    const larg: number[] = [];
    for (let j = k.j0; j <= k.j1; j++) { let w = 0; for (let i = k.i0; i <= k.i1; i++) if (fins[j * top.w + i]) w++; if (w) larg.push(w * s); }
    const r = Math.max(span * 0.006, pct(larg, 0.5) / 2);
    const cx = A(top, (k.i0 + k.i1) / 2);
    // Le tube touche le corps par un bout : on le prolonge d'un rayon dans le corps.
    const y0 = B(top, k.j0) - s / 2 - r * 2, y1 = B(top, k.j1) + s / 2;
    const col = plein(face, face.d, Math.round((cx - face.a0) / s - 0.5), false);
    const zr = pods.length ? pods[0]!.cz : (zLo + zHi) / 2;
    const zc = col.length ? col.reduce((b, q) => (Math.abs((q[0] + q[1]) / 2 - zr) < Math.abs((b[0] + b[1]) / 2 - zr) ? q : b)) : [zr, zr];
    const cz = (zc[0] + zc[1]) / 2;
    const src = `${nom} = cylinder(${f(r)}, ${f(y1 - y0)}, segs=24) | rot(90,0,0) | move(${f(cx)},${f((y0 + y1) / 2)},${f(cz)}) | mat("${nom}", color=(${sombre.map(f).join(",")}))\n`;
    pieces.push({ piece: nom, type: "revolution", zone: { x: [cx - r, cx + r], y: [y0, y1], z: [cz - r, cz + r] }, materiau: nom, couleur: sombre, miroir: true, source: src,
      note: `tube rayon ${r.toFixed(2)} m en x ${cx.toFixed(2)}, y ${y0.toFixed(2)}..${y1.toFixed(2)}` });
    rapport.push(`${nom} : cylindre rayon ${r.toFixed(2)} en x ±${cx.toFixed(2)}, z ${cz.toFixed(2)}, y ${y0.toFixed(2)}..${y1.toFixed(2)} (miroir)`);
  });
  return { pieces, rapport };
}
