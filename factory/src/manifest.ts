// Lecture et validation de usine.yaml, le manifeste d'un projet (un jeu). Tout ce qui est propre au projet vient d'ici ;
// le code de l'usine est générique. Prompts et skills se cherchent d'abord dans le projet (surcharge), puis dans l'usine.
import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import YAML from "yaml";

export type Thinking = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
export type Role = "concepteur" | "pilote" | "ouvrier" | "relecteur";
export const ROLES: Role[] = ["concepteur", "pilote", "ouvrier", "relecteur"];

/** Dossier de l'usine (le dépôt qui contient factory/, template/, vendor/, .bin/…). */
export const USINE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** maxTokens : plafond de jetons de réponse propre au rôle ; absent, celui de models.max_tokens. */
export interface RoleModel { model: string; thinking: Thinking; maxTokens?: number }

/** Jetons de réponse d'un rôle : son réglage, sinon le réglage global. */
export const roleMaxTokens = (m: Manifest, role: Role) => m.models.roles[role].maxTokens ?? m.models.maxTokens;
export interface TicketType { id: string; label: string; description: string }
export interface MilestoneDef { id: string; title: string; objectif?: string; sortie?: string[] }
export interface GateDef { id: string; label: string; run: string; timeout_s: number; when?: "captures"; produces?: string }
export interface ReviewerDef {
  id: string; label: string; prompt: string; tools: string[];
  types?: string[]; labels?: string[]; when?: "captures";
}
export interface Specialty { prompt?: string; tools: string[]; skills: string[]; thinking?: Thinking }
export interface McpServerDef { command: string; args: string[]; env: Record<string, string>; tools: string[] }
export interface AgentDef { prompt: string; tools: string[] }

export interface Manifest {
  root: string;                     // dossier du projet (absolu)
  usine: string;                    // dossier de l'usine (absolu)
  file: string;
  project: { name: string; description: string; language: string; brief: string[]; references: string[] };
  models: {
    endpoint: string; apiKey: string; contextWindow: number; maxTokens: number; vision: boolean;
    /** Taille de contexte à laquelle le pilote résume sa conversation (défaut 128 k, plafonné à 85 % de la fenêtre). */
    pilotCompactAt?: number;
    roles: Record<Role, RoleModel>;
  };
  factory: {
    parallel: number; worktrees: string; data: string;
    workerTimeoutMin: number; reviewerTimeoutMin: number; maxAttempts: number;
    maxLlmConcurrency: number; autoSnapshotEvery: number;
    autoMerge: boolean; milestoneGate: boolean; commitTickets: boolean;
  };
  budgets: {
    assets: { maxTriangles: number; maxGlbKb: number; maxTexturePx: number };
    perf: { maxPhysicsMs: number; maxOrphans: number; regressionPct: number };
  };
  tickets: { dir: string; prefix: string; types: TicketType[]; milestones: MilestoneDef[] };
  workspace: { prepare: string[]; reserved: string[]; reservedOverrideTypes: string[] };
  gates: GateDef[];
  toolpacks: { godot?: Record<string, string>; mcp: Record<string, McpServerDef> };
  agents: {
    concepteur: AgentDef;
    pilote: AgentDef;
    ouvrier: AgentDef;
    specialites: Record<string, Specialty>;
    relecteurs: ReviewerDef[];
    reviewPolicy: "bloquant" | "unanime";
  };
  ui: { links: { label: string; url: string }[] };
}

const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh"];

class ManifestError extends Error {}
function need<T>(value: T | undefined | null, path: string): T {
  if (value === undefined || value === null || value === "") throw new ManifestError(`usine.yaml : « ${path} » manquant`);
  return value;
}
const arr = <T>(v: unknown, path: string): T[] => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new ManifestError(`usine.yaml : « ${path} » doit être une liste`);
  return v as T[];
};

/** Fichier du projet ou de l'usine (factory/…) : le projet gagne s'il a le même chemin (surcharge). */
export function resolveAsset(m: Pick<Manifest, "root" | "usine">, path: string): string | null {
  if (isAbsolute(path)) return existsSync(path) ? path : null;
  for (const base of [m.root, join(m.usine, "factory")]) {
    const p = resolve(base, path);
    if (existsSync(p)) return p;
  }
  return null;
}

/** Remplace {usine}, {main} (et {wt} quand donné) dans une commande ou un chemin du manifeste. */
export function expandVars(s: string, m: Pick<Manifest, "root" | "usine">, wt?: string): string {
  return s.replaceAll("{usine}", m.usine).replaceAll("{main}", m.root).replaceAll("{wt}", wt ?? "{wt}");
}

