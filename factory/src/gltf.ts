// Assemblage de .glb sans dépendance : plusieurs pièces (chacune un .glb) placées dans un seul .glb, avec les réglages
// de matière de l'atelier (couleur, métal, rugosité, émission, texture) écrits dans les matériaux glTF. Une texture posée
// sur une pièce sans UV reçoit des UV par projection selon la normale dominante (« boîte »), en mètres : la visionneuse de
// l'interface (web/viewer3d.js, boxUv) calcule exactement les mêmes, pour que l'aperçu et le jeu se ressemblent.
import { extname } from "node:path";
import { type DepthMap, depthMaps, modelColumns, projectVertices } from "../web/projection.js";

export type Vec3 = [number, number, number];
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export type Reglage = {
  couleur?: string;   // #rrggbb (sRGB)
  metal?: number;     // 0..1
  rugosite?: number;  // 0..1
  emission?: string;  // #rrggbb (sRGB) ; #000000 = éteint
  texture?: string;   // image (PNG/JPEG) : couleur de base, multipliée par `couleur`
  taille?: number;    // mètres couverts par une répétition de la texture (défaut 1)
  decalage?: [number, number]; // glissement de la texture, en répétitions (0..1 = une case)
  angle?: number;     // rotation de la texture, en degrés
  projection?: boolean; // peint avec les vues de référence projetées (planche de projection de l'atelier)
};

/** Planche de projection : image et cadre de chaque vue dans l'image ([u0, v0, largeur, hauteur], 0..1). */
export type Projection = { texture: string; vues: Record<string, number[]>; colonnes?: Record<string, number[]> };

export type AnimEasing = "linear" | "smooth" | "ease_in" | "ease_out";
export type AnimMode = "une_fois" | "boucle" | "ping_pong" | "bascule" | "parametre";
export type AnimKeyframe = { t: number; position?: Vec3; rotation?: Vec3; echelle?: Vec3; visible?: boolean };
export type AnimTrack = { cible: string; pivot?: Vec3; cles: AnimKeyframe[] };
export type AnimationClip = {
  id: string;
  nom: string;
  mode: AnimMode;
  duree: number;
  lissage: AnimEasing;
  description?: string;
  pistes: AnimTrack[];
};
export type PointAttache = { id: string; parent?: string; position: Vec3; rotation?: Vec3; role?: string };

export function evalEasing(u: number, easing: AnimEasing): number {
  const t = Math.max(0, Math.min(1, u));
  if (easing === "linear") return t;
  if (easing === "ease_in") return t * t;
  if (easing === "ease_out") return 1 - (1 - t) * (1 - t);
  return t * t * (3 - 2 * t);
}

export function evalTrackAt(
  track: AnimTrack,
  u: number,
  easing: AnimEasing,
): { position: Vec3; rotation: Vec3; echelle: Vec3; visible: boolean } {
  const cles = [...(track.cles ?? [])].sort((a, b) => a.t - b.t);
  if (!cles.length) return { position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1], visible: true };
  const c = Math.max(0, Math.min(1, u));
  let a = cles[0]!, b = cles[cles.length - 1]!;
  if (c <= a.t) b = a;
  else if (c >= b.t) a = b;
  else {
    for (let i = 0; i < cles.length - 1; i++) {
      if (c >= cles[i]!.t && c <= cles[i + 1]!.t) { a = cles[i]!; b = cles[i + 1]!; break; }
    }
  }
  const span = b.t - a.t;
  const k = evalEasing(span > 1e-6 ? (c - a.t) / span : 0, easing);
  const lerp3 = (v0: Vec3 | undefined, v1: Vec3 | undefined, def: Vec3): Vec3 => {
    const p0 = v0 ?? def, p1 = v1 ?? def;
    return [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k, p0[2] + (p1[2] - p0[2]) * k];
  };
  const visible =
    a.visible === false && b.visible === false ? false
      : a.visible === false && c <= a.t + 0.001 ? false
        : b.visible === false && c >= b.t - 0.001 ? false
          : true;
  return {
    position: lerp3(a.position, b.position, [0, 0, 0]),
    rotation: lerp3(a.rotation, b.rotation, [0, 0, 0]),
    echelle: lerp3(a.echelle, b.echelle, [1, 1, 1]),
    visible,
  };
}

export function rotateVecByQuat(v: Vec3, q: [number, number, number, number]): Vec3 {
  const [vx, vy, vz] = v;
  const [qx, qy, qz, qw] = q;
  const ix = qw * vx + qy * vz - qz * vy;
  const iy = qw * vy + qz * vx - qx * vz;
  const iz = qw * vz + qx * vy - qy * vx;
  const iw = -qx * vx - qy * vy - qz * vz;
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}

export type PiecePlacee = { nom: string; piece: string; glb: Buffer; position: Vec3; rotation: Vec3; echelle: Vec3 };

const GLB_MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942;

export function readGlb(buf: Buffer): { json: Json; bin: Buffer } {
  if (buf.length < 20 || buf.readUInt32LE(0) !== GLB_MAGIC) throw new Error("pas un fichier .glb");
  let off = 12, json: Json | null = null, bin = Buffer.alloc(0);
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off), type = buf.readUInt32LE(off + 4);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === JSON_CHUNK) json = JSON.parse(data.toString("utf8"));
    else if (type === BIN_CHUNK) bin = Buffer.from(data);
    off += 8 + len;
  }
  if (!json) throw new Error(".glb sans JSON");
  return { json, bin };
}

