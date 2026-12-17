// Inventaire des assets du jeu (modèles, textures, matériaux, shaders, effets, sons, sources fournies par l'humain),
// avec leur provenance git (dernier commit, ticket qui l'a produit, nombre de versions). Lecture seule : les demandes de
// création ou de modification deviennent des tickets (le code décide, les ouvriers « asset » font le travail).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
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

export type AssetEntry = {
  path: string;                 // relatif au dépôt
  kind: AssetKind;
  ext: string;
  size: number;
  mtime: number;
  fournie: boolean;             // fourni par l'humain (assets_utilisateur/)
  commit: { hash: string; at: number; subject: string; ticket: string | null } | null;
  versions: number;             // nombre de commits qui l'ont touché
};

const SKIP = new Set(["addons", ".godot", ".tmp", "export", "tests"]);

function walk(root: string, dir: string, out: string[]) {
  if (!existsSync(dir)) return;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || SKIP.has(e.name)) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(root, p, out);
    else if (e.isFile() && KINDS[extname(e.name).toLowerCase()]) out.push(relative(root, p));
  }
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
  return files
    .map((path) => {
      const st = statSync(join(m.root, path));
      const ext = extname(path).toLowerCase();
      return {
        path, kind: KINDS[ext], ext, size: st.size, mtime: st.mtimeMs,
        fournie: path.startsWith("assets_utilisateur/"),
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