export function loadManifest(file: string, usine = USINE_ROOT): Manifest {
  // biome-ignore lint: forme libre validée champ par champ ci-dessous
  const raw = YAML.parse(readFileSync(file, "utf8")) as any;
  if (raw?.version !== 1) throw new ManifestError("usine.yaml : « version: 1 » attendu");
  const root = dirname(resolve(file));
  const abs = (p: string) => (isAbsolute(p) ? p : resolve(root, p));

  const roles = need(raw.models?.roles, "models.roles");
  const roleModel = (role: Role): RoleModel => {
    // concepteur : facultatif, reprend le modèle du pilote.
    const r = roles[role] ?? (role === "concepteur" ? roles.pilote : undefined);
    need(r, `models.roles.${role}`);
    const thinking = (r.thinking ?? "medium") as Thinking;
    if (!THINKING.includes(thinking)) throw new ManifestError(`usine.yaml : réflexion inconnue pour ${role} : ${thinking}`);
    const max = r.max_tokens !== undefined ? Number(r.max_tokens) : undefined;
    if (max !== undefined && (!Number.isInteger(max) || max < 1024)) throw new ManifestError(`usine.yaml : models.roles.${role}.max_tokens invalide`);
    return { model: need(r.model, `models.roles.${role}.model`), thinking, ...(max !== undefined ? { maxTokens: max } : {}) };
  };

  const reviewers: ReviewerDef[] = arr<Record<string, unknown>>(raw.agents?.relecteurs, "agents.relecteurs").map((r, i) => ({
    id: need(r.id as string, `agents.relecteurs[${i}].id`),
    label: (r.label as string) ?? (r.id as string),
    prompt: need(r.prompt as string, `agents.relecteurs[${i}].prompt`),
    tools: arr<string>(r.tools, `agents.relecteurs[${i}].tools`),
    types: r.types ? arr<string>(r.types, "types") : undefined,
    labels: r.labels ? arr<string>(r.labels, "labels") : undefined,
    when: r.when === "captures" ? "captures" : undefined,
  }));

  const specialites: Record<string, Specialty> = {};
  for (const [type, def] of Object.entries((raw.agents?.specialites ?? {}) as Record<string, Record<string, unknown>>)) {
    const thinking = def.thinking as Thinking | undefined;
    if (thinking && !THINKING.includes(thinking)) throw new ManifestError(`usine.yaml : réflexion inconnue pour la spécialité ${type}`);
    specialites[type] = {
      prompt: def.prompt as string | undefined,
      tools: arr<string>(def.tools, `agents.specialites.${type}.tools`),
      skills: arr<string>(def.skills, `agents.specialites.${type}.skills`),
      thinking,
    };
  }

  const ctx = { root, usine };
  const mcp: Record<string, McpServerDef> = {};
  for (const [name, def] of Object.entries((raw.toolpacks?.mcp ?? {}) as Record<string, Record<string, unknown>>)) {
    mcp[name] = {
      command: need(def.command as string, `toolpacks.mcp.${name}.command`),
      args: arr<string>(def.args, `toolpacks.mcp.${name}.args`).map((a) => expandVars(a, ctx)),
      env: Object.fromEntries(Object.entries((def.env as Record<string, string>) ?? {}).map(([k, v]) => [k, expandVars(String(v), ctx)])),
      tools: arr<string>(def.tools, `toolpacks.mcp.${name}.tools`),
    };
  }

  const agentDef = (key: string, fallback?: AgentDef): AgentDef => {
    const a = raw.agents?.[key];
    if (!a && fallback) return fallback;
    return { prompt: need(a?.prompt, `agents.${key}.prompt`), tools: arr(a?.tools, `agents.${key}.tools`) };
  };

  const m: Manifest = {
    root,
    usine,
    file: resolve(file),
    project: {
      name: need(raw.project?.name, "project.name"),
      description: raw.project?.description ?? "",
      language: raw.project?.language ?? "fr",
      brief: arr<string>(raw.project?.brief, "project.brief"),
      references: arr<string>(raw.project?.references, "project.references"),
    },
    models: {
      endpoint: need(raw.models?.endpoint, "models.endpoint").replace(/\/$/, ""),
      apiKey: process.env[raw.models?.api_key_env ?? "USINE_LLM_KEY"] ?? "not-needed",
      contextWindow: Number(raw.models?.context_window ?? 131072),
      maxTokens: Number(raw.models?.max_tokens ?? 16384),
      pilotCompactAt: raw.models?.pilot_compact_at ? Number(raw.models.pilot_compact_at) : undefined,
      vision: raw.models?.vision !== false,
      roles: {
        concepteur: roleModel("concepteur"), pilote: roleModel("pilote"), ouvrier: roleModel("ouvrier"), relecteur: roleModel("relecteur"),
      },
    },
    factory: {
      parallel: Math.max(1, Math.min(8, Number(raw.factory?.parallel ?? 2))),
      worktrees: abs(raw.factory?.worktrees ?? `../${root.split("/").pop()}-wt`),
      data: abs(raw.factory?.data ?? ".usine"),
      workerTimeoutMin: Number(raw.factory?.worker_timeout_min ?? 45),
      reviewerTimeoutMin: Number(raw.factory?.reviewer_timeout_min ?? 15),
      maxAttempts: Number(raw.factory?.max_attempts ?? 3),
      maxLlmConcurrency: Math.max(1, Math.min(16, Math.round(Number(raw.factory?.max_llm_concurrency ?? 3)) || 3)),
      autoSnapshotEvery: Math.max(0, Math.min(100, Math.round(Number(raw.factory?.auto_snapshot_every ?? 5)))),
      autoMerge: raw.factory?.auto_merge !== false,
      milestoneGate: raw.factory?.milestone_gate !== false,
      commitTickets: raw.factory?.commit_tickets !== false,
    },
    budgets: {
      assets: {
        maxTriangles: Math.max(100, Number(raw.budgets?.assets?.max_triangles ?? 25_000)),
        maxGlbKb: Math.max(10, Number(raw.budgets?.assets?.max_glb_kb ?? 1024)),
        maxTexturePx: Math.max(64, Number(raw.budgets?.assets?.max_texture_px ?? 2048)),
      },
      perf: {
        maxPhysicsMs: Math.max(1, Number(raw.budgets?.perf?.max_physics_ms ?? 16.6)),
        maxOrphans: Math.max(0, Math.round(Number(raw.budgets?.perf?.max_orphans ?? 0))),
        regressionPct: Math.max(5, Number(raw.budgets?.perf?.regression_pct ?? 35)),
      },
    },
    tickets: {
      dir: abs(raw.tickets?.dir ?? "tickets"),
      prefix: raw.tickets?.prefix ?? "T",
      types: arr<TicketType>(raw.tickets?.types, "tickets.types"),
      milestones: arr<MilestoneDef>(raw.tickets?.milestones, "tickets.milestones"),
    },
    workspace: {
      prepare: arr<string>(raw.workspace?.prepare, "workspace.prepare"),
      reserved: arr<string>(raw.workspace?.reserved, "workspace.reserved"),
      reservedOverrideTypes: arr<string>(raw.workspace?.reserved_override_types, "workspace.reserved_override_types"),
    },
    gates: arr<Record<string, unknown>>(raw.gates, "gates").map((g, i) => ({
      id: need(g.id as string, `gates[${i}].id`),
      label: (g.label as string) ?? (g.id as string),
      run: need(g.run as string, `gates[${i}].run`),
      timeout_s: Number(g.timeout_s ?? 600),
      when: g.when === "captures" ? "captures" : undefined,
      produces: g.produces as string | undefined,
    })),
    toolpacks: { godot: raw.toolpacks?.godot, mcp },
    agents: {
      pilote: agentDef("pilote"),
      concepteur: agentDef("concepteur", { prompt: "prompts/concepteur.md", tools: ["read", "bash_lecture", "skill", "conception"] }),
      ouvrier: agentDef("ouvrier"),
      specialites,
      relecteurs: reviewers,
      reviewPolicy: raw.agents?.review_policy === "unanime" ? "unanime" : "bloquant",
    },
    ui: { links: arr(raw.ui?.links, "ui.links") },
  };
  if (!m.tickets.types.some((t) => t.id === "code")) throw new ManifestError("usine.yaml : le type de ticket « code » est obligatoire");
  const prompts = [
    m.agents.pilote.prompt, m.agents.ouvrier.prompt, m.agents.concepteur.prompt, "prompts/relecteur-commun.md",
    ...reviewers.map((r) => r.prompt), ...Object.values(specialites).flatMap((s) => (s.prompt ? [s.prompt] : [])),
  ];
  for (const p of prompts) if (!resolveAsset(m, p)) throw new ManifestError(`usine.yaml : prompt introuvable (ni dans le projet, ni dans l'usine) : ${p}`);
  return m;
}

/** Réécrit la liste des jalons dans usine.yaml en gardant le reste du fichier (commentaires compris). */
export function withMilestones(file: string, milestones: MilestoneDef[]): string {
  const doc = YAML.parseDocument(readFileSync(file, "utf8"));
  const clean = milestones.map((x) => ({
    id: x.id, title: x.title, ...(x.objectif ? { objectif: x.objectif } : {}), ...(x.sortie?.length ? { sortie: x.sortie } : {}),
  }));
  doc.setIn(["tickets", "milestones"], doc.createNode(clean));
  return doc.toString({ lineWidth: 140 });
}

export { ManifestError };
