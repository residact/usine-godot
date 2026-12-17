// Petits outils partagés : lancer une commande bornée dans le temps, journaliser, formater.
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";

export interface RunResult { code: number; out: string; timedOut: boolean; durationMs: number }

/**
 * Lance `command` dans bash, dans son propre groupe de processus (un délai dépassé tue tout le groupe : Godot, Xvfb…).
 * La sortie (stdout + stderr mêlés) est gardée en entier en mémoire jusqu'à 4 Mo et copiée dans `logFile` si donné.
 */
export function run(
  command: string,
  opts: { cwd: string; timeoutMs?: number; env?: Record<string, string>; logFile?: string; signal?: AbortSignal },
): Promise<RunResult> {
  const started = Date.now();
  return new Promise((resolvePromise) => {
    if (opts.logFile) mkdirSync(dirname(opts.logFile), { recursive: true });
    const log = opts.logFile ? createWriteStream(opts.logFile) : undefined;
    log?.write(`$ ${command}\n# cwd ${opts.cwd}\n`);
    const child = spawn("bash", ["-c", command], {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env },
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let timedOut = false;
    const take = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      if (out.length < 4_000_000) out += text;
      log?.write(text);
    };
    child.stdout.on("data", take);
    child.stderr.on("data", take);
    const kill = () => {
      try {
        if (child.pid) process.kill(-child.pid, "SIGKILL");
      } catch {}
    };
    const timer = opts.timeoutMs ? setTimeout(() => ((timedOut = true), kill()), opts.timeoutMs) : undefined;
    const onAbort = () => kill();
    opts.signal?.addEventListener("abort", onAbort, { once: true });
    child.on("close", (code) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
      const durationMs = Date.now() - started;
      log?.end(`\n# exit ${code}${timedOut ? " (délai dépassé)" : ""} en ${Math.round(durationMs / 1000)} s\n`);
      resolvePromise({ code: timedOut ? 124 : (code ?? 1), out, timedOut, durationMs });
    });
  });
}

/** Les dernières lignes utiles d'une sortie, pour un extrait lisible par un humain ou un modèle. */
export function tail(text: string, lines = 40, maxChars = 6000): string {
  const kept = text.split("\n").filter((l) => l.trim() !== "").slice(-lines).join("\n");
  return kept.length > maxChars ? `…${kept.slice(-maxChars)}` : kept;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function minutes(ms: number): string {
  const s = Math.round(ms / 1000);
  return s < 90 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")}`;
}

/** Vrai si `file` est couvert par un motif de la liste (un motif qui finit par « / » couvre tout le dossier). */
export function covered(file: string, patterns: string[]): boolean {
  return patterns.some((p) => (p.endsWith("/") ? file.startsWith(p) : file === p));
}

export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (all, k: string) => vars[k] ?? all);
}

/** Sémaphore FIFO bornant la concurrence des appels asynchrones (ex. requêtes au serveur LLM local). */
export class Semaphore {
  private active = 0;
  private queue: (() => void)[] = [];
  private limit: number;

  constructor(limit: number) {
    this.limit = Math.max(1, Math.round(limit) || 1);
  }

  setLimit(limit: number) {
    this.limit = Math.max(1, Math.round(limit) || 1);
    this.drain();
  }

  private drain() {
    while (this.active < this.limit && this.queue.length > 0) {
      this.active++;
      const next = this.queue.shift()!;
      next();
    }
  }

  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active < this.limit) {
      this.active++;
    } else {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    try {
      return await fn();
    } finally {
      this.active--;
      this.drain();
    }
  }
}

const PERF_RE = /\b(func\s+_process|func\s+_physics_process|MultiMesh\w*|ArrayMesh|SurfaceTool|Voxel\w*|CollisionShape\w*|MeshInstance\w*)\b|\.gdshader|\bfor\s+\w+\s+in\s+/;

/** Vrai si un diff touche des zones sensibles aux performances (boucles de frame, shaders, maillages, collisions). */
export function needsPerfReview(diff: string): boolean {
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ b/") && line.endsWith(".gdshader")) return true;
    if (line.startsWith("+") && !line.startsWith("+++") && PERF_RE.test(line)) return true;
  }
  return false;
}

const SKIP_DIRS = new Set([".git", ".godot", ".cache", "addons", ".usine", "node_modules"]);
const TEXT_EXTS = new Set([".gd", ".tscn", ".tres", ".gdshader", ".json", ".cfg", ".md", ".yaml", ".yml"]);

/** Cherche les occurrences d'un symbole dans les dossiers du projet (sépare tests et code, sans shell). */
export function searchUsagesInDir(
  rootDir: string,
  symbol: string,
  subdirs: string[] = ["game/tests", "game/src"],
  maxResults = 60,
): { tests: string[]; code: string[]; truncated: boolean } {
  const needle = symbol.trim();
  const tests: string[] = [];
  const code: string[] = [];
  let truncated = false;
  if (!needle) return { tests, code, truncated };

  const visit = (dir: string, isTestBucket: boolean) => {
    if (truncated || !existsSync(dir)) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (truncated) return;
      if (SKIP_DIRS.has(ent.name) || ent.name.startsWith(".")) continue;
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        visit(full, isTestBucket || ent.name === "tests");
      } else if (ent.isFile()) {
        const dot = ent.name.lastIndexOf(".");
        if (dot < 0 || !TEXT_EXTS.has(ent.name.slice(dot).toLowerCase())) continue;
        let text: string;
        try {
          if (statSync(full).size > 512_000) continue;
          text = readFileSync(full, "utf8");
        } catch { continue; }
        if (!text.includes(needle)) continue;
        const rel = relative(rootDir, full);
        const lines = text.split("\n");
        for (let i = 0; i < lines.length; i++) {
          if (!lines[i]!.includes(needle)) continue;
          const hit = `${rel}:${i + 1}: ${lines[i]!.trim().slice(0, 140)}`;
          if (isTestBucket || rel.includes("/tests/") || rel.startsWith("game/tests/")) tests.push(hit);
          else code.push(hit);
          if (tests.length + code.length >= maxResults) { truncated = true; return; }
        }
      }
    }
  };

  for (const sub of subdirs) {
    const clean = sub.replace(/^\/+|\/+$/g, "");
    if (!clean || clean.includes("..")) continue;
    visit(join(rootDir, clean), clean === "game/tests" || clean.startsWith("game/tests/") || clean.includes("/tests"));
  }
  return { tests, code, truncated };
}