export function writeGlb(json: Json, bin: Buffer): Buffer {
  const pad = (b: Buffer, fill: number) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4), fill)]) : b);
  if (bin.length) json.buffers = [{ byteLength: pad(bin, 0).length }];
  else delete json.buffers;
  const j = pad(Buffer.from(JSON.stringify(json), "utf8"), 0x20);
  const b = bin.length ? pad(bin, 0) : null;
  const total = 12 + 8 + j.length + (b ? 8 + b.length : 0);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(GLB_MAGIC, 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  const chunk = (type: number, data: Buffer) => { const h = Buffer.alloc(8); h.writeUInt32LE(data.length, 0); h.writeUInt32LE(type, 4); return [h, data]; };
  return Buffer.concat([head, ...chunk(JSON_CHUNK, j), ...(b ? chunk(BIN_CHUNK, b) : [])]);
}

/** Noms des matériaux d'un .glb (dans l'ordre). */
export function glbMaterials(buf: Buffer): string[] {
  return (readGlb(buf).json.materials ?? []).map((m: Json, i: number) => m.name || `materiau_${i}`);
}

/** #rrggbb sRGB → composantes linéaires (glTF stocke les facteurs de couleur en linéaire). */
export function hexToLinear(hex: string): Vec3 {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`couleur invalide : ${hex} (attendu #rrggbb)`);
  const n = parseInt(m[1]!, 16);
  const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)];
}

/** Quaternion d'Euler en degrés, ordre XYZ (celui de three.js et de l'interface). */
export function quatXYZ([x, y, z]: Vec3): [number, number, number, number] {
  const r = Math.PI / 360;
  const c1 = Math.cos(x * r), c2 = Math.cos(y * r), c3 = Math.cos(z * r);
  const s1 = Math.sin(x * r), s2 = Math.sin(y * r), s3 = Math.sin(z * r);
  return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 + s1 * s2 * c3, c1 * c2 * c3 - s1 * s2 * s3];
}

/**
 * Place la texture : uv' = R(angle)·uv / taille + decalage, soit exactement Matrix3.setUvTransform de three.js
 * (centre 0) qu'utilise l'aperçu de l'interface avec offset = decalage, repeat = 1/taille, rotation = angle.
 */
export function transformUv(uv: Float32Array, r: Pick<Reglage, "taille" | "decalage" | "angle">): Float32Array {
  const k = 1 / (r.taille && r.taille > 0 ? r.taille : 1), a = ((r.angle ?? 0) * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a), [tx, ty] = r.decalage ?? [0, 0];
  const out = new Float32Array(uv.length);
  for (let i = 0; i < uv.length; i += 2) {
    const u = uv[i]!, v = uv[i + 1]!;
    out[i] = k * c * u + k * s * v + tx;
    out[i + 1] = -k * s * u + k * c * v + ty;
  }
  return out;
}

/** UV « boîte » : projection selon l'axe dominant de la normale, 1 répétition = `taille` mètres. Même calcul que boxUv (web). */
export function boxUv(pos: Float32Array, nrm: Float32Array | null, taille: number): Float32Array {
  const n = pos.length / 3, uv = new Float32Array(n * 2), k = 1 / (taille > 0 ? taille : 1);
  for (let i = 0; i < n; i++) {
    const x = pos[3 * i]!, y = pos[3 * i + 1]!, z = pos[3 * i + 2]!;
    const ax = nrm ? Math.abs(nrm[3 * i]!) : 0, ay = nrm ? Math.abs(nrm[3 * i + 1]!) : 1, az = nrm ? Math.abs(nrm[3 * i + 2]!) : 0;
    let u: number, v: number;
    if (ax >= ay && ax >= az) { u = z; v = -y; } else if (ay >= az) { u = x; v = z; } else { u = x; v = -y; }
    uv[2 * i] = u * k; uv[2 * i + 1] = v * k;
  }
  return uv;
}

const COMPS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** Lit un accesseur flottant (VEC3 attendu) d'un glTF fusionné. */
export type Mat4 = number[]; // colonne par colonne, comme glTF

const IDENT: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function mul(a: Mat4, b: Mat4): Mat4 {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

export function trs(t: number[] = [0, 0, 0], q: number[] = [0, 0, 0, 1], sc: number[] = [1, 1, 1]): Mat4 {
  const [x, y, z, w] = q;
  const r = [
    1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w),
    2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w),
    2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y),
  ];
  return [r[0] * sc[0], r[1] * sc[0], r[2] * sc[0], 0, r[3] * sc[1], r[4] * sc[1], r[5] * sc[1], 0, r[6] * sc[2], r[7] * sc[2], r[8] * sc[2], 0, t[0], t[1], t[2], 1];
}

const nodeMatrix = (n: Json): Mat4 => (Array.isArray(n.matrix) && n.matrix.length === 16 ? n.matrix : trs(n.translation, n.rotation, n.scale));

/** Matrice monde de chaque maillage d'une pièce (premier nœud qui l'utilise), sous la matrice `root`. */
export function meshMatrices(g: Json, root: Mat4): Map<number, Mat4> {
  const out = new Map<number, Mat4>();
  const visit = (i: number, parent: Mat4, depth: number) => {
    const n = g.nodes?.[i];
    if (!n || depth > 64) return;
    const m = mul(parent, nodeMatrix(n));
    if (n.mesh !== undefined && !out.has(n.mesh)) out.set(n.mesh, m);
    for (const c of n.children ?? []) visit(c, m, depth + 1);
  };
  for (const r of g.scenes?.[g.scene ?? 0]?.nodes ?? []) visit(r, root, 0);
  return out;
}

