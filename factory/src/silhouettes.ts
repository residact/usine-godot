// Pièces lisses tirées des vues de référence : le code mesure, tranche par tranche, les contours des silhouettes
// (mesurer_references) dans la zone d'une pièce, et écrit un script sculta aux formes propres :
//  - « loft » : sections arrondies (superellipse) dont la largeur vient de la vue de dessus et le haut/bas de la vue
//    de côté → coque, verrière, nacelle, réservoir ;
//  - « revolution » : rayon le long de l'axe (moyenne dessus/côté) → propulseur, canon, roue, parfaitement ronds ;
//  - « plaque » : contour de la vue de dessus (ou de côté) dans la zone, épaisseur constante → aile, dérive, aileron.
// Repère sculta : X à droite, Y vers l'avant, Z en haut, mètres, centré sur les silhouettes.

export type Plan = "xy" | "yz" | "xz";
/** Contours des silhouettes par plan (points [a, b] du plan : xy = (x, y), yz = (y, z), xz = (x, z)). */
export type Contours = Partial<Record<Plan, number[][][]>>;
export type Zone = { x: [number, number]; y: [number, number]; z: [number, number] };

/** Abscisses où une ligne `b = v` coupe les contours (coordonnée a), triées. */
function crossings(polys: number[][][], v: number): number[] {
  const out: number[] = [];
  for (const p of polys) {
    for (let i = 0; i < p.length; i++) {
      const [a1, b1] = p[i]!, [a2, b2] = p[(i + 1) % p.length]!;
      if ((b1! <= v && b2! > v) || (b2! <= v && b1! > v)) out.push(a1! + ((v - b1!) / (b2! - b1!)) * (a2! - a1!));
    }
  }
  return out.sort((x, y) => x - y);
}

/**
 * Partie pleine principale de la ligne `b = v`, coupée à [lo, hi] : le plus long intervalle, avec ses voisins à moins
 * de `gap` (un trait de détourage) ; les morceaux séparés (train, canon voisin) sont ignorés. null si rien.
 */
function extent(polys: number[][][], v: number, lo: number, hi: number, gap = 0.12): [number, number] | null {
  const c = crossings(polys, v);
  const iv: [number, number][] = [];
  for (let i = 0; i + 1 < c.length; i += 2) {
    const a = Math.max(lo, c[i]!), b = Math.min(hi, c[i + 1]!);
    if (b > a) iv.push([a, b]);
  }
  if (!iv.length) return null;
  let k = 0;
  iv.forEach((x, i) => { if (x[1] - x[0] > iv[k]![1] - iv[k]![0]) k = i; });
  let [a, b] = iv[k]!;
  for (let i = k - 1; i >= 0 && a - iv[i]![1] < gap; i--) a = iv[i]![0];
  for (let i = k + 1; i < iv.length && iv[i]![0] - b < gap; i++) b = iv[i]![1];
  return [a, b];
}

/** Extrémités pleines d'une ligne `a = u` (crossings selon b) : on échange les rôles des coordonnées. */
const swap = (polys: number[][][]) => polys.map((p) => p.map(([a, b]) => [b!, a!]));

/** Lissage (passes de filtre 1-2-1, bouts fixes) d'une suite, pour effacer le grain des contours. */
function soften(v: number[], passes = 3): number[] {
  let o = v;
  for (let p = 0; p < passes; p++) o = o.map((x, i) => (i === 0 || i === o.length - 1 ? x : (o[i - 1]! + 2 * x + o[i + 1]!) / 4));
  return o;
}

const f = (n: number) => (Math.round(n * 1000) / 1000).toString();

/**
 * Vues rendues cohérentes : la hauteur de la vue de face (souvent un peu en perspective, mise à l'échelle par sa
 * largeur) est recalée sur celle de la vue de côté, pour que z veuille dire la même chose dans les deux.
 */
export function harmoniser(c: Contours): Contours {
  if (!c.xz || !c.yz) return c;
  const fz = c.xz.flat().map((p) => p[1]!), sz = c.yz.flat().map((p) => p[1]!);
  const f0 = Math.min(...fz), f1 = Math.max(...fz), s0 = Math.min(...sz), s1 = Math.max(...sz);
  if (!(f1 > f0)) return c;
  const k = (s1 - s0) / (f1 - f0);
  return { ...c, xz: c.xz.map((p) => p.map(([x, z]) => [x!, s0 + (z! - f0) * k])) };
}

