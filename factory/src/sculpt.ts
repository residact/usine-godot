// Sculpture CSG (formes simples, ajout/soustraction booléenne via sculta-3d WASM) et simplification de maillage (gltfpack).
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { loadSculta, type ScultaEngine } from "sculta-3d";
import { glbStats, type GlbStats } from "./gltf.ts";
import { USINE_ROOT } from "./manifest.ts";

const execFileAsync = promisify(execFile);

export type FormeKind = "box" | "cyl" | "sphere" | "cone" | "torus" | "pipe";

export type FormeParams = {
  lx?: number; ly?: number; lz?: number;
  r?: number; r0?: number; r1?: number;
  ro?: number; ri?: number; R?: number;
  h?: number; segs?: number;
};

export type FormeSpec = {
  forme: FormeKind;
  params: FormeParams;
  couleur?: string;
  materiau?: string;
};

let enginePromise: Promise<ScultaEngine> | null = null;
function getEngine(): Promise<ScultaEngine> {
  return (enginePromise ??= loadSculta());
}

const posNum = (v: unknown, def: number, label: string): number => {
  const n = v === undefined || v === null ? def : Number(v);
  if (!Number.isFinite(n) || n <= 0 || n > 10_000) throw new Error(`${label} : nombre > 0 attendu`);
  return n;
};

const nonNegNum = (v: unknown, def: number, label: string): number => {
  const n = v === undefined || v === null ? def : Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 10_000) throw new Error(`${label} : nombre ≥ 0 attendu`);
  return n;
};

const segsInt = (v: unknown, def: number): number => {
  if (v === undefined || v === null) return def;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 6 || n > 96) throw new Error("segs : entier entre 6 et 96 attendu");
  return n;
};

function hexToRgb(hex: string | undefined): [number, number, number] {
  if (!hex) return [0.78, 0.77, 0.74];
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`couleur invalide : ${hex} (attendu #rrggbb)`);
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function sanitizeMat(name: string | undefined, fallback: string): string {
  const s = (name ?? fallback).trim().replace(/[^\w-]+/g, "_");
  return s || fallback;
}

/**
 * Génère un .glb centré à l'origine (repère glTF/Godot Y-haut) pour une forme simple sculta.
 * Sculta est Z-haut (X droite, Y avant, Z haut) → export glTF Y-haut (x, z, -y).
 */
export async function buildPrimitiveGlb(spec: FormeSpec): Promise<Buffer> {
  const p = spec.params ?? {};
  const segs = segsInt(p.segs, 24);
  let expr: string;
  switch (spec.forme) {
    case "box": {
      const lx = posNum(p.lx, 1, "lx");
      const ly = posNum(p.ly, 1, "ly"); // hauteur glTF (+Y) → Z sculta
      const lz = posNum(p.lz, 1, "lz"); // profondeur glTF (-Z) → Y sculta
      expr = `box(${lx}, ${lz}, ${ly})`;
      break;
    }
    case "cyl": {
      const r = posNum(p.r, 0.5, "r");
      const h = posNum(p.h, 1, "h");
      expr = `cyl(${r}, ${h}, segs=${segs})`;
      break;
    }
    case "sphere": {
      const r = posNum(p.r, 0.5, "r");
      const rings = Math.max(6, Math.round(segs / 2));
      expr = `sphere(${r}, segs=${segs}, rings=${rings})`;
      break;
    }
    case "cone": {
      const r0 = nonNegNum(p.r0, 0.6, "r0");
      const r1 = nonNegNum(p.r1, 0.1, "r1");
      if (r0 <= 0 && r1 <= 0) throw new Error("cone : au moins un rayon (r0 ou r1) doit être > 0");
      const h = posNum(p.h, 1, "h");
      expr = `cone(${r0}, ${r1}, ${h}, segs=${segs})`;
      break;
    }
    case "torus": {
      const R = posNum(p.R, 0.8, "R");
      const r = posNum(p.r, 0.25, "r");
      if (r >= R) throw new Error("torus : le petit rayon r doit être inférieur au grand rayon R");
      const rings = Math.max(8, Math.round(segs * 0.67));
      expr = `torus(${R}, ${r}, segs=${segs}, rings=${rings})`;
      break;
    }
    case "pipe": {
      const ro = posNum(p.ro, 0.6, "ro");
      const ri = posNum(p.ri, 0.35, "ri");
      if (ri >= ro) throw new Error("pipe : le rayon intérieur ri doit être inférieur au rayon extérieur ro");
      const h = posNum(p.h, 1, "h");
      expr = `pipe(${ro}, ${ri}, ${h})`;
      break;
    }
    default:
      throw new Error(`Forme inconnue : ${String(spec.forme)}`);
  }
  const matName = sanitizeMat(spec.materiau, spec.forme);
  const [r, g, b] = hexToRgb(spec.couleur);
  const code = `p = ${expr} | mat(${JSON.stringify(matName)}, color=(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)}))`;
  const eng = await getEngine();
  const sess = eng.createSession();
  try {
    sess.eval(code, { strict: true });
    return Buffer.from(sess.exportBytes("glb", { part: "p" }));
  } finally {
    sess.free();
  }
}