/** Inverse transposée de la partie 3 × 3 (pour les normales, miroirs compris). */
export function normalMatrix(m: Mat4): number[] {
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C || 1;
  // cofacteurs / det = inverse transposée, colonne par colonne
  return [A / det, B / det, C / det, -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det, (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det];
}

export type GlbStats = { triangles: number; vertices: number; bytes: number; materials: number };

/** Compte les triangles, sommets, matériaux et octets d'un .glb. */
export function glbStats(buf: Buffer): GlbStats {
  const { json } = readGlb(buf);
  let triangles = 0, vertices = 0;
  for (const mesh of json.meshes ?? []) {
    for (const pr of mesh.primitives ?? []) {
      const pos = pr.attributes?.POSITION !== undefined ? json.accessors?.[pr.attributes.POSITION] : null;
      const vCount = pos?.count ?? 0;
      vertices += vCount;
      const mode = pr.mode ?? 4;
      if (mode === 4) {
        const idx = pr.indices !== undefined ? json.accessors?.[pr.indices] : null;
        triangles += Math.floor((idx?.count ?? vCount) / 3);
      }
    }
  }
  return { triangles, vertices, bytes: buf.length, materials: (json.materials ?? []).length };
}

/** Inverse d'une matrice 4×4 (colonne par colonne). Lève une erreur si la matrice est singulière. */
export function invMat4(m: Mat4): Mat4 {
  const [m00, m10, m20, m30, m01, m11, m21, m31, m02, m12, m22, m32, m03, m13, m23, m33] = m;
  const b00 = m00 * m11 - m10 * m01, b01 = m00 * m21 - m20 * m01, b02 = m00 * m31 - m30 * m01;
  const b03 = m10 * m21 - m20 * m11, b04 = m10 * m31 - m30 * m11, b05 = m20 * m31 - m30 * m21;
  const b06 = m02 * m13 - m12 * m03, b07 = m02 * m23 - m22 * m03, b08 = m02 * m33 - m32 * m03;
  const b09 = m12 * m23 - m22 * m13, b10 = m12 * m33 - m32 * m13, b11 = m22 * m33 - m32 * m23;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) throw new Error("Transformation non inversible (échelle nulle).");
  const inv = 1 / det;
  return [
    (m11 * b11 - m21 * b10 + m31 * b09) * inv, (-m10 * b11 + m20 * b10 - m30 * b09) * inv,
    (m13 * b05 - m23 * b04 + m33 * b03) * inv, (-m12 * b05 + m22 * b04 - m32 * b03) * inv,
    (-m01 * b11 + m21 * b08 - m31 * b07) * inv, (m00 * b11 - m20 * b08 + m30 * b07) * inv,
    (-m03 * b05 + m23 * b02 - m33 * b01) * inv, (m02 * b05 - m22 * b02 + m32 * b01) * inv,
    (m01 * b10 - m11 * b08 + m31 * b06) * inv, (-m00 * b10 + m10 * b08 - m30 * b06) * inv,
    (m03 * b04 - m13 * b02 + m33 * b00) * inv, (-m02 * b04 + m12 * b02 - m32 * b00) * inv,
    (-m01 * b09 + m11 * b07 - m21 * b06) * inv, (m00 * b09 - m10 * b07 + m20 * b06) * inv,
    (-m03 * b03 + m13 * b01 - m23 * b00) * inv, (m02 * b03 - m12 * b01 + m22 * b00) * inv,
  ];
}

const det3 = (m: Mat4) =>
  m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) -
  m[4]! * (m[1]! * m[10]! - m[2]! * m[9]!) +
  m[8]! * (m[1]! * m[6]! - m[2]! * m[5]!);

/**
 * Fige une transformation 4×4 dans les sommets et normales d'un .glb (nœuds remis à l'identité).
 * Si le déterminant 3×3 est négatif (miroir), inverse aussi le sens d'enroulement des triangles.
 */