/** Profils d'une zone le long de Y : x0/x1 (vue de dessus), z0/z1 (vue de côté), par station. */
export function profils(c: Contours, zone: Zone, stations = 48, lissage = 3) {
  if (!c.xy || !c.yz) throw new Error("il faut les vues de dessus (ou dessous) et de côté mesurées");
  const top = c.xy;            // (x, y) : ligne y = v → x
  const side = swap(c.yz);     // (y, z) → (z, y) : ligne y = v → z
  const rows: { y: number; x0: number; x1: number; z0: number; z1: number }[] = [];
  const [ya, yb] = zone.y[0] < zone.y[1] ? zone.y : [zone.y[1], zone.y[0]];
  for (let k = 0; k <= stations; k++) {
    const y = ya + ((yb - ya) * k) / stations;
    const ex = extent(top, y, Math.min(...zone.x), Math.max(...zone.x));
    const ez = extent(side, y, Math.min(...zone.z), Math.max(...zone.z));
    if (ex && ez) rows.push({ y, x0: ex[0], x1: ex[1], z0: ez[0], z1: ez[1] });
  }
  // La plus longue suite continue (une zone mal posée peut laisser des trous).
  let best: typeof rows = [], cur: typeof rows = [];
  const step = (yb - ya) / stations;
  for (const r of rows) {
    if (cur.length && r.y - cur[cur.length - 1]!.y > step * 1.5) cur = [];
    cur.push(r);
    if (cur.length > best.length) best = [...cur];
  }
  if (best.length < 3) throw new Error("zone vide : elle ne recouvre pas les silhouettes de dessus et de côté (vérifie x, y, z)");
  const x0 = soften(best.map((r) => r.x0), lissage), x1 = soften(best.map((r) => r.x1), lissage);
  const z0 = soften(best.map((r) => r.z0), lissage), z1 = soften(best.map((r) => r.z1), lissage);
  return best.map((r, i) => ({ y: r.y, x0: x0[i]!, x1: x1[i]!, z0: z0[i]!, z1: z1[i]! }));
}

/** Section superellipse (exposant n : 2 = ellipse, 3-4 = carré arrondi), M points, sens trigonométrique. */
function section(cx: number, cz: number, a: number, b: number, n: number, m: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < m; i++) {
    const t = (2 * Math.PI * i) / m;
    const c = Math.cos(t), s = Math.sin(t);
    pts.push([cx + a * Math.sign(c) * Math.abs(c) ** (2 / n), cz + b * Math.sign(s) * Math.abs(s) ** (2 / n)]);
  }
  return pts;
}

/**
 * Forme de section tirée de la vue de face : le contour de face coupé à la zone (x, z), échantillonné en `m` rayons
 * depuis son centre et ramené au carré [-1, 1]². null si pas de vue de face ou zone vide.
 */
function faceSection(c: Contours, zone: Zone, m: number, symetrique: boolean): [number, number][] | null {
  if (!c.xz) return null;
  const xs = [Math.min(...zone.x), Math.max(...zone.x)], zs = [Math.min(...zone.z), Math.max(...zone.z)];
  const cols = swap(c.xz); // (z, x) : verticale x = u → z
  // Étendue verticale de face à chaque x, puis horizontale à chaque z : on lit le contour par rayons.
  const N = 64;
  const top: number[] = [], bot: number[] = [], xsS: number[] = [];
  for (let i = 0; i <= N; i++) {
    const x = xs[0]! + ((xs[1]! - xs[0]!) * i) / N;
    const e = extent(cols, x, zs[0]!, zs[1]!);
    if (e) { xsS.push(x); bot.push(e[0]); top.push(e[1]); }
  }
  if (xsS.length < 4) return null;
  const x0 = xsS[0]!, x1 = xsS[xsS.length - 1]!;
  const z0 = Math.min(...bot), z1 = Math.max(...top);
  const cx = symetrique ? 0 : (x0 + x1) / 2, ax = symetrique ? Math.max(Math.abs(x0), Math.abs(x1)) : (x1 - x0) / 2;
  const cz = (z0 + z1) / 2, az = (z1 - z0) / 2;
  if (ax <= 0 || az <= 0) return null;
  // Contour fermé : le dessus de gauche à droite, puis le dessous de droite à gauche (forme « en colonnes »).
  const tl = soften(top, 3), bl = soften(bot, 3);
  const ring: [number, number][] = [];
  for (let i = 0; i < xsS.length; i++) ring.push([(xsS[i]! - cx) / ax, (tl[i]! - cz) / az]);
  for (let i = xsS.length - 1; i >= 0; i--) ring.push([(xsS[i]! - cx) / ax, (bl[i]! - cz) / az]);
  // Rééchantillonnage en m rayons depuis le centre (un point par angle) : sections compatibles entre elles.
  const out: [number, number][] = [];
  for (let k = 0; k < m; k++) {
    const t = (2 * Math.PI * k) / m;
    const dx = Math.cos(t), dz = Math.sin(t);
    let best = 0;
    for (let i = 0; i < ring.length; i++) {
      const [ax1, az1] = ring[i]!, [ax2, az2] = ring[(i + 1) % ring.length]!;
      // Intersection du rayon (0,0)+s(dx,dz) avec le segment.
      const ex = ax2 - ax1, ez = az2 - az1, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const s = (ax1 * ez - az1 * ex) / den, u = (ax1 * dz - az1 * dx) / den;
      if (s > 0 && u >= 0 && u <= 1) best = Math.max(best, s);
    }
    out.push([dx * (best || 1), dz * (best || 1)]);
  }
  if (symetrique) for (let k = 0; k < m; k++) {
    const j = (m - k + m / 2) % m; // miroir gauche/droite : angle π − t
    const r = (Math.hypot(...out[k]!) + Math.hypot(...out[j]!)) / 2, t = (2 * Math.PI * k) / m;
    out[k] = [Math.cos(t) * r, Math.sin(t) * r];
  }
  return out;
}

