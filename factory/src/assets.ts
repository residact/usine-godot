// Inventaire des assets du jeu (modèles, textures, matériaux, shaders, effets, sons, sources fournies par l'humain),
// avec leur provenance git (dernier commit, ticket qui l'a produit, nombre de versions). Lecture seule : les demandes de
// création ou de modification deviennent des tickets (le code décide, les ouvriers « asset » font le travail).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative } from "node:path";
import type { Manifest } from "./manifest.ts";

export type AssetKind = "modele" | "texture" | "materiau" | "shader" | "effet" | "son" | "source";

const KINDS: Record<string, AssetKind> = {
  ".glb": "modele", ".gltf": "modele",
  ".png": "texture", ".jpg": "texture", ".jpeg": "texture", ".webp": "texture",
  ".tres": "materiau", ".material": "materiau", ".ptex": "materiau",
  ".gdshader": "shader",
  ".efkefc": "effet", ".efkproj": "effet",
  ".ogg": "son", ".wav": "son", ".mp3": "son",
  ".sculta": "source", ".blend": "source", ".fbx": "source", ".obj": "source",
};

export type AssetAssemblyInfo = {
  role: "root" | "piece" | "texture" | "preview";
  root: string;
  atelier?: string;
  titre?: string;
  piecesCount?: number;
};

export type AssetEntry = {
  path: string;                 // relatif au dépôt
  kind: AssetKind;
  ext: string;
  size: number;
  mtime: number;
  fournie: boolean;             // fourni par l'humain (assets_utilisateur/)
  usedInGame: boolean;          // référencé dans game/src, scènes ou project.godot
  usedBy: string[];             // fichiers qui le référencent (max 5)
  assembly: AssetAssemblyInfo | null; // rattachement à un assemblage (assemblage.json)
  commit: { hash: string; at: number; subject: string; ticket: string | null } | null;
  versions: number;             // nombre de commits qui l'ont touché
};

const SKIP = new Set(["addons", ".godot", ".tmp", "export", "tests"]);
const USAGE_EXT = new Set([".gd", ".tscn", ".tres", ".godot", ".json", ".gdshader"]);
const MAX_SCAN_BYTES = 512 * 1024;
const normRel = (p: string) => p.replace(/\\/g, "/");

function walk(root: string, dir: string, out: string[]) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(root, p, out);
    else if (e.isFile() && KINDS[extname(e.name).toLowerCase()]) out.push(normRel(relative(root, p)));
  }
}

function collectGameRefs(root: string): { path: string; content: string }[] {
  const out: { path: string; content: string }[] = [];
  const walkRefs = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walkRefs(p);
      else if (e.isFile() && USAGE_EXT.has(extname(e.name).toLowerCase())) {
        try {
          if (statSync(p).size <= MAX_SCAN_BYTES) out.push({ path: normRel(relative(root, p)), content: readFileSync(p, "utf8") });
        } catch { /* fichier illisible */ }
      }
    }
  };
  walkRefs(join(root, "game"));
  return out;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function detectUsage(path: string, refs: { path: string; content: string }[]): string[] {
  if (!path.startsWith("game/")) return [];
  const ext = extname(path);
  const resPath = `res://${path.slice(5)}`;
  const fileName = basename(path);
  const stem = ext ? fileName.slice(0, -ext.length) : fileName;
  const stemRe = stem.length >= 3 ? new RegExp(`["']${escapeRe(stem)}["']`) : null;
  const usedBy: string[] = [];
  for (const r of refs) {
    if (r.path === path) continue;
    if (r.content.includes(resPath) || r.content.includes(fileName) || (stemRe && stemRe.test(r.content))) {
      usedBy.push(r.path);
      if (usedBy.length >= 5) break;
    }
  }
  return usedBy;
}