export function bakeGlbTransform(buf: Buffer, mat: Mat4): Buffer {
  const { json, bin } = readGlb(buf);
  const g: Json = JSON.parse(JSON.stringify(json));
  const chunks: Buffer[] = [Buffer.from(bin)];
  let binLen = bin.length;
  const pushBin = (b: Buffer, target?: number): number => {
    const pad = (4 - (binLen % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); binLen += pad; }
    const at = binLen;
    chunks.push(b); binLen += b.length;
    g.bufferViews ??= [];
    g.bufferViews.push(target ? { buffer: 0, byteOffset: at, byteLength: b.length, target } : { buffer: 0, byteOffset: at, byteLength: b.length });
    return g.bufferViews.length - 1;
  };
  const mats = meshMatrices(g, mat);
  for (const [mi, mesh] of (g.meshes ?? []).entries()) {
    const m = mats.get(mi) ?? mat;
    const n3 = normalMatrix(m);
    const flip = det3(m) < 0;
    for (const pr of mesh.primitives ?? []) {
      const posIdx = pr.attributes?.POSITION;
      if (posIdx === undefined) continue;
      const curBin = Buffer.concat(chunks);
      const pos = readFloats(g, curBin, posIdx);
      if (!pos) throw new Error("Attribut POSITION non flottant (non pris en charge pour la fusion).");
      const count = pos.length / 3;
      const outPos = new Float32Array(pos.length);
      const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < count; i++) {
        const x = pos[3 * i]!, y = pos[3 * i + 1]!, z = pos[3 * i + 2]!;
        const wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        const wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        const wz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
        outPos[3 * i] = wx; outPos[3 * i + 1] = wy; outPos[3 * i + 2] = wz;
        if (wx < min[0]!) min[0] = wx; if (wy < min[1]!) min[1] = wy; if (wz < min[2]!) min[2] = wz;
        if (wx > max[0]!) max[0] = wx; if (wy > max[1]!) max[1] = wy; if (wz > max[2]!) max[2] = wz;
      }
      let outNrm: Float32Array | null = null;
      const nrmIdx = pr.attributes?.NORMAL;
      if (nrmIdx !== undefined) {
        const nrm = readFloats(g, curBin, nrmIdx);
        if (nrm) {
          outNrm = new Float32Array(nrm.length);
          for (let i = 0; i < nrm.length / 3; i++) {
            const a = nrm[3 * i]!, b = nrm[3 * i + 1]!, c = nrm[3 * i + 2]!;
            const nx = n3[0]! * a + n3[3]! * b + n3[6]! * c;
            const ny = n3[1]! * a + n3[4]! * b + n3[7]! * c;
            const nz = n3[2]! * a + n3[5]! * b + n3[8]! * c;
            const l = Math.hypot(nx, ny, nz) || 1;
            outNrm[3 * i] = nx / l; outNrm[3 * i + 1] = ny / l; outNrm[3 * i + 2] = nz / l;
          }
        }
      }
      if (flip && (pr.mode ?? 4) === 4) {
        if (pr.indices !== undefined) {
          const idx = readIndices(g, curBin, pr.indices, count);
          for (let i = 0; i + 2 < idx.length; i += 3) { const tmp = idx[i + 1]!; idx[i + 1] = idx[i + 2]!; idx[i + 2] = tmp; }
          const idxBuf = Buffer.from(idx.buffer, idx.byteOffset, idx.byteLength);
          const bv = pushBin(idxBuf, 34963);
          g.accessors.push({ bufferView: bv, componentType: 5125, count: idx.length, type: "SCALAR" });
          pr.indices = g.accessors.length - 1;
        } else {
          const idx = new Uint32Array(count);
          for (let i = 0; i < count; i++) idx[i] = i;
          for (let i = 0; i + 2 < count; i += 3) { const tmp = idx[i + 1]!; idx[i + 1] = idx[i + 2]!; idx[i + 2] = tmp; }
          const idxBuf = Buffer.from(idx.buffer, idx.byteOffset, idx.byteLength);
          const bv = pushBin(idxBuf, 34963);
          g.accessors.push({ bufferView: bv, componentType: 5125, count: idx.length, type: "SCALAR" });
          pr.indices = g.accessors.length - 1;
        }
      }
      const posBv = pushBin(Buffer.from(outPos.buffer, outPos.byteOffset, outPos.byteLength), 34962);
      g.accessors.push({ bufferView: posBv, componentType: 5126, count, type: "VEC3", min, max });
      pr.attributes.POSITION = g.accessors.length - 1;
      if (outNrm) {
        const nrmBv = pushBin(Buffer.from(outNrm.buffer, outNrm.byteOffset, outNrm.byteLength), 34962);
        g.accessors.push({ bufferView: nrmBv, componentType: 5126, count: outNrm.length / 3, type: "VEC3" });
        pr.attributes.NORMAL = g.accessors.length - 1;
      }
    }
  }
  for (const n of g.nodes ?? []) { delete n.translation; delete n.rotation; delete n.scale; delete n.matrix; }
  return writeGlb(g, Buffer.concat(chunks));
}

/** Boîte englobante (repère de l'assemblage) des pièces placées : coins des bornes de chaque maillage transformés. */
export function assemblyBox(parts: Pick<PiecePlacee, "glb" | "position" | "rotation" | "echelle">[]): { min: Vec3; max: Vec3 } {
  const box = { min: [Infinity, Infinity, Infinity] as Vec3, max: [-Infinity, -Infinity, -Infinity] as Vec3 };
  for (const p of parts) {
    const { json: g } = readGlb(p.glb);
    for (const [mi, m] of meshMatrices(g, trs(p.position, quatXYZ(p.rotation), p.echelle))) {
      for (const pr of g.meshes?.[mi]?.primitives ?? []) {
        const acc = g.accessors?.[pr.attributes?.POSITION];
        if (!acc?.min || !acc?.max) continue;
        for (let k = 0; k < 8; k++) {
          const c = [k & 1 ? acc.max[0] : acc.min[0], k & 2 ? acc.max[1] : acc.min[1], k & 4 ? acc.max[2] : acc.min[2]];
          for (let a = 0; a < 3; a++) {
            const w = m[a] * c[0] + m[4 + a] * c[1] + m[8 + a] * c[2] + m[12 + a];
            box.min[a] = Math.min(box.min[a], w); box.max[a] = Math.max(box.max[a], w);
          }
        }
      }
    }
  }
  if (!Number.isFinite(box.min[0])) return { min: [0, 0, 0], max: [1, 1, 1] };
  return box;
}

/**
 * UV de projection des vues de référence (web/projection.js, le même calcul que la visionneuse) pour des sommets
 * locaux `pos`/`nrm` sous la matrice monde `m`. `maps` : cartes de profondeur de l'assemblage (occlusion).
 */