export type LoftOpts = {
  nom: string; materiau: string; couleur: [number, number, number]; zone: Zone; stations?: number; symetrique?: boolean; lisse?: number;
  section?: "superellipse" | "face";  // forme des sections (défaut superellipse ; "face" : la silhouette de face dans la zone)
  exposant?: number;                   // superellipse : 2 = ellipse, 3-4 = carré arrondi
  lissage?: number;                    // passes de lissage des profils (défaut 3 ; 0 = contours bruts)
};

/**
 * Loft le long de Y : à chaque station, une superellipse inscrite dans l'étendue des silhouettes (dessus : x,
 * côté : z) dans la zone. `symetrique` : centrée en x = 0 (coque d'un objet symétrique).
 */
export function loftSculta(c0: Contours, o: LoftOpts): string {
  const c = harmoniser(c0);
  const rows = profils(c, o.zone, o.stations ?? 48, o.lissage ?? 3);
  const n = o.exposant ?? 2.5;
  const M = 48;
  const shape = o.section === "face" ? faceSection(c, o.zone, M, !!o.symetrique) : null;
  const secs = rows.map((r) => {
    const half = o.symetrique ? Math.max(Math.abs(r.x0), Math.abs(r.x1)) : (r.x1 - r.x0) / 2;
    const cx = o.symetrique ? 0 : (r.x0 + r.x1) / 2;
    const a = Math.max(0.01, half), b = Math.max(0.01, (r.z1 - r.z0) / 2), cz = (r.z0 + r.z1) / 2;
    const pts = shape ? shape.map(([u, v]) => [cx + u * a, cz + v * b] as [number, number]) : section(cx, cz, a, b, n, M);
    // loft le long de Z puis rot(90,0,0) : la station z = −y devient Y = y, la section (x, y) devient (X, Z).
    return `(${f(-r.y)},[${pts.map(([x, z]) => `(${f(x)},${f(z)})`).join(",")}])`;
  });
  // Stations décroissantes en −y : le loft veut des hauteurs croissantes.
  secs.reverse();
  return `${o.nom} = loft([${secs.join(", ")}]) | rot(90,0,0) | smooth(${o.lisse ?? 60}) | mat("${o.materiau}", color=(${o.couleur.map(f).join(",")}))\n`;
}

export type RevolutionOpts = {
  nom: string; materiau: string; couleur: [number, number, number]; zone: Zone; stations?: number; segments?: number; lisse?: number;
  rayon?: "dessus" | "cote" | "moyenne";  // vue d'où vient le rayon (défaut : dessus)
  centre_z?: number;                       // hauteur de l'axe (défaut : vue de face si mesurée, sinon vue de côté)
  lissage?: number;                        // passes de lissage du profil (défaut 3)
};