function detectAssemblies(root: string): Map<string, AssetAssemblyInfo> {
  const byFile = new Map<string, AssetAssemblyInfo>();
  const manifests: string[] = [];
  const walkJson = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
      const p = join(dir, e.name);
      if (e.isDirectory()) walkJson(p);
      else if (e.isFile() && e.name === "assemblage.json") manifests.push(p);
    }
  };
  walkJson(join(root, "assets_utilisateur"));
  walkJson(join(root, "game"));

  for (const mf of manifests) {
    try {
      const desc = JSON.parse(readFileSync(mf, "utf8")) as {
        titre?: string; atelier?: string; fichier?: string; pieces?: Record<string, unknown>;
      };
      if (!desc?.fichier) continue;
      const dir = dirname(mf);
      const rootRel = normRel(relative(root, join(dir, desc.fichier)));
      const dirRel = normRel(relative(root, dir));
      const baseNoExt = desc.fichier.replace(/\.[^.]+$/, "");
      const previewRel = normRel(relative(root, join(dir, `${baseNoExt}.png`)));
      const piecesCount = Object.keys(desc.pieces ?? {}).length;
      byFile.set(rootRel, {
        role: "root", root: rootRel,
        ...(desc.atelier ? { atelier: desc.atelier } : {}),
        ...(desc.titre ? { titre: desc.titre } : {}),
        piecesCount,
      });
      if (existsSync(join(dir, `${baseNoExt}.png`))) {
        byFile.set(previewRel, { role: "preview", root: rootRel, ...(desc.atelier ? { atelier: desc.atelier } : {}), ...(desc.titre ? { titre: desc.titre } : {}) });
      }
      const scanSub = (sub: string, role: "piece" | "texture") => {
        const sd = join(dir, sub);
        if (!existsSync(sd)) return;
        for (const e of readdirSync(sd, { withFileTypes: true })) {
          if (!e.isFile()) continue;
          const rel = `${dirRel}/${sub}/${e.name}`;
          byFile.set(rel, { role, root: rootRel, ...(desc.atelier ? { atelier: desc.atelier } : {}), ...(desc.titre ? { titre: desc.titre } : {}) });
        }
      };
      scanSub("pieces", "piece");
      scanSub("textures", "texture");
    } catch { /* assemblage.json invalide */ }
  }
  return byFile;
}

function git(m: Manifest, args: string[], maxBuffer = 64 * 1024 * 1024): Buffer {
  return execFileSync("git", args, { cwd: m.root, maxBuffer, stdio: ["ignore", "pipe", "ignore"] });
}

/** Les assets du jeu et des sources de l'humain, les plus récents d'abord. */
export function listAssets(m: Manifest, prefix: string): AssetEntry[] {
  const files: string[] = [];
  walk(m.root, join(m.root, "game"), files);
  walk(m.root, join(m.root, "assets_utilisateur"), files);
  // Un seul « git log » pour tout l'historique : premier commit vu = le plus récent.
  const last = new Map<string, AssetEntry["commit"]>();
  const count = new Map<string, number>();
  try {
    const out = git(m, ["log", "--format=@@%h\t%ct\t%s", "--name-only", "--", "game", "assets_utilisateur"]).toString("utf8");
    let cur: AssetEntry["commit"] = null;
    const ticketRe = new RegExp(`^(${prefix}-\\d+)\\b`);
    for (const line of out.split("\n")) {
      if (line.startsWith("@@")) {
        const [hash, at, ...rest] = line.slice(2).split("\t");
        const subject = rest.join("\t");
        cur = { hash, at: Number(at) * 1000, subject, ticket: ticketRe.exec(subject)?.[1] ?? null };
      } else if (line.trim() && cur) {
        if (!last.has(line)) last.set(line, cur);
        count.set(line, (count.get(line) ?? 0) + 1);
      }
    }
  } catch {
    /* pas de git : pas de provenance */
  }
  const refs = collectGameRefs(m.root);
  const assemblies = detectAssemblies(m.root);
  return files
    .map((path) => {
      const st = statSync(join(m.root, path));
      const ext = extname(path).toLowerCase();
      const usedBy = detectUsage(path, refs);
      return {
        path, kind: KINDS[ext], ext, size: st.size, mtime: st.mtimeMs,
        fournie: path.startsWith("assets_utilisateur/"),
        usedInGame: usedBy.length > 0,
        usedBy,
        assembly: assemblies.get(path) ?? null,
        commit: last.get(path) ?? null,
        versions: count.get(path) ?? 0,
      };
    })
    .sort((a, b) => (b.commit?.at ?? b.mtime) - (a.commit?.at ?? a.mtime));
}

/** Historique d'un asset (commits qui l'ont touché, le plus récent d'abord). */
export function assetHistory(m: Manifest, path: string, prefix: string) {
  checkPath(m, path);
  const out = git(m, ["log", "--format=%h\t%ct\t%s", "--follow", "--", path]).toString("utf8");
  const ticketRe = new RegExp(`^(${prefix}-\\d+)\\b`);
  return out.split("\n").filter(Boolean).map((l) => {
    const [hash, at, ...rest] = l.split("\t");
    const subject = rest.join("\t");
    return { hash, at: Number(at) * 1000, subject, ticket: ticketRe.exec(subject)?.[1] ?? null };
  });
}

/** Contenu d'un asset à une version donnée (git show <rev>:<chemin>). */
export function assetAt(m: Manifest, path: string, rev: string): Buffer {
  checkPath(m, path);
  if (!/^[0-9a-f]{4,40}$/i.test(rev)) throw new Error("Révision invalide");
  return git(m, ["show", `${rev}:${path}`]);
}

function checkPath(m: Manifest, path: string) {
  if (path.includes("..") || path.startsWith("/")) throw new Error("Chemin invalide");
  if (!path.startsWith("game/") && !path.startsWith("assets_utilisateur/")) throw new Error("Chemin hors des assets");
  if (!KINDS[extname(path).toLowerCase()]) throw new Error("Type de fichier non géré");
}