/**
 * Opération booléenne CSG (« add » ou « cut ») entre deux .glb en repère glTF Y-haut.
 * Retente sans mode strict, puis avec un remaillage si le maillage de base n'est pas manifold.
 */
export async function csgGlb(baseGlb: Buffer, toolGlb: Buffer, op: "add" | "cut"): Promise<Buffer> {
  const eng = await getEngine();
  const attempt = (remeshBase: boolean, strict: boolean): Buffer => {
    const sess = eng.createSession();
    try {
      sess.insertAsset("base.glb", baseGlb);
      sess.insertAsset("tool.glb", toolGlb);
      const baseExpr = remeshBase ? `load("base.glb", yup=true) | remesh()` : `load("base.glb", yup=true)`;
      const code = `out = ${baseExpr} | ${op}(load("tool.glb", yup=true))`;
      sess.eval(code, { strict });
      const out = Buffer.from(sess.exportBytes("glb", { part: "out" }));
      const st = glbStats(out);
      if (st.triangles < 1) throw new Error("Résultat vide après l'opération booléenne.");
      return out;
    } finally {
      sess.free();
    }
  };
  try {
    return attempt(false, true);
  } catch {
    try {
      return attempt(false, false);
    } catch {
      return attempt(true, false);
    }
  }
}

/** Localise gltfpack dans le dépôt, dans l'usine ou dans le PATH. */
export function resolveGltfpack(projectRoot?: string, preferred?: string): string {
  const candidates = [
    preferred,
    projectRoot ? join(projectRoot, ".bin", "gltfpack") : undefined,
    join(USINE_ROOT, ".bin", "gltfpack"),
  ].filter((p): p is string => !!p);
  return candidates.find((p) => existsSync(p)) ?? "gltfpack";
}

/**
 * Simplifie un fichier .glb via gltfpack (-noq -kn -si <ratio>) et renvoie les statistiques avant/après.
 */
export async function simplifyGlbFile(
  inAbs: string,
  outAbs: string,
  opts: { ratio: number; agressif?: boolean; projectRoot?: string; gltfpackBin?: string },
): Promise<{ before: GlbStats; after: GlbStats }> {
  const ratio = Number(opts.ratio);
  if (!Number.isFinite(ratio) || ratio < 0.05 || ratio > 1)
    throw new Error("ratio de simplification : nombre entre 0.05 et 1 attendu");
  if (!existsSync(inAbs)) throw new Error(`Fichier .glb introuvable : ${inAbs}`);
  const before = glbStats(readFileSync(inAbs));
  mkdirSync(dirname(outAbs), { recursive: true });
  const bin = resolveGltfpack(opts.projectRoot, opts.gltfpackBin);
  const args = [
    "-i", inAbs,
    "-o", outAbs,
    "-noq",
    "-kn",
    "-si", String(Math.round(ratio * 1000) / 1000),
    ...(opts.agressif ? ["-sa", "-sp"] : ["-sv", "-slb"]),
  ];
  await execFileAsync(bin, args, { timeout: 120_000, maxBuffer: 4_000_000 });
  if (!existsSync(outAbs)) throw new Error("gltfpack n'a pas produit de fichier de sortie");
  const after = glbStats(readFileSync(outAbs));
  return { before, after };
}