/** Hauteur du centre de la silhouette de face sur la verticale x = cx, dans [z0, z1] (null si pas de vue de face). */
function faceCentre(c: Contours, cx: number, z: [number, number]): number | null {
  if (!c.xz) return null;
  const e = extent(swap(c.xz), cx, Math.min(...z), Math.max(...z));
  return e ? (e[0] + e[1]) / 2 : null;
}

/** Corps de révolution d'axe parallèle à Y, centré sur la zone mesurée ; rayon le long de l'axe tiré des silhouettes. */
export function revolutionSculta(c0: Contours, o: RevolutionOpts): string {
  const c = harmoniser(c0);
  const rows = profils(c, o.zone, o.stations ?? 48, o.lissage ?? 3);
  const cx = rows.reduce((s, r) => s + (r.x0 + r.x1) / 2, 0) / rows.length;
  const cz = o.centre_z ?? faceCentre(c, cx, o.zone.z) ?? rows.reduce((s, r) => s + (r.z0 + r.z1) / 2, 0) / rows.length;
  const src = o.rayon ?? "dessus";
  const rad = (r: (typeof rows)[number]) => (src === "dessus" ? (r.x1 - r.x0) / 2 : src === "cote" ? (r.z1 - r.z0) / 2 : ((r.x1 - r.x0) / 2 + (r.z1 - r.z0) / 2) / 2);
  const prof = rows.map((r) => [Math.max(0.01, rad(r)), -r.y] as const).reverse();
  // Fermé aux deux bouts sur l'axe (r ≈ 0) : un solide étanche.
  const pts = [[0.001, prof[0]![1]], ...prof, [0.001, prof[prof.length - 1]![1]]];
  return `${o.nom} = revolve([${pts.map(([r, z]) => `(${f(r!)},${f(z!)})`).join(",")}], segs=${o.segments ?? 48}) | rot(90,0,0) | move(${f(cx)},0,${f(cz)}) | smooth(${o.lisse ?? 60}) | mat("${o.materiau}", color=(${o.couleur.map(f).join(",")}))\n`;
}

export type PlaqueOpts = { nom: string; materiau: string; couleur: [number, number, number]; zone: Zone; vue?: "dessus" | "cote"; epaisseur: number; centre?: number };

/**
 * Plaque : le contour d'une vue coupé à la zone, extrudé sur `epaisseur` autour de `centre` (z pour la vue de
 * dessus : aile ; x pour la vue de côté : dérive). Contour exact, faces planes nettes.
 */
export function plaqueSculta(c: Contours, o: PlaqueOpts): string {
  const vue = o.vue ?? "dessus";
  const polys = vue === "dessus" ? c.xy : c.yz;
  if (!polys) throw new Error(`vue ${vue} non mesurée`);
  const e = o.epaisseur / 2, m = o.centre ?? 0;
  const prisms = polys.map((p) => `extrude2d([${p.map(([a, b]) => `(${f(a!)},${f(b!)})`).join(",")}], ${f(m - e)}, ${f(m + e)})`);
  const all = prisms.length > 1 ? `union([${prisms.join(", ")}])` : prisms[0];
  const z = o.zone;
  const bx = `box(${f(Math.abs(z.x[1] - z.x[0]))}, ${f(Math.abs(z.y[1] - z.y[0]))}, ${f(Math.abs(z.z[1] - z.z[0]))}, at=(${f((z.x[0] + z.x[1]) / 2)}, ${f((z.y[0] + z.y[1]) / 2)}, ${f((z.z[0] + z.z[1]) / 2)}))`;
  const orient = vue === "dessus" ? "" : " | rot(90,0,90)";
  return `${o.nom} = ${all}${orient} | intersect(${bx}) | mat("${o.materiau}", color=(${o.couleur.map(f).join(",")}))\n`;
}

/** Tableau lisible des étendues pleines par station (pour choisir les zones des pièces). */
export function tableau(c: Contours, stations = 24): string {
  if (!c.xy || !c.yz) return "";
  const ys = c.xy.flat().map((p) => p[1]!);
  const y0 = Math.min(...ys), y1 = Math.max(...ys);
  const lines = ["y (avant +) | dessus : intervalles en x | côté : intervalles en z"];
  const iv = (cr: number[]) => { const o: string[] = []; for (let i = 0; i + 1 < cr.length; i += 2) o.push(`${cr[i]!.toFixed(2)}..${cr[i + 1]!.toFixed(2)}`); return o.join(" ") || "—"; };
  for (let k = 0; k <= stations; k++) {
    const y = y1 - ((y1 - y0) * k) / stations;
    lines.push(`${y.toFixed(2)} | ${iv(crossings(c.xy, y))} | ${iv(crossings(swap(c.yz), y))}`);
  }
  return lines.join("\n");
}