export function projectUv(pos: Float32Array, nrm: Float32Array | null, m: Mat4, box: { min: Vec3; max: Vec3 }, vues: Record<string, number[]>, maps?: Record<string, DepthMap> | null, colonnes?: Record<string, number[]> | null): Float32Array {
  const n3 = normalMatrix(m);
  const wp = new Float32Array(pos.length), wn = nrm ? new Float32Array(nrm.length) : null;
  for (let i = 0; i < pos.length / 3; i++) {
    const px = pos[i * 3]!, py = pos[i * 3 + 1]!, pz = pos[i * 3 + 2]!;
    wp[i * 3] = m[0]! * px + m[4]! * py + m[8]! * pz + m[12]!;
    wp[i * 3 + 1] = m[1]! * px + m[5]! * py + m[9]! * pz + m[13]!;
    wp[i * 3 + 2] = m[2]! * px + m[6]! * py + m[10]! * pz + m[14]!;
    if (nrm && wn) {
      const a = nrm[i * 3]!, b = nrm[i * 3 + 1]!, c = nrm[i * 3 + 2]!;
      const x = n3[0]! * a + n3[3]! * b + n3[6]! * c, y = n3[1]! * a + n3[4]! * b + n3[7]! * c, z = n3[2]! * a + n3[5]! * b + n3[8]! * c;
      const l = Math.hypot(x, y, z) || 1;
      wn[i * 3] = x / l; wn[i * 3 + 1] = y / l; wn[i * 3 + 2] = z / l;
    }
  }
  return projectVertices(wp, wn, box, vues, maps, colonnes);
}

function readIndices(json: Json, bin: Buffer, index: number | undefined, count: number): Uint32Array {
  if (index === undefined) return Uint32Array.from({ length: count }, (_, i) => i);
  const acc = json.accessors[index];
  const bv = json.bufferViews[acc.bufferView];
  const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = new Uint32Array(acc.count);
  for (let i = 0; i < acc.count; i++) out[i] = acc.componentType === 5125 ? bin.readUInt32LE(base + i * 4) : acc.componentType === 5123 ? bin.readUInt16LE(base + i * 2) : bin.readUInt8(base + i);
  return out;
}

