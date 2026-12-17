// Rendu d'un .glb par Godot (chargé à l'exécution, sans import du projet) dans un Xvfb privé avec Vulkan logiciel
// (lavapipe), repli OpenGL : planche 2 × 2 (face, côté, dessus, 3/4). Script : factory/godot/apercu.gd.
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { USINE_ROOT } from "./manifest.ts";
import { run, tail } from "./util.ts";

const SCRIPT = join(USINE_ROOT, "factory/godot/apercu.gd");
const COMPARER = join(USINE_ROOT, "factory/godot/comparer.gd");

/** Premier binaire trouvé dans <jeu>/.bin puis <usine>/.bin. */
function bin(root: string, name: string): string | null {
  for (const d of [join(root, ".bin"), join(USINE_ROOT, ".bin")]) if (existsSync(join(d, name))) return join(d, name);
  return null;
}

/** Lance un script Godot (SceneTree) dans un Xvfb privé, Vulkan logiciel puis repli OpenGL. */
async function godotScript(root: string, script: string, userArgs: string, work: string): Promise<{ ok: boolean; code: number; out: string } | string> {
  const godot = bin(root, "godot"), xvfb = bin(root, "Xvfb");
  if (!godot || !xvfb) return "Godot ou Xvfb absent de .bin (tools/setup.sh)";
  const lvp = existsSync("/usr/share/vulkan/icd.d") ? readdirSync("/usr/share/vulkan/icd.d").find((f) => /^lvp_icd.*\.json$/.test(f)) : undefined;
  mkdirSync(work, { recursive: true });
  const proj = join(work, "project.godot");
  if (!existsSync(proj)) writeFileSync(proj, 'config_version=5\n\n[application]\nconfig/name="apercu"\n\n[debug]\ngdscript/warnings/treat_warnings_as_errors=true\n');
  const args = `--script ${q(script)} -- ${userArgs}`;
  const vulkan = lvp ? `VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/${lvp} timeout 120 ${q(godot)} --path ${q(work)} --rendering-driver vulkan ${args}` : "false";
  const opengl = `timeout 120 ${q(godot)} --path ${q(work)} --rendering-method gl_compatibility --rendering-driver opengl3 ${args}`;
  // Un écran libre, à nous seuls, fermé en sortie (même logique que tools/screens.sh).
  const sh = [
    "for n in $(seq 300 420); do [ -e /tmp/.X$n-lock ] || [ -e /tmp/.X11-unix/X$n ] || { D=$n; break; }; done",
    `${q(xvfb)} :$D -screen 0 640x480x24 -nolisten tcp >/dev/null 2>&1 & XP=$!`,
    "trap 'kill $XP 2>/dev/null; wait $XP 2>/dev/null' EXIT",
    "for _ in $(seq 50); do [ -e /tmp/.X11-unix/X$D ] && break; sleep 0.1; done",
    "export DISPLAY=:$D",
    `${vulkan} || ${opengl}`,
  ].join("\n");
  const r = await run(sh, { cwd: work, timeoutMs: 300_000 });
  return { ok: r.code === 0, code: r.code, out: r.out };
}

const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

/**
 * Rend `glb` dans `out` (PNG). `work` : dossier de travail (projet Godot vide). Renvoie null si c'est fait,
 * sinon la raison de l'échec (le rendu est une aide : son absence ne bloque rien).
 */
export async function renderGlb(root: string, glb: string, out: string, work: string, size = 1024): Promise<string | null> {
  const r = await godotScript(root, SCRIPT, `--glb=${q(glb)} --out=${q(out)} --size=${size}`, work);
  if (typeof r === "string") return r;
  if (r.ok && existsSync(out)) return null;
  return `rendu Godot en échec (code ${r.code}) : ${tail(r.out.split("\n").filter((l) => /APERCU|ERROR|SCRIPT/.test(l)).join("\n") || r.out, 8)}`;
}

/** Vues que comprend factory/godot/comparer.gd. */
export const VUES = ["face", "arriere", "cote_droit", "cote_gauche", "dessus", "dessous"] as const;
export type Vue = (typeof VUES)[number];

export interface Ecart { le_long_de: string; a: number; mesure: string; reference: number; modele: number }
export interface VueComparee {
  vue: string;
  erreur?: string;
  iou?: number;
  miroir?: boolean;
  reference_m?: number[];
  modele_m?: number[];
  aspect_reference?: number;
  aspect_modele?: number;
  ecarts?: Ecart[];
  mesures?: { taille_m: number[]; axes_image: string[]; colonnes?: number[][]; rangees?: number[][]; plan_sculta?: string; contours_sculta?: number[][][] };
  mesures_note?: string;
}
export interface Comparaison { vues: VueComparee[]; image: string | null; masques: string[]; projection?: Record<string, number[]>; colonnes?: Record<string, number[]> }

/**
 * Compare les silhouettes d'un modèle aux images de référence (une par vue), ou mesure seulement les références
 * si `glb` est null. Planche dans `outDir`/comparaison.png. Renvoie la raison de l'échec en chaîne.
 */
export async function compareGlb(root: string, glb: string | null, refs: { vue: string; image: string }[], outDir: string, work: string, longueur?: number): Promise<Comparaison | string> {
  mkdirSync(outDir, { recursive: true });
  const parts = [`--out=${q(outDir)}`, `--refs=${q(refs.map((r) => `${r.vue}=${r.image}`).join(","))}`];
  if (glb) parts.push(`--glb=${q(glb)}`);
  if (longueur && longueur > 0) parts.push(`--longueur=${longueur}`);
  const r = await godotScript(root, COMPARER, parts.join(" "), work);
  if (typeof r === "string") return r;
  const line = r.out.split("\n").find((l) => l.startsWith("RESULTAT "));
  if (!line) return `comparaison Godot en échec (code ${r.code}) : ${tail(r.out.split("\n").filter((l) => /COMPARER|ERROR|SCRIPT/.test(l)).join("\n") || r.out, 8)}`;
  const res = JSON.parse(line.slice("RESULTAT ".length)) as { vues: VueComparee[]; projection?: Record<string, number[]>; colonnes?: Record<string, number[]> };
  const image = join(outDir, "comparaison.png");
  return { vues: res.vues, projection: res.projection, colonnes: res.colonnes, image: existsSync(image) ? image : null, masques: refs.map((x) => join(outDir, `${x.vue}_masque.png`)).filter((f) => existsSync(f)) };
}