export type BulleOpts = { nom: string; materiau: string; couleur: [number, number, number]; zone: Zone; sommet?: number; stations?: number };

/**
 * Bulle (verrière, cockpit, dôme) : goutte lisse posée sur z = zone.z[0] et culminant à zone.z[1], largeur zone.x,
 * longueur zone.y ; le point haut est à `sommet` (0 = arrière, 1 = avant ; défaut 0.4). La moitié basse s'enfonce
 * dans le support (30 % de la hauteur) pour qu'il n'y ait pas de jour. Pas besoin des contours : forme propre garantie.
 */
export function bulleSculta(o: BulleOpts): string {
  const [x0, x1] = o.zone.x[0] < o.zone.x[1] ? o.zone.x : [o.zone.x[1], o.zone.x[0]];
  const [y0, y1] = o.zone.y[0] < o.zone.y[1] ? o.zone.y : [o.zone.y[1], o.zone.y[0]];
  const [z0, z1] = o.zone.z[0] < o.zone.z[1] ? o.zone.z : [o.zone.z[1], o.zone.z[0]];
  const W = (x1 - x0) / 2, cx = (x0 + x1) / 2, H = z1 - z0, p = Math.min(0.85, Math.max(0.15, o.sommet ?? 0.4));
  const n = o.stations ?? 32, M = 40;
  const secs: string[] = [];
  for (let k = 0; k <= n; k++) {
    const u = k / n, y = y0 + (y1 - y0) * u;
    const t = u < p ? (p - u) / p : (u - p) / (1 - p);
    const g = Math.max(0.04, Math.sqrt(Math.max(0, 1 - t * t)));
    const a = Math.max(0.01, W * g ** 0.6), h = Math.max(0.01, H * g), d = Math.max(0.01, H * 0.3 * g);
    const pts: string[] = [];
    for (let i = 0; i < M; i++) {
      const th = (2 * Math.PI * i) / M, s = Math.sin(th);
      pts.push(`(${f(cx + a * Math.cos(th))},${f(z0 + (s >= 0 ? h : d) * s)})`);
    }
    secs.push(`(${f(-y)},[${pts.join(",")}])`);
  }
  secs.reverse();
  return `${o.nom} = loft([${secs.join(", ")}]) | rot(90,0,0) | smooth(60) | mat("${o.materiau}", color=(${o.couleur.map(f).join(",")}))\n`;
}

/**
 * Verrière qui ÉPOUSE une pièce support (coque) : la peau du support, gonflée de quelques %, découpée par
 * l'ellipsoïde de la zone (centre en x/y de la zone, à la hauteur zone.z[0], demi-hauteur zone.z[1] − zone.z[0]).
 * `support` : l'expression sculta du support (sans son mat). Jamais d'œuf posé : la vitre suit la forme de la coque.
 */
export function bulleSurSculta(support: string, o: { nom: string; materiau: string; couleur: [number, number, number]; zone: Zone }): string {
  const [x0, x1] = [Math.min(...o.zone.x), Math.max(...o.zone.x)], [y0, y1] = [Math.min(...o.zone.y), Math.max(...o.zone.y)], [z0, z1] = [Math.min(...o.zone.z), Math.max(...o.zone.z)];
  const ell = `sphere(1, segs=64) | scale(${f(Math.max(0.01, (x1 - x0) / 2))}, ${f(Math.max(0.01, (y1 - y0) / 2))}, ${f(Math.max(0.01, z1 - z0))}) | move(${f((x0 + x1) / 2)}, ${f((y0 + y1) / 2)}, ${f(z0)})`;
  return `_support = ${support}\n_dome = ${ell}\n${o.nom} = _support | scale(1.03, 1.01, 1.05) | intersect(_dome) | mat("${o.materiau}", color=(${o.couleur.map(f).join(",")}))\n`;
}

/** Expression d'une pièce générée (« nom = expr | mat(...) » sur une ligne), sans son matériau ; null sinon. */
export function exprPiece(source: string, nom: string): string | null {
  const line = source.split("\n").find((l) => l.startsWith(`${nom} = `));
  if (!line) return null;
  const expr = line.slice(nom.length + 3);
  const k = expr.lastIndexOf("| mat(");
  return (k > 0 ? expr.slice(0, k) : expr).trim() || null;
}