/** Triangles (positions monde, 9 nombres chacun) de toutes les pièces placées : les occultants de la projection. */
export function assemblyTriangles(parts: Pick<PiecePlacee, "glb" | "position" | "rotation" | "echelle">[]): Float32Array {
  const out: number[] = [];
  for (const p of parts) {
    const { json: g, bin } = readGlb(p.glb);
    for (const [mi, m] of meshMatrices(g, trs(p.position, quatXYZ(p.rotation), p.echelle))) {
      for (const pr of g.meshes?.[mi]?.primitives ?? []) {
        if ((pr.mode ?? 4) !== 4 || pr.attributes?.POSITION === undefined) continue;
        const pos = readFloats(g, bin, pr.attributes.POSITION);
        if (!pos) continue;
        const idx = readIndices(g, bin, pr.indices, pos.length / 3);
        for (const i of idx) {
          const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
          out.push(m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
        }
      }
    }
  }
  return Float32Array.from(out);
}

function readFloats(json: Json, bin: Buffer, index: number): Float32Array | null {
  const acc = json.accessors?.[index];
  if (!acc || acc.componentType !== 5126 || acc.bufferView === undefined || acc.sparse) return null;
  const bv = json.bufferViews[acc.bufferView];
  const comps = COMPS[acc.type] ?? 1, stride = bv.byteStride || comps * 4, base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = new Float32Array(acc.count * comps);
  for (let i = 0; i < acc.count; i++) for (let c = 0; c < comps; c++) out[i * comps + c] = bin.readFloatLE(base + i * stride + c * 4);
  return out;
}

const TEX_KEYS = ["baseColorTexture", "metallicRoughnessTexture"] as const;
const MAT_TEX_KEYS = ["normalTexture", "occlusionTexture", "emissiveTexture"] as const;

/**
 * Fusionne les pièces placées en un seul .glb. `reglage(piece, materiau)` donne les réglages d'un matériau ;
 * `lireTexture(chemin)` lit une image de texture. Chaque placement devient un nœud (nom, position, rotation, échelle)
 * parent des nœuds de sa pièce ; les matériaux sont propres à chaque pièce (nom « piece/materiau »).
 */
export function assembleGlb(
  parts: PiecePlacee[],
  reglage: (piece: string, materiau: string) => Reglage | undefined,
  lireTexture: (chemin: string) => Buffer,
  projection?: Projection,
  sortie?: { colonnesModele?: Record<string, number[]> },
  animOpts?: { animations?: AnimationClip[]; points?: PointAttache[] },
): Buffer {
  const out: Json = {
    asset: { version: "2.0", generator: "usine · atelier d'assets" },
    scene: 0, scenes: [{ name: "assemblage", nodes: [] as number[] }],
    nodes: [], meshes: [], accessors: [], bufferViews: [], materials: [], textures: [], images: [], samplers: [],
    animations: [],
  };
  const animations = animOpts?.animations ?? [];
  const points = animOpts?.points ?? [];
  const trackPivotByTarget = new Map<string, Vec3>();
  const animatedTargets = new Set<string>();
  for (const clip of animations) {
    for (const tr of clip.pistes ?? []) {
      animatedTargets.add(tr.cible);
      if (tr.pivot && !trackPivotByTarget.has(tr.cible)) trackPivotByTarget.set(tr.cible, tr.pivot);
    }
  }
  const parentedTargets = new Set(points.map((pt) => pt.parent).filter((p): p is string => !!p));
  const placementNodes = new Map<string, { nodeIdx: number; pivot: Vec3 }>();
  const chunks: Buffer[] = [];
  let binLen = 0;
  const pushBin = (b: Buffer) => {
    const pad = (4 - (binLen % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); binLen += pad; }
    const at = binLen;
    chunks.push(b); binLen += b.length;
    return at;
  };
  const used = new Set<string>(), required = new Set<string>();
  // Matériaux d'une même pièce partagés entre ses placements (un seul exemplaire par pièce).
  const matsOfPiece = new Map<string, Map<number, number>>();
  const texCache = new Map<string, number>();
  let repeatSampler = -1;

  let clampSampler = -1;
  // Boîte englobante de tout l'assemblage (repère du .glb fusionné), pour la projection des vues de référence.
  const box = projection ? assemblyBox(parts) : { min: [0, 0, 0] as Vec3, max: [1, 1, 1] as Vec3 };
  const maps = projection ? depthMaps(assemblyTriangles(parts), box) : null;
  // Étendues du modèle assemblé par colonne : la visionneuse cale l'image exactement comme ici, même sur une pièce seule.
  if (maps && sortie) sortie.colonnesModele = Object.fromEntries(Object.entries(maps).map(([v, m]) => [v, Array.from(modelColumns(m), (x) => Math.round(x * 10000) / 10000)]));

  const addTexture = (chemin: string, clamp = false) => {
    const key = `${clamp ? "clamp:" : ""}${chemin}`;
    const hit = texCache.get(key);
    if (hit !== undefined) return hit;
    const data = lireTexture(chemin);
    const ext = extname(chemin).toLowerCase();
    const mimeType = ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : ext === ".png" ? "image/png" : null;
    if (!mimeType) throw new Error(`texture ${chemin} : PNG ou JPEG attendu`);
    const at = pushBin(data);
    out.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: data.length });
    out.images.push({ name: chemin.split("/").pop(), mimeType, bufferView: out.bufferViews.length - 1 });
    if (clamp) {
      if (clampSampler < 0) { out.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }); clampSampler = out.samplers.length - 1; }
    } else if (repeatSampler < 0) { out.samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }); repeatSampler = out.samplers.length - 1; }
    out.textures.push({ sampler: clamp ? clampSampler : repeatSampler, source: out.images.length - 1 });
    texCache.set(key, out.textures.length - 1);
    return out.textures.length - 1;
  };

  for (const p of parts) {
    const { json: g, bin } = readGlb(p.glb);
    for (const e of g.extensionsUsed ?? []) used.add(e);
    for (const e of g.extensionsRequired ?? []) required.add(e);
    const binAt = pushBin(bin);
    const bvOff = out.bufferViews.length, accOff = out.accessors.length, imgOff = out.images.length;
    const smpOff = out.samplers.length, texOff = out.textures.length, meshOff = out.meshes.length, nodeOff = out.nodes.length;
    for (const bv of g.bufferViews ?? []) out.bufferViews.push({ ...bv, buffer: 0, byteOffset: (bv.byteOffset ?? 0) + binAt });
    for (const a of g.accessors ?? []) {
      const c: Json = { ...a };
      if (c.bufferView !== undefined) c.bufferView += bvOff;
      if (c.sparse) c.sparse = { ...c.sparse, indices: { ...c.sparse.indices, bufferView: c.sparse.indices.bufferView + bvOff }, values: { ...c.sparse.values, bufferView: c.sparse.values.bufferView + bvOff } };
      out.accessors.push(c);
    }
    for (const im of g.images ?? []) out.images.push(im.bufferView !== undefined ? { ...im, bufferView: im.bufferView + bvOff } : { ...im });
    for (const s of g.samplers ?? []) out.samplers.push({ ...s });
    for (const t of g.textures ?? []) out.textures.push({ ...t, ...(t.source !== undefined ? { source: t.source + imgOff } : {}), ...(t.sampler !== undefined ? { sampler: t.sampler + smpOff } : {}) });

    // Matériaux de la pièce : une fois par pièce, avec ses réglages.
    let matMap = matsOfPiece.get(p.piece);
    const textured = new Map<number, Reglage>(); // matériau (index de sortie) → réglages de sa texture
    if (!matMap) {
      matMap = new Map();
      (g.materials ?? []).forEach((m: Json, i: number) => {
        const name = m.name || `materiau_${i}`;
        const c: Json = JSON.parse(JSON.stringify(m));
        c.name = `${p.piece}/${name}`;
        const pbr = (c.pbrMetallicRoughness ??= {});
        for (const k of TEX_KEYS) if (pbr[k]) pbr[k].index += texOff;
        for (const k of MAT_TEX_KEYS) if (c[k]) c[k].index += texOff;
        const r0 = reglage(p.piece, name);
        const r = r0?.projection && !projection ? { ...r0, projection: false } : r0;
        if (r) {
          const alpha = pbr.baseColorFactor?.[3] ?? 1;
          if (r.couleur) pbr.baseColorFactor = [...hexToLinear(r.couleur), alpha];
          else if (r.texture || r.projection) pbr.baseColorFactor = [1, 1, 1, alpha];
          if (r.metal !== undefined) pbr.metallicFactor = r.metal;
          if (r.rugosite !== undefined) pbr.roughnessFactor = r.rugosite;
          if (r.emission) c.emissiveFactor = hexToLinear(r.emission);
          if (r.projection && projection) pbr.baseColorTexture = { index: addTexture(projection.texture, true), texCoord: 0 };
          else if (r.texture) pbr.baseColorTexture = { index: addTexture(r.texture), texCoord: 0 };
        }
        out.materials.push(c);
        matMap!.set(i, out.materials.length - 1);
        if (r?.texture || r?.projection) textured.set(out.materials.length - 1, r);
      });
      matsOfPiece.set(p.piece, matMap);
    } else {
      // Placement suivant de la même pièce : mêmes matériaux ; les UV générées le sont à nouveau pour ses maillages.
      (g.materials ?? []).forEach((m: Json, i: number) => {
        const r = reglage(p.piece, m.name || `materiau_${i}`);
        if (r?.texture || (r?.projection && projection)) textured.set(matMap!.get(i)!, r);
      });
    }

    const worldOf = projection ? meshMatrices(g, trs(p.position, quatXYZ(p.rotation), p.echelle)) : null;
    for (const [mi, mesh] of (g.meshes ?? []).entries()) {
      const c: Json = { ...mesh, primitives: [] };
      for (const pr of mesh.primitives ?? []) {
        const q: Json = { ...pr, attributes: {} };
        for (const [k, v] of Object.entries(pr.attributes ?? {})) q.attributes[k] = (v as number) + accOff;
        if (pr.indices !== undefined) q.indices = pr.indices + accOff;
        if (pr.material !== undefined) q.material = matMap.get(pr.material);
        if (pr.targets) q.targets = pr.targets.map((t: Json) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, (v as number) + accOff])));
        // Texture posée par l'atelier : UV de base (celles du modèle, sinon projection « boîte » en mètres), puis
        // taille, angle et décalage appliqués et écrits dans un nouvel accesseur.
        const reg = q.material !== undefined ? textured.get(q.material) : undefined;
        if (reg?.projection && projection && q.attributes.POSITION !== undefined) {
          const merged = Buffer.concat(chunks);
          const pos = readFloats(out, merged, q.attributes.POSITION);
          const nrm = q.attributes.NORMAL !== undefined ? readFloats(out, merged, q.attributes.NORMAL) : null;
          if (pos) {
            const uv = projectUv(pos, nrm, worldOf?.get(mi) ?? IDENT, box, projection.vues, maps, projection.colonnes);
            const at = pushBin(Buffer.from(uv.buffer, uv.byteOffset, uv.byteLength));
            out.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: uv.byteLength, target: 34962 });
            out.accessors.push({ bufferView: out.bufferViews.length - 1, componentType: 5126, count: uv.length / 2, type: "VEC2" });
            q.attributes.TEXCOORD_0 = out.accessors.length - 1;
          }
        } else if (reg && q.attributes.POSITION !== undefined) {
          const merged = Buffer.concat(chunks);
          const native = q.attributes.TEXCOORD_0 !== undefined ? readFloats(out, merged, q.attributes.TEXCOORD_0) : null;
          const pos = native ? null : readFloats(out, merged, q.attributes.POSITION);
          const nrm = !native && q.attributes.NORMAL !== undefined ? readFloats(out, merged, q.attributes.NORMAL) : null;
          const base = native ?? (pos ? boxUv(pos, nrm, 1) : null);
          if (base) {
            const uv = transformUv(base, reg);
            const at = pushBin(Buffer.from(uv.buffer, uv.byteOffset, uv.byteLength));
            out.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: uv.byteLength, target: 34962 });
            out.accessors.push({ bufferView: out.bufferViews.length - 1, componentType: 5126, count: uv.length / 2, type: "VEC2" });
            q.attributes.TEXCOORD_0 = out.accessors.length - 1;
          }
        }
        c.primitives.push(q);
      }
      out.meshes.push(c);
    }
    for (const n of g.nodes ?? []) {
      const c: Json = { ...n };
      delete c.skin; delete c.camera;
      if (c.mesh !== undefined) c.mesh += meshOff;
      if (c.children) c.children = c.children.map((x: number) => x + nodeOff);
      out.nodes.push(c);
    }
    const roots: number[] = (g.scenes?.[g.scene ?? 0]?.nodes ?? []).map((x: number) => x + nodeOff);
    if (animatedTargets.has(p.nom) || parentedTargets.has(p.nom)) {
      let pivot = trackPivotByTarget.get(p.nom);
      if (!pivot) {
        const bx = assemblyBox([p]);
        pivot = [(bx.min[0] + bx.max[0]) / 2, (bx.min[1] + bx.max[1]) / 2, (bx.min[2] + bx.max[2]) / 2];
      }
      const innerIdx = out.nodes.length;
      out.nodes.push({
        name: `${p.nom}_mesh`,
        translation: [p.position[0] - pivot[0], p.position[1] - pivot[1], p.position[2] - pivot[2]],
        rotation: quatXYZ(p.rotation),
        scale: p.echelle,
        children: roots,
      });
      const pivotIdx = out.nodes.length;
      out.nodes.push({
        name: p.nom,
        translation: pivot,
        rotation: [0, 0, 0, 1],
        scale: [1, 1, 1],
        children: [innerIdx],
      });
      out.scenes[0].nodes.push(pivotIdx);
      placementNodes.set(p.nom, { nodeIdx: pivotIdx, pivot });
    } else {
      const nodeIdx = out.nodes.length;
      out.nodes.push({ name: p.nom, translation: p.position, rotation: quatXYZ(p.rotation), scale: p.echelle, children: roots });
      out.scenes[0].nodes.push(nodeIdx);
      placementNodes.set(p.nom, { nodeIdx, pivot: [0, 0, 0] });
    }
  }

  for (const pt of points) {
    const parent = pt.parent ? placementNodes.get(pt.parent) : undefined;
    const node: Json = {
      name: pt.id,
      translation: parent ? [pt.position[0] - parent.pivot[0], pt.position[1] - parent.pivot[1], pt.position[2] - parent.pivot[2]] : pt.position,
      ...(pt.rotation ? { rotation: quatXYZ(pt.rotation) } : {}),
    };
    const idx = out.nodes.length;
    out.nodes.push(node);
    if (parent) {
      out.nodes[parent.nodeIdx].children ??= [];
      out.nodes[parent.nodeIdx].children.push(idx);
    } else {
      out.scenes[0].nodes.push(idx);
    }
  }

  for (const clip of animations) {
    const tracks = (clip.pistes ?? []).filter((tr) => placementNodes.has(tr.cible) && tr.cles?.length);
    if (!tracks.length) continue;
    const dur = Math.max(0.05, Number(clip.duree) || 1);
    const totalDur = clip.mode === "ping_pong" ? dur * 2 : dur;
    const steps = Math.max(2, Math.min(240, Math.ceil(totalDur * 24)));
    const times = new Float32Array(steps + 1);
    for (let i = 0; i <= steps; i++) times[i] = (i / steps) * totalDur;
    const timeAt = pushBin(Buffer.from(times.buffer, times.byteOffset, times.byteLength));
    out.bufferViews.push({ buffer: 0, byteOffset: timeAt, byteLength: times.byteLength });
    const timeAcc = out.accessors.length;
    out.accessors.push({ bufferView: out.bufferViews.length - 1, componentType: 5126, count: steps + 1, type: "SCALAR", min: [0], max: [totalDur] });

    const samplers: Json[] = [];
    const channels: Json[] = [];
    for (const tr of tracks) {
      const target = placementNodes.get(tr.cible)!;
      const pNode = target.pivot;
      const pTrack = tr.pivot ?? pNode;
      const trans = new Float32Array((steps + 1) * 3);
      const rot = new Float32Array((steps + 1) * 4);
      const scl = new Float32Array((steps + 1) * 3);
      let prevQ: [number, number, number, number] | null = null;
      for (let i = 0; i <= steps; i++) {
        const tSec = times[i]!;
        const u = clip.mode === "ping_pong"
          ? (tSec <= dur ? tSec / dur : Math.max(0, 2 - tSec / dur))
          : Math.min(1, tSec / dur);
        const pose = evalTrackAt(tr, u, clip.lissage);
        let q = quatXYZ(pose.rotation);
        if (prevQ && prevQ[0] * q[0] + prevQ[1] * q[1] + prevQ[2] * q[2] + prevQ[3] * q[3] < 0) {
          q = [-q[0], -q[1], -q[2], -q[3]];
        }
        prevQ = q;
        const s: Vec3 = pose.visible
          ? [
              Math.abs(pose.echelle[0]) < 1e-4 ? 1e-4 : pose.echelle[0],
              Math.abs(pose.echelle[1]) < 1e-4 ? 1e-4 : pose.echelle[1],
              Math.abs(pose.echelle[2]) < 1e-4 ? 1e-4 : pose.echelle[2],
            ]
          : [1e-4, 1e-4, 1e-4];
        const dp: Vec3 = [pNode[0] - pTrack[0], pNode[1] - pTrack[1], pNode[2] - pTrack[2]];
        const scaledDp: Vec3 = [dp[0] * s[0], dp[1] * s[1], dp[2] * s[2]];
        const rotDp = rotateVecByQuat(scaledDp, q);
        trans[i * 3] = pTrack[0] + pose.position[0] + rotDp[0];
        trans[i * 3 + 1] = pTrack[1] + pose.position[1] + rotDp[1];
        trans[i * 3 + 2] = pTrack[2] + pose.position[2] + rotDp[2];
        rot[i * 4] = q[0]; rot[i * 4 + 1] = q[1]; rot[i * 4 + 2] = q[2]; rot[i * 4 + 3] = q[3];
        scl[i * 3] = s[0]; scl[i * 3 + 1] = s[1]; scl[i * 3 + 2] = s[2];
      }
      const addVecAcc = (buf: Float32Array, type: "VEC3" | "VEC4") => {
        const at = pushBin(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength));
        out.bufferViews.push({ buffer: 0, byteOffset: at, byteLength: buf.byteLength });
        const accIdx = out.accessors.length;
        out.accessors.push({ bufferView: out.bufferViews.length - 1, componentType: 5126, count: steps + 1, type });
        return accIdx;
      };
      for (const [path, accIdx] of [
        ["translation", addVecAcc(trans, "VEC3")],
        ["rotation", addVecAcc(rot, "VEC4")],
        ["scale", addVecAcc(scl, "VEC3")],
      ] as const) {
        const sIdx = samplers.length;
        samplers.push({ input: timeAcc, interpolation: "LINEAR", output: accIdx });
        channels.push({ sampler: sIdx, target: { node: target.nodeIdx, path } });
      }
    }
    if (channels.length) out.animations.push({ name: clip.nom || clip.id, channels, samplers });
  }

  for (const k of ["meshes", "accessors", "bufferViews", "materials", "textures", "images", "samplers", "animations"]) if (!out[k].length) delete out[k];
  if (used.size) out.extensionsUsed = [...used];
  if (required.size) out.extensionsRequired = [...required];
  return writeGlb(out, Buffer.concat(chunks));
}
