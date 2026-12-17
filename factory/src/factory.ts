// Le cœur de l'usine. Le CODE décide (quel ticket, quel ordre, quels contrôles, fusion ou correction) ; les agents Qwen
// font le travail ouvert (écrire le code, relire, planifier). Chaque run avance par phases enregistrées dans la base
// durable : un redémarrage reprend chaque run à sa phase, et retrouve ses conversations par requestId.
import { EventEmitter } from "node:events";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { type AssembleArgs, type Assemblage, type Atelier, AtelierDoc, type AtelierVersion, type MateriauArgs, type PlacementArgs, PRINCIPAL, pieceOf, type ProposeArgs, type ReferencesArgs, type CompareArgs, type EbaucherArgs, type GenererArgs, type ToolOutput } from "./atelier.ts";
import { type Comparaison, compareGlb, renderGlb, VUES } from "./apercu.ts";
import { bulleSculta, bulleSurSculta, type Contours, exprPiece, loftSculta, plaqueSculta, revolutionSculta, tableau } from "./silhouettes.ts";
import { ebauche } from "./ebauche.ts";
import { assembleGlb, assemblyBox, bakeGlbTransform, glbMaterials, hexToLinear, invMat4, mul, quatXYZ, trs, type Reglage, type Vec3 } from "./gltf.ts";
import { buildPrimitiveGlb, csgGlb, simplifyGlbFile, type FormeKind, type FormeParams } from "./sculpt.ts";
import { createHash } from "node:crypto";
import { basename, dirname, extname, join, relative, resolve } from "node:path";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { Harness, type Conversation, type ConversationId, type UserInput } from "@earendil-works/pi-durable";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { type AgentKit, type AgentSpec, createAgentKit } from "./agents.ts";
import {
  answersMessage, type AssetRequest, assetsMessage, type ConceptionHost, conceptionProblems, initialProject, type Phase, ProjectDoc, type ProjectState, sectionStatus,
} from "./conception.ts";
import { Git, type SnapshotInfo } from "./git.ts";
import { applyLocalModels, createLocalModels, type ModelStatus, PROVIDER, probeModels } from "./llm.ts";
import type { MutableModels } from "@earendil-works/pi-ai/models";
import YAML from "yaml";
import { type Manifest, type MilestoneDef, USINE_ROOT, type ReviewerDef, type Role, roleMaxTokens, type Thinking } from "./manifest.ts";
import {
  type AgentInfo, Agents, FactorySettings, type InferenceStat, type Metrics, MetricsDoc, type MilestoneGate, Milestones, type ReviewResult, type Run, type RunPhase, Runs,
  type Settings, Timeline, type TimelineEvent,
} from "./state.ts";
import { FACTORY_STATUSES, type Ticket, type TicketStore } from "./tickets.ts";
import { pendingHumanChecks, renderSheet, replaceSheet, type Scenario, sheetItems, sheetProblems, uncovered } from "./fiche.ts";
import { readinessProblems, renderBody, type ToolHost, type Verdict, type WorkerReport } from "./tools.ts";
import { fill, minutes, run, sleep, tail } from "./util.ts";
import { readView, sumUsage } from "./views.ts";

const NOT_WORK = ["epic", "test_humain"];
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Exclusion mutuelle simple pour les opérations git sur la branche principale. */
class Mutex {
  private last = Promise.resolve();
  lock<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.last.then(fn, fn);
    this.last = next.then(() => {}, () => {});
    return next;
  }
}

/** Nom de pièce sûr pour un chemin et une clé (« Train avant » → train_avant) ; "" si rien ne reste. */
/**
 * Les contours des vues de référence en script sculta : un prisme par vue (côté : extrudé en X, dessus : en Z,
 * face : en Y), dont l'intersection est la « coque brute » qui a exactement ces silhouettes.
 */
function silhouettesSculta(res: Comparaison): string | null {
  const ccw = (c: number[][]) => (c.reduce((s, p, i) => s + p[0]! * c[(i + 1) % c.length]![1]! - c[(i + 1) % c.length]![0]! * p[1]!, 0) > 0 ? c : [...c].reverse());
  const pts = (c: number[][]) => `[${ccw(c).map((p) => `(${p[0]},${p[1]})`).join(",")}]`;
  const byPlan = new Map<string, { vue: string; contours: number[][][]; taille: number[] }>();
  for (const v of res.vues) {
    const m = v.mesures;
    if (!m?.contours_sculta?.length || !m.plan_sculta || byPlan.has(m.plan_sculta)) continue;
    byPlan.set(m.plan_sculta, { vue: v.vue, contours: m.contours_sculta, taille: m.taille_m });
  }
  if (!byPlan.size) return null;
  const reach = Math.ceil(Math.max(...[...byPlan.values()].flatMap((v) => v.taille)) * 0.6 + 1);
  const prism = (c: number[][][], tail: string) => {
    const one = c.map((k) => `extrude2d(${pts(k)}, -${reach}, ${reach})`);
    return `${one.length > 1 ? `union([${one.join(", ")}])` : one[0]}${tail}`;
  };
  const lines = [
    "# Silhouettes des vues de référence (mesurer_references), en mètres, repère sculta (Z en haut, avant +Y), centrées.",
    "# Chaque prisme a exactement le contour d'une vue ; leur intersection est la coque brute. Usage : intersecte tes",
    "# volumes arrondis (loft, cylindres…) avec ces prismes pour qu'ils aient la silhouette exacte des images.",
  ];
  const names: string[] = [];
  const xy = byPlan.get("xy"), yz = byPlan.get("yz"), xz = byPlan.get("xz");
  if (xy) { lines.push(`# vue ${xy.vue}`, `_haut = ${prism(xy.contours, "")}`); names.push("_haut"); }
  if (yz) { lines.push(`# vue ${yz.vue}`, `_cote = ${prism(yz.contours, " | rot(90,0,90)")}`); names.push("_cote"); }
  if (xz) { lines.push(`# vue ${xz.vue}`, `_face = ${prism(xz.contours, " | rot(90,0,0)")}`); names.push("_face"); }
  lines.push(`# exemple : coque brute (bloc anguleux, à remplacer par tes pièces) :`, `# brut = ${names.map((n, i) => (i ? `intersect(${n})` : n)).join(" | ")} | mat("coque", color=(0.8,0.8,0.8))`);
  return lines.join("\n") + "\n";
}

function slugPiece(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40);
}

const MAX_ENGINE_RETRIES = 6;

export class Factory extends EventEmitter {
  harness!: Harness;
  kit!: AgentKit;
  readonly git: Git;
  private runs = new Map<string, Run>();
  private agents = new Map<number, AgentInfo>();
  private localModels!: MutableModels;
  private metrics: Metrics = { since: Date.now(), byRole: {}, byDay: {} };
  private ateliers = new Map<string, Atelier>();
  private atelierNext = 1;
  private metricsTimer?: NodeJS.Timeout;
  private reports = new Map<number, WorkerReport>();
  private timeline: TimelineEvent[] = [];
  private settings!: Settings;
  private milestones = new Map<string, MilestoneGate>();
  private sheetAsked = new Set<string>();
  private driving = new Set<string>();
  private mainLock = new Mutex();
  private timer?: NodeJS.Timeout;
  model: ModelStatus;
  private closing = false;
  private needsKickoff = false;
  private project!: ProjectState;
  private conceptionStarted = false;

  constructor(readonly m: Manifest, readonly tickets: TicketStore) {
    super();
    this.setMaxListeners(100);
    this.git = new Git(m);
    this.model = { url: m.models.endpoint, ok: false, models: [], error: "pas encore vérifié" };
  }

  // ================================================================ ouverture et reprise

  async open() {
    mkdirSync(this.m.factory.data, { recursive: true });
    this.cleanPieces();
    const host: ToolHost = {
      m: this.m,
      tickets: this.tickets,
      agentOf: (cid) => this.agents.get(cid),
      runOf: (cid) => this.runOfConversation(cid),
      recordReport: async (cid, report) => this.recordReport(cid, report),
      recordVerdict: async (cid, verdict) => this.recordVerdict(cid, verdict),
      event: (t, k, l, msg) => this.event(t, k, l, msg),
      currentMilestone: () => this.currentMilestone() ?? this.m.tickets.milestones.find((x) => this.milestones.get(x.id)?.status !== "valide")?.id ?? null,
      pilotBoard: (cid) => (cid === this.settings.pilotConversationId ? this.pilotBoard() : undefined),
      recordInference: (cid, ms, usage, error) => this.recordInference(cid, ms, usage, error),
      writeMilestoneSheet: (jalon, scenarios) => this.writeMilestoneSheet(jalon, scenarios),
      maxTokensFor: (cid) => {
        const r = this.roleOf(cid);
        return r ? roleMaxTokens(this.m, r) : undefined;
      },
      proposeVersion: (cid, a, cwd) => this.proposeVersion(cid, a, cwd),
      assembleAtelier: (cid, a, cwd) => this.assembleAtelier(cid, a, cwd),
      measureReferences: (cid, a, cwd) => this.measureReferences(cid, a, cwd),
      compareReference: (cid, a, cwd) => this.compareReference(cid, a, cwd),
      generatePiece: (cid, a, cwd) => this.generatePiece(cid, a, cwd),
      ebaucher: (cid, a, cwd) => this.ebaucher(cid, a, cwd),
    };
    const chost: ConceptionHost = {
      m: this.m,
      state: () => this.project,
      save: (mut) => this.saveProject(mut),
      event: (k, l, msg) => this.event(null, k, l, msg),
    };
    this.kit = await createAgentKit(this.m, host, chost);
    this.harness = await Harness.open(
      await openNodeSqliteStorage(join(this.m.factory.data, "usine.sqlite")),
      {
        models: (this.localModels = createLocalModels(this.m)),
        registry: this.kit.registry,
        env: ({ cwd }) => new NodeExecutionEnv({ cwd: cwd ?? this.m.root }),
        settings: {
          progress: { partialIntervalMs: 250, outputIntervalMs: 250 },
          toolExecution: "sequential",
          retry: { maxRetries: 4 },
          stream: { timeoutMs: 600_000 },
        },
        onReport: (r) => console.error("[durable]", r.kind, r.error instanceof Error ? r.error.message : r.error),
      },
      ctx,
    );
    this.settings = clone((await this.harness.snapshot(FactorySettings, ctx)) ?? { paused: false, parallel: null, pilotConversationId: null, controlConversationId: null });
    for (const r of Object.values((await this.harness.snapshot(Runs, ctx))?.items ?? {})) this.runs.set(r.id, clone(r));
    for (const a of Object.values((await this.harness.snapshot(Agents, ctx))?.items ?? {})) this.agents.set(a.conversationId, clone(a));
    for (const g of Object.values((await this.harness.snapshot(Milestones, ctx))?.items ?? {})) this.milestones.set(g.id, clone(g));
    this.timeline = clone((await this.harness.snapshot(Timeline, ctx))?.items ?? []);
    this.project = { ...initialProject(), ...clone((await this.harness.snapshot(ProjectDoc, ctx)) ?? {}) };
    this.metrics = clone((await this.harness.snapshot(MetricsDoc, ctx)) ?? { since: Date.now(), byRole: {}, byDay: {} });
    const at = await this.harness.snapshot(AtelierDoc, ctx);
    for (const a of Object.values(at?.items ?? {})) this.ateliers.set(a.id, clone(a));
    this.atelierNext = at?.next ?? 1;
    // Un atelier resté en préparation (arrêt pendant le worktree) n'a pas d'agent : il est fermé.
    for (const a of this.ateliers.values()) if (a.statut === "preparation") { a.statut = "abandonne"; await this.saveAtelier(a); }
    // Agents d'atelier en cours : outils et consignes à jour (pièces, assemblage…), comme le concepteur.
    for (const a of this.ateliers.values()) {
      if (a.statut !== "en_cours" || !a.conversationId) continue;
      const c = await this.harness.conversation(a.conversationId as ConversationId, ctx).catch(() => null);
      const spec: AgentSpec = { type: "asset", atelier: true };
      await c?.configure({ extensions: this.kit.extensions, tools: this.kit.toolsFor("ouvrier", spec), instructions: this.kit.instructions("ouvrier", spec) }, ctx);
      // Images de la discussion dans sa copie de travail (les anciens ateliers ne les y avaient pas).
      if (a.images) this.syncReferenceImages(a);
      else void this.backfillAtelierImages(a).then(() => this.syncReferenceImages(a)).catch(() => {});
    }
    await this.ensurePilot();
    if (this.phase === "conception" || this.phase === "validation_conception") await this.ensureConcepteur();
    if (this.phase === "production") this.needsKickoff = true; // requestId fixe : sans effet si déjà fait
    this.harness.resume();
    this.model = await probeModels(this.m);

    // Un run dont la copie de travail n'est pas sous le dossier de worktrees de CE projet vient d'une autre installation
    // (base copiée, projet déplacé) : le reprendre agirait sur les fichiers d'une autre usine. Il est arrêté, jamais repris.
    const wtRoot = resolve(this.m.factory.worktrees) + "/";
    for (const r of this.runs.values()) {
      if (r.status !== "running" || !r.worktree || resolve(r.worktree).startsWith(wtRoot)) continue;
      r.status = "aborted";
      r.phase = "echec";
      r.endedAt = Date.now();
      await this.saveRun(r);
      this.event(r.ticketId, "run", "warn", `${r.id} non repris : sa copie de travail (${r.worktree}) n'appartient pas à ce projet`);
    }

    // Tickets restés « dans l'usine » sans run actif (arrêt brutal pendant une transition) : retour à « prêt ».
    for (const t of this.tickets.list())
      if (FACTORY_STATUSES.includes(t.status) && !this.activeRunOf(t.id)) this.tickets.update(t.id, { status: "pret" }, "usine", "reprise après arrêt");
    // En pause au démarrage : pi-durable reprendrait de lui-même les générations interrompues ; on les suspend.
    if (this.settings.paused) await this.suspendRuns(this.allRuns().filter((r) => r.status === "running" && !r.paused));
    for (const r of this.runs.values()) if (r.status === "running") void this.drive(r.id);

    this.tickets.on("created", (t: Ticket, _before: unknown, by?: string) => this.onTicketCreated(t, by));
    this.tickets.on("changed", () => this.emitChanged());
    this.tickets.watch();
    this.event(null, "usine", "info", `usine ouverte : ${this.tickets.list().length} tickets, ${this.kit.apiSize} classes Godot indexées`);
    this.timer = setInterval(() => void this.tick(), 3000);
    void this.tick();
  }

  async close() {
    this.closing = true;
    clearInterval(this.timer);
    this.tickets.close();
    await this.kit.close();
    await this.harness.close(ctx);
  }

  // ================================================================ état, événements

  get paused() {
    return this.settings.paused;
  }
  get parallel() {
    return this.settings.parallel ?? this.m.factory.parallel;
  }
  get pilotId() {
    return this.settings.pilotConversationId!;
  }

  private async saveSettings() {
    await this.harness.commit(async (tx) => Object.assign(await tx.doc(FactorySettings), clone(this.settings)), ctx);
    this.emitChanged();
  }

  /** Suspend des runs : leurs agents s'arrêtent (conversation gardée), la reprise continuera à la même phase. */
  private async suspendRuns(runs: Run[]) {
    for (const r of runs) {
      r.paused = true;
      if (r.phase === "travail" && r.worker.conversationId) r.resumes = (r.resumes ?? 0) + 1;
      await this.saveRun(r);
      const cids = r.phase === "travail" ? [r.worker.conversationId] : r.phase === "relecture" ? r.reviews.filter((x) => x.status === "running").map((x) => x.conversationId) : [];
      for (const cid of cids) if (cid) await (await this.conversation(cid)).abort(ctx).catch(() => {});
      if (r.phase === "relecture") {
        r.reviews = r.reviews.filter((x) => x.status !== "running"); // refaites à neuf à la reprise
        await this.saveRun(r);
      }
    }
  }

  /**
   * Pause : plus aucun ticket ne démarre, et les runs en cours s'arrêtent SANS rien perdre. Le tour de l'ouvrier est
   * interrompu (sa conversation et ses fichiers restent) et reprendra par « reprends où tu en étais » ; une relecture en
   * cours est refaite à la reprise ; contrôles et intégration finissent leur étape. Chaque run garde sa phase, même après
   * un redémarrage. Reprise : les runs repartent de leur phase.
   */
  async setPaused(paused: boolean) {
    if (this.settings.paused === paused) return;
    this.settings.paused = paused;
    await this.saveSettings();
    const running = this.allRuns().filter((r) => r.status === "running");
    if (paused) {
      await this.suspendRuns(running);
      this.event(null, "usine", "warn", `usine en pause : ${running.length} run(s) suspendu(s), ils reprendront à leur étape`);
    } else {
      for (const r of running) {
        r.paused = false;
        await this.saveRun(r);
        void this.drive(r.id);
      }
      this.event(null, "usine", "ok", `usine relancée${running.length ? ` : ${running.length} run(s) reprennent` : ""}`);
    }
  }

  async setParallel(n: number) {
    this.settings.parallel = Math.max(1, Math.min(8, Math.round(n)));
    await this.saveSettings();
  }

  // ================================================================ personnel : modèles, réflexion, limites

  /** Le personnel de l'usine : qui travaille avec quel modèle, ses limites, et ce qu'il a consommé. */
  async staffView() {
    const m = this.m;
    const runs = this.allRuns();
    const workers = runs.reduce((a, r) => ({ input: a.input + r.tokens.input, output: a.output + r.tokens.output }), { input: 0, output: 0 });
    const roleUsage = async (cid: number | null) => (cid ? await this.usage(cid).catch(() => ({ input: 0, output: 0 })) : { input: 0, output: 0 });
    const count = (role: string) => [...this.agents.values()].filter((a) => a.role === role).length;
    const comp = this.kit.pilotCompaction();
    return {
      endpoint: m.models.endpoint,
      available: this.model.models,
      modelOk: this.model.ok,
      vision: m.models.vision,
      contextWindow: m.models.contextWindow,
      maxTokens: m.models.maxTokens,
      pilotCompactAt: m.models.contextWindow - (comp.reserveTokens ?? 0),
      keepRecentTokens: comp.keepRecentTokens ?? 0,
      parallel: this.parallel,
      maxAttempts: m.factory.maxAttempts,
      workerTimeoutMin: m.factory.workerTimeoutMin,
      reviewerTimeoutMin: m.factory.reviewerTimeoutMin,
      roles: (["pilote", "concepteur", "ouvrier", "relecteur"] as Role[]).map((role) => ({
        role,
        model: m.models.roles[role].model,
        thinking: m.models.roles[role].thinking,
        maxTokens: roleMaxTokens(m, role),
        maxTokensOwn: m.models.roles[role].maxTokens ?? null,
        conversations: count(role),
      })),
      specialites: Object.entries(m.agents.specialites).map(([type, sp]) => ({ type, thinking: sp.thinking ?? null })),
      reviewers: m.agents.relecteurs.map((r) => ({ id: r.id, label: r.label })),
      usage: {
        pilote: await roleUsage(this.settings.pilotConversationId ?? null),
        concepteur: await roleUsage(this.project.conceptionConversationId),
        ouvriers: workers,
        runs: runs.length,
      },
    };
  }

  /**
   * Change le personnel : écrit usine.yaml (commentaires gardés), redéclare les modèles et reconfigure les agents
   * durables (pilote, concepteur). Les ouvriers et relecteurs prennent le réglage à leur prochaine conversation.
   */
  async updateStaff(p: {
    roles?: Partial<Record<Role, { model?: string; thinking?: Thinking; maxTokens?: number | null }>>;
    contextWindow?: number; maxTokens?: number; pilotCompactAt?: number;
    parallel?: number; maxAttempts?: number; workerTimeoutMin?: number; reviewerTimeoutMin?: number;
  }) {
    const m = this.m;
    const THINK: Thinking[] = ["off", "minimal", "low", "medium", "high", "xhigh"];
    const int = (v: unknown, min: number, max: number, name: string) => {
      const n = Number(v);
      if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} : entier entre ${min} et ${max} attendu`);
      return n;
    };
    // Tout est vérifié avant d'appliquer quoi que ce soit : une valeur refusée ne laisse rien à moitié changé.
    const roles = Object.entries(p.roles ?? {}) as [Role, { model?: string; thinking?: Thinking; maxTokens?: number | null }][];
    for (const [role, r] of roles) {
      if (!m.models.roles[role]) throw new Error(`Rôle inconnu : ${role}`);
      if (r.model !== undefined && !String(r.model).trim()) throw new Error(`${role} : modèle vide`);
      if (r.thinking !== undefined && !THINK.includes(r.thinking)) throw new Error(`${role} : réflexion inconnue (${THINK.join(", ")})`);
    }
    const win = p.contextWindow !== undefined ? int(p.contextWindow, 8192, 4_194_304, "fenêtre de contexte") : m.models.contextWindow;
    const out = p.maxTokens !== undefined ? int(p.maxTokens, 1024, 262_144, "jetons de réponse") : m.models.maxTokens;
    if (out * 2 > win) throw new Error("Les jetons de réponse doivent tenir au moins deux fois dans la fenêtre de contexte.");
    // Plafond par rôle : un nombre le fixe, null le rend au réglage global.
    const roleMax = new Map<Role, number | null>();
    for (const [role, r] of roles) {
      if (r.maxTokens === undefined) continue;
      roleMax.set(role, r.maxTokens === null ? null : int(r.maxTokens, 1024, 262_144, `jetons de réponse (${role})`));
    }
    for (const role of Object.keys(m.models.roles) as Role[]) {
      const own = roleMax.has(role) ? roleMax.get(role) : m.models.roles[role].maxTokens;
      if (own != null && own * 2 > win) throw new Error(`${role} : les jetons de réponse doivent tenir au moins deux fois dans la fenêtre de contexte.`);
    }
    const compactAt = p.pilotCompactAt !== undefined ? int(p.pilotCompactAt, 16_384, 4_194_304, "seuil de résumé du pilote") : undefined;
    const attempts = p.maxAttempts !== undefined ? int(p.maxAttempts, 1, 10, "tentatives") : undefined;
    const wTimeout = p.workerTimeoutMin !== undefined ? int(p.workerTimeoutMin, 5, 480, "délai ouvrier") : undefined;
    const rTimeout = p.reviewerTimeoutMin !== undefined ? int(p.reviewerTimeoutMin, 2, 240, "délai relecteur") : undefined;
    const parallel = p.parallel !== undefined ? int(p.parallel, 1, 8, "ouvriers en parallèle") : undefined;

    const doc = YAML.parseDocument(readFileSync(m.file, "utf8"));
    for (const [role, r] of roles) {
      // Un rôle absent du fichier (concepteur qui reprend le pilote) doit garder un modèle une fois écrit.
      if (!doc.hasIn(["models", "roles", role])) doc.setIn(["models", "roles", role, "model"], m.models.roles[role].model);
      if (r.model !== undefined) doc.setIn(["models", "roles", role, "model"], (m.models.roles[role].model = r.model.trim()));
      if (r.thinking !== undefined) doc.setIn(["models", "roles", role, "thinking"], (m.models.roles[role].thinking = r.thinking));
      if (roleMax.has(role)) {
        const v = roleMax.get(role)!;
        if (v === null) {
          doc.deleteIn(["models", "roles", role, "max_tokens"]);
          delete m.models.roles[role].maxTokens;
        } else doc.setIn(["models", "roles", role, "max_tokens"], (m.models.roles[role].maxTokens = v));
      }
    }
    if (p.contextWindow !== undefined) doc.setIn(["models", "context_window"], (m.models.contextWindow = win));
    if (p.maxTokens !== undefined) doc.setIn(["models", "max_tokens"], (m.models.maxTokens = out));
    if (compactAt !== undefined) doc.setIn(["models", "pilot_compact_at"], (m.models.pilotCompactAt = compactAt));
    if (attempts !== undefined) doc.setIn(["factory", "max_attempts"], (m.factory.maxAttempts = attempts));
    if (wTimeout !== undefined) doc.setIn(["factory", "worker_timeout_min"], (m.factory.workerTimeoutMin = wTimeout));
    if (rTimeout !== undefined) doc.setIn(["factory", "reviewer_timeout_min"], (m.factory.reviewerTimeoutMin = rTimeout));
    writeFileSync(m.file, doc.toString({ lineWidth: 140 }));
    if (parallel !== undefined) await this.setParallel(parallel);
    applyLocalModels(this.localModels, m);
    const reconf = async (cid: number | null | undefined, role: Role) => {
      if (!cid) return;
      const c = await this.harness.conversation(cid as ConversationId, ctx);
      if (!c) return;
      const rm = m.models.roles[role];
      await c.configure({
        model: { provider: PROVIDER, modelId: rm.model },
        thinkingLevel: rm.thinking,
        ...(role === "pilote" ? { compaction: this.kit.pilotCompaction() } : {}),
      }, ctx);
    };
    await reconf(this.settings.pilotConversationId, "pilote");
    await reconf(this.project.conceptionConversationId, "concepteur");
    await this.mainLock.lock(() => this.git.commitPaths(["usine.yaml"], "usine : personnel mis à jour"));
    this.event(null, "usine", "ok", "personnel mis à jour (usine.yaml)");
    return this.staffView();
  }

  // ================================================================ mesures

  /** Rôle de modèle d'une conversation : l'atelier travaille avec le réglage des ouvriers. */
  private roleOf(cid: number): Role | undefined {
    if (cid === this.settings.pilotConversationId) return "pilote";
    if (cid === this.project.conceptionConversationId) return "concepteur";
    const r = this.agents.get(cid)?.role;
    return r === "atelier" ? "ouvrier" : (r as Role | undefined);
  }

  private recordInference(cid: number, ms: number, usage: { input?: number; output?: number; cacheRead?: number } | undefined, error: boolean) {
    const role = this.agents.get(cid)?.role ?? (cid === this.settings.pilotConversationId ? "pilote" : "autre");
    const day = new Date().toISOString().slice(0, 10);
    const add = (o: Record<string, InferenceStat>, k: string) => {
      const x = (o[k] ??= { requests: 0, ms: 0, input: 0, output: 0, cacheRead: 0, errors: 0 });
      x.requests++;
      x.ms += ms;
      x.input += usage?.input ?? 0;
      x.output += usage?.output ?? 0;
      x.cacheRead += usage?.cacheRead ?? 0;
      if (error) x.errors++;
    };
    add(this.metrics.byRole, role);
    add(this.metrics.byDay, day);
    // Écrit au plus toutes les 5 s (une génération rapide en rafale ne doit pas multiplier les commits).
    this.metricsTimer ??= setTimeout(() => {
      this.metricsTimer = undefined;
      void this.harness.commit(async (tx) => Object.assign(await tx.doc(MetricsDoc), clone(this.metrics)), ctx).catch(() => {});
    }, 5000);
  }

  /** Toutes les mesures de l'usine : inférence (temps, jetons, débit), runs (phases, types, réussite), débit par jour. */
  metricsView() {
    const sum = (xs: InferenceStat[]) => xs.reduce((a, x) => ({
      requests: a.requests + x.requests, ms: a.ms + x.ms, input: a.input + x.input, output: a.output + x.output, cacheRead: a.cacheRead + x.cacheRead, errors: a.errors + x.errors,
    }), { requests: 0, ms: 0, input: 0, output: 0, cacheRead: 0, errors: 0 });
    const withRates = (x: InferenceStat) => ({
      ...x,
      avgMs: x.requests ? Math.round(x.ms / x.requests) : null,
      outputPerSec: x.ms ? +(x.output / (x.ms / 1000)).toFixed(1) : null,
      cacheRate: x.input ? +(x.cacheRead / x.input).toFixed(3) : null,
    });
    const med = (xs: number[]) => {
      if (!xs.length) return null;
      const s = [...xs].sort((a, b) => a - b);
      const i = Math.floor(s.length / 2);
      return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
    };
    const runs = this.allRuns();
    const finished = runs.filter((r) => r.status === "ok" || r.status === "ko");
    const PHASES = ["preparation", "travail", "controles", "relecture", "integration"] as const;
    const phaseMs: Record<string, number[]> = {};
    for (const r of finished) {
      const t = r.phaseTimes as Record<string, number | undefined>;
      const seq = [...PHASES.map((p) => [p, t[p]] as const), ["fin", r.endedAt ?? undefined] as const].filter(([, v]) => typeof v === "number") as [string, number][];
      for (let i = 0; i < seq.length - 1; i++) (phaseMs[seq[i][0]] ??= []).push(seq[i + 1][1] - seq[i][1]);
    }
    const byType: Record<string, { ok: number; ko: number; minutes: number[]; attempts: number[] }> = {};
    for (const r of finished) {
      const type = this.tickets.get(r.ticketId)?.type ?? "?";
      const x = (byType[type] ??= { ok: 0, ko: 0, minutes: [], attempts: [] });
      if (r.status === "ok") { x.ok++; x.attempts.push(r.attempt); } else x.ko++;
      if (r.endedAt) x.minutes.push((r.endedAt - r.startedAt) / 60000);
    }
    const days: Record<string, { ok: number; ko: number; runMinutes: number }> = {};
    for (const r of finished) {
      if (!r.endedAt) continue;
      const d = new Date(r.endedAt).toISOString().slice(0, 10);
      const x = (days[d] ??= { ok: 0, ko: 0, runMinutes: 0 });
      if (r.status === "ok") x.ok++; else x.ko++;
      x.runMinutes += (r.endedAt - r.startedAt) / 60000;
    }
    const gates: Record<string, { runs: number; fails: number; ms: number[] }> = {};
    for (const r of runs) for (const g of r.gates ?? []) {
      const x = (gates[g.name] ??= { runs: 0, fails: 0, ms: [] });
      x.runs++;
      if (!g.ok) x.fails++;
      x.ms.push(g.durationMs);
    }
    const work = this.tickets.list().filter((t) => !NOT_WORK.includes(t.type));
    const first = runs.reduce((a, r) => Math.min(a, r.startedAt), Date.now());
    return {
      since: this.metrics.since,
      inference: {
        total: withRates(sum(Object.values(this.metrics.byRole))),
        byRole: Object.fromEntries(Object.entries(this.metrics.byRole).map(([k, v]) => [k, withRates(v)])),
        byDay: Object.entries(this.metrics.byDay).sort(([a], [b]) => a.localeCompare(b)).map(([day, v]) => ({ day, ...withRates(v) })),
      },
      runs: {
        total: runs.length,
        running: runs.filter((r) => r.status === "running").length,
        ok: runs.filter((r) => r.status === "ok").length,
        ko: runs.filter((r) => r.status === "ko").length,
        tokens: runs.reduce((a, r) => ({ input: a.input + r.tokens.input, output: a.output + r.tokens.output }), { input: 0, output: 0 }),
        wallHours: runs.length ? +((Date.now() - first) / 3_600_000).toFixed(1) : 0,
        workerHours: +(finished.reduce((a, r) => a + ((r.endedAt ?? r.startedAt) - r.startedAt), 0) / 3_600_000).toFixed(1),
        phases: Object.fromEntries(PHASES.map((p) => [p, { medianMs: med(phaseMs[p] ?? []), totalMs: (phaseMs[p] ?? []).reduce((a, b) => a + b, 0) }])),
        byType: Object.fromEntries(Object.entries(byType).map(([k, x]) => [k, {
          ok: x.ok, ko: x.ko, medianMinutes: med(x.minutes), firstTryRate: x.attempts.length ? +(x.attempts.filter((a) => a === 1).length / x.attempts.length).toFixed(2) : null,
        }])),
        byDay: Object.entries(days).sort(([a], [b]) => a.localeCompare(b)).map(([day, x]) => ({ day, ...x, runMinutes: Math.round(x.runMinutes) })),
        gates: Object.fromEntries(Object.entries(gates).map(([k, x]) => [k, { runs: x.runs, fails: x.fails, medianMs: med(x.ms) }])),
      },
      tickets: {
        byStatus: Object.fromEntries([...new Set(work.map((t) => t.status))].map((st) => [st, work.filter((t) => t.status === st).length])),
        total: work.length,
      },
    };
  }

  private changedTimer?: NodeJS.Timeout;
  emitChanged() {
    this.changedTimer ??= setTimeout(() => {
      this.changedTimer = undefined;
      this.emit("changed");
    }, 250);
  }

  private timelineDirty?: NodeJS.Timeout;
  event(ticketId: string | null, kind: string, level: TimelineEvent["level"], message: string) {
    const e: TimelineEvent = { at: Date.now(), ticketId, kind, level, message };
    this.timeline.push(e);
    if (this.timeline.length > 500) this.timeline.splice(0, this.timeline.length - 500);
    console.log(`[${level}] ${ticketId ?? "usine"} · ${message}`);
    this.emit("timeline", e);
    this.timelineDirty ??= setTimeout(() => {
      this.timelineDirty = undefined;
      if (this.closing) return;
      void this.harness.commit(async (tx) => {
        (await tx.doc(Timeline)).items = clone(this.timeline);
      }, ctx);
    }, 1000);
  }

  getTimeline() {
    return this.timeline;
  }
  allRuns() {
    return [...this.runs.values()].sort((a, b) => b.startedAt - a.startedAt);
  }
  runsOf(ticketId: string) {
    return this.allRuns().filter((r) => r.ticketId === ticketId);
  }
  activeRunOf(ticketId: string) {
    return this.allRuns().find((r) => r.ticketId === ticketId && r.status === "running");
  }
  agentInfo(cid: number) {
    return this.agents.get(cid);
  }
  milestoneGates() {
    return this.milestones;
  }

  private runOfConversation(cid: number): Run | undefined {
    for (const r of this.runs.values())
      if (r.worker.conversationId === cid || r.reviews.some((x) => x.conversationId === cid)) return r;
    return undefined;
  }

  private async saveRun(r: Run) {
    this.runs.set(r.id, r);
    await this.harness.commit(async (tx) => {
      (await tx.doc(Runs)).items[r.id] = clone(r);
    }, ctx);
    this.emitChanged();
  }

  private async setPhase(r: Run, phase: RunPhase) {
    r.phase = phase;
    r.phaseTimes[phase] = Date.now();
    await this.saveRun(r);
  }

  // ================================================================ conversations

  /** Crée une conversation d'agent exactement une fois : son id est enregistré par `attach` dans le même commit. */
  private async newConversation(o: {
    role: Role; title: string; ticketId: string | null; cwd: string; spec?: AgentSpec; thinking?: Ticket["thinking"];
    attach: (cid: number) => void; infoRole?: AgentInfo["role"];
  }): Promise<number> {
    const cid = await this.harness.commit(async (tx) => {
      const c = await tx.createConversation({ ownership: { kind: "ownerless" } });
      await this.kit.configureNew(tx, Number(c.id), { role: o.role, spec: o.spec, cwd: o.cwd, thinking: o.thinking, title: o.title });
      const info: AgentInfo = { conversationId: Number(c.id), role: o.infoRole ?? o.role, title: o.title, ticketId: o.ticketId };
      (await tx.doc(Agents)).items[String(c.id)] = info;
      return Number(c.id);
    }, ctx);
    this.agents.set(cid, { conversationId: cid, role: o.infoRole ?? o.role, title: o.title, ticketId: o.ticketId });
    o.attach(cid);
    return cid;
  }

  async conversation(cid: number): Promise<Conversation> {
    const c = await this.harness.conversation(cid as ConversationId, ctx);
    if (!c) throw new Error(`Conversation inconnue : ${cid}`);
    return c;
  }

  /** Soumet (exactement une fois grâce au requestId) puis attend la réponse, au plus `timeoutMs`. */
  private async ask(cid: number, content: string, requestId: string, timeoutMs: number): Promise<string> {
    const c = await this.conversation(cid);
    const submission = await c.submit({ type: "input", content, requestId, whenBusy: "followUp" }, ctx);
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<"timeout">((r) => (timer = setTimeout(() => r("timeout"), timeoutMs)));
    const settled = await Promise.race([submission.wait(ctx), timeout]);
    clearTimeout(timer);
    if (settled === "timeout") {
      await c.abort(ctx).catch(() => {});
      return "timeout";
    }
    return settled.status === "done" ? "done" : `unanswered: ${(settled as { reason?: string }).reason ?? "?"}`;
  }

  // ================================================================ pilote

  private async ensurePilot() {
    const existing = this.settings.pilotConversationId ? await this.harness.conversation(this.settings.pilotConversationId as ConversationId, ctx) : null;
    if (existing) {
      // Un pilote créé par une version précédente reçoit les outils, consignes, tableau de bord et réglages actuels.
      await existing.configure({
        extensions: this.kit.extensions, compaction: this.kit.pilotCompaction(),
        tools: this.kit.toolsFor("pilote"), instructions: this.kit.instructions("pilote"),
      }, ctx);
      return;
    }
    this.needsKickoff = true;
    await this.newConversation({
      role: "pilote",
      title: "Pilote",
      ticketId: null,
      cwd: this.m.root,
      attach: (cid) => (this.settings.pilotConversationId = cid),
    });
    await this.saveSettings();
  }

  /**
   * Tableau de bord du pilote : son rôle en une phrase et l'état de l'usine, calculés par le code. Rendu avant chaque
   * requête et réécrit en entier après une compaction : quoi que le résumé ait perdu, le pilote sait qui il est et où
   * en est le jeu. Court et sans valeur qui bouge à chaque seconde (une mise à jour n'est envoyée que s'il change).
   */
  private pilotBoard(): string {
    const all = this.tickets.list();
    const work = all.filter((t) => !NOT_WORK.includes(t.type));
    const cur = this.currentMilestone();
    const ms = cur ? this.m.tickets.milestones.find((x) => x.id === cur) : undefined;
    const count = (st: string) => work.filter((t) => t.status === st).length;
    const line = (t: Ticket) => `- ${t.id} ${t.title.slice(0, 90)}${t.milestone ? ` (${t.milestone})` : ""}`;
    const list = (title: string, ts: Ticket[], max = 10) =>
      ts.length ? [`${title} (${ts.length}) :`, ...ts.slice(0, max).map(line), ...(ts.length > max ? [`- … et ${ts.length - max} autres (lister_tickets)`] : [])] : [];
    const gates = this.m.tickets.milestones.map((x) => `${x.id} ${({ a_venir: "à venir", en_cours: "en cours", test_humain: "test humain", valide: "validé" } as Record<string, string>)[this.milestones.get(x.id)?.status ?? "a_venir"]}`);
    return [
      `Tu es le PILOTE (superviseur) de l'usine du jeu « ${this.m.project.name} ». Tu ne codes pas : tu découpes le travail en tickets, ` +
        `tu débloques les échecs, tu vérifies les jalons et tu transformes chaque retour de l'humain en tickets. Ton rôle complet et tes règles sont dans <instructions>.`,
      `Ce tableau est recalculé par l'usine avant chacune de tes requêtes : il fait foi, même si le début de ta conversation a été résumé. ` +
        `En cas de doute sur un ticket, relis-le (lire_ticket) avant d'agir.`,
      "",
      `Phase : ${this.phase}. Jalon courant : ${ms ? `${ms.id} — ${ms.title}` : "aucun"}. Jalons : ${gates.join(", ") || "aucun"}.`,
      `Tickets de travail : ${count("termine")} terminés, ${count("en_cours") + count("verification") + count("revue")} dans l'usine, ${count("pret")} prêts, ` +
        `${count("brouillon")} brouillons, ${count("bloque")} bloqués, ${count("abandonne")} abandonnés.`,
      ...list("Attendent l'humain (test_humain)", all.filter((t) => t.status === "test_humain")),
      ...list("Bloqués : à replanifier par toi", work.filter((t) => t.status === "bloque")),
      ...list("Dans l'usine", work.filter((t) => FACTORY_STATUSES.includes(t.status))),
      ...list("Brouillons à compléter", work.filter((t) => t.status === "brouillon"), 6),
    ].join("\n");
  }

  /** Un événement pour le pilote : soumis une seule fois (requestId), mis en file s'il est occupé. */
  async tellPilot(requestId: string, content: string | UserInput) {
    // Le superviseur n'entre en jeu qu'en production : avant, la conception et l'architecture sont l'affaire de l'humain.
    if (!this.producing) return void this.event(null, "pilote", "info", `message au pilote ignoré (phase ${this.phase})`);
    const c = await this.conversation(this.pilotId);
    await c.submit({ type: "input", content, requestId, whenBusy: "followUp" }, ctx);
    this.emitChanged();
  }

  async pilotBusy(): Promise<boolean> {
    const c = await this.conversation(this.pilotId);
    const w = await c.watch(ctx, { min: 1, max: 2 });
    try {
      const live = (w.value.docs as Record<string, unknown>)["pi.live"] as { run?: unknown } | undefined;
      return Boolean(live?.run);
    } finally {
      await w.stop();
    }
  }

  private onTicketCreated(t: Ticket, by?: string) {
    this.emitChanged();
    if (by === "pilote" || by === "usine") return;
    if (t.status === "brouillon" && !NOT_WORK.includes(t.type))
      void this.tellPilot(
        `nouveau:${t.id}`,
        `Nouveau ticket ouvert par l'humain : ${t.id} « ${t.title} » (type ${t.type}${t.milestone ? `, jalon ${t.milestone}` : ""}).\n` +
          `Lis-le (lire_ticket). S'il tient en 1 à 4 fichiers : réécris-le au format ouvrier et passe-le « pret » (modifier_ticket). ` +
          `Sinon : passe-le en type epic et crée les tickets enfants (contrats d'abord, avec dependances et parent ${t.id}). ` +
          `S'il manque une décision de design : demander_humain.`,
      );
  }

  // ================================================================ projet : conception → architecture → production

  get phase(): Phase {
    return this.project.phase;
  }
  get cycle(): number {
    return this.project.cycle ?? 1;
  }
  /** La production a commencé un jour : elle continue pendant une conception de suite (le jeu existant n'attend pas). */
  get producing(): boolean {
    return this.phase === "production" || this.cycle > 1;
  }
  projectState(): ProjectState {
    return this.project;
  }

  private async saveProject(mut: (s: ProjectState) => void) {
    mut(this.project);
    await this.harness.commit(async (tx) => Object.assign(await tx.doc(ProjectDoc), clone(this.project)), ctx);
    this.emitChanged();
  }

  get concepteurId(): number | null {
    return this.project.conceptionConversationId;
  }

  private async ensureConcepteur() {
    const cid = this.project.conceptionConversationId;
    const existing = cid ? await this.harness.conversation(cid as ConversationId, ctx) : null;
    if (existing) {
      // Extensions, outils et consignes ajoutés depuis sa création (mesures, suite du jeu…).
      await existing.configure({ extensions: this.kit.extensions, tools: this.kit.toolsFor("concepteur"), instructions: this.kit.instructions("concepteur") }, ctx);
      return;
    }
    let created = 0;
    await this.newConversation({
      role: "concepteur", title: "Concepteur", ticketId: null, cwd: this.m.root,
      attach: (id) => (created = id),
    });
    await this.saveProject((s) => (s.conceptionConversationId = created));
    this.event(null, "conception", "info", "agent concepteur créé : l'entretien commence dès que le modèle répond");
  }

  private listDir(rel: string) {
    const dir = join(this.m.root, rel);
    return existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((f) => !basename(f).startsWith(".") && statSync(join(dir, f)).isFile()) : [];
  }

  /** Premier message du concepteur (requestId fixe : envoyé une seule fois). */
  private async conceptionKickoff() {
    const refs = this.listDir("docs/reference");
    const assets = this.listDir("assets_utilisateur");
    await this.tellConcepteur(
      "conception:demarrage",
      `Nouveau projet : « ${this.m.project.name} »${this.m.project.description ? ` — ${this.m.project.description}` : ""}.\n\n` +
        (refs.length
          ? `L'humain a fourni des documents de référence (docs/reference/) : lis-les TOUS d'abord, puis pré-remplis la conception avec ce qu'ils disent et pose tes questions seulement sur ce qui manque, est ambigu ou à confirmer :\n${refs.map((f) => `- docs/reference/${f}`).join("\n")}\n\n`
          : "Aucun document de référence : tout part de l'entretien.\n\n") +
        (assets.length ? `Fichiers déjà fournis (assets_utilisateur/) :\n${assets.map((f) => `- assets_utilisateur/${f}`).join("\n")}\n\n` : "") +
        `Commence l'entretien.`,
    );
  }

  async tellConcepteur(requestId: string, content: string) {
    const cid = this.project.conceptionConversationId;
    if (!cid) throw new Error("Pas de concepteur pour ce projet.");
    const c = await this.conversation(cid);
    await c.submit({ type: "input", content, requestId, whenBusy: "followUp" }, ctx);
    this.emitChanged();
  }

  conceptionView() {
    const s = this.project;
    return {
      phase: s.phase,
      conversationId: s.conceptionConversationId,
      sections: sectionStatus(this.m),
      jalons: this.m.tickets.milestones,
      questions: s.questions,
      assets: s.assets,
      problemes: s.phase === "conception" ? conceptionProblems(this.m, s) : [],
      submittedAt: s.submittedAt,
      approvedAt: s.approvedAt,
      rejections: s.rejections,
      architectureTicket: s.architectureTicket,
      cycle: s.cycle ?? 1,
      cycles: this.cyclesView(),
      milestoneCycles: Object.fromEntries(this.m.tickets.milestones.map((x) => [x.id, s.milestoneCycles?.[x.id] ?? 1])),
      lockedMilestones: s.lockedMilestones ?? [],
      references: this.listDir("docs/reference"),
      fichiers: this.listDir("assets_utilisateur"),
    };
  }

  private requirePhase(...ok: Phase[]) {
    if (!ok.includes(this.phase)) throw new Error(`Impossible en phase « ${this.phase} ».`);
  }

  async answerQuestions(answers: Record<string, unknown>) {
    this.requirePhase("conception");
    const q = this.project.questions;
    if (!q) throw new Error("Aucune question en attente.");
    await this.saveProject((s) => (s.questions = null));
    await this.tellConcepteur(`reponses:${q.askedAt}`, answersMessage(q, answers));
  }

  /**
   * Enregistre un fichier envoyé par l'humain ; renvoie son chemin relatif au dépôt.
   * - « asset » : un fichier du jeu (modèle, texture, référence de style…) → assets_utilisateur/, commité tout de suite
   *   (la branche principale reste propre : un fichier non suivi bloquerait les fusions).
   * - « piece » : une pièce jointe de retour (capture de bug, photo pour le pilote) → <données>/pieces/, hors git,
   *   supprimée après 30 jours.
   */
  async saveUpload(name: string, data: Buffer, kind: "asset" | "piece" = "asset"): Promise<string> {
    const safe = basename(name).replace(/[^\w.\- ]+/g, "_").replace(/^\.+/, "") || "fichier";
    const dir = kind === "piece" ? join(this.m.factory.data, "pieces") : join(this.m.root, "assets_utilisateur");
    mkdirSync(dir, { recursive: true });
    let file = safe;
    for (let i = 2; existsSync(join(dir, file)); i++) file = safe.replace(/(\.[^.]*)?$/, `-${i}$1`);
    writeFileSync(join(dir, file), data);
    const rel = relative(this.m.root, join(dir, file));
    if (kind === "asset") await this.mainLock.lock(() => this.git.commitPaths([rel], `assets : ${file} (fourni par l'humain)`));
    this.event(null, "assets", "info", `${kind === "piece" ? "pièce jointe" : "asset"} reçu : ${rel}`);
    return rel;
  }

  /** Les pièces jointes de retour (hors git) sont gardées 30 jours. */
  private cleanPieces() {
    const dir = join(this.m.factory.data, "pieces");
    if (!existsSync(dir)) return;
    const limit = Date.now() - 30 * 24 * 3600 * 1000;
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).mtimeMs < limit) rmSync(p, { force: true });
    }
  }

  async answerAssets(decisions: { id: string; decision: AssetRequest["decision"]; fichiers?: string[]; note?: string | null }[]) {
    this.requirePhase("conception", "validation_conception");
    for (const d of decisions) {
      const a = this.project.assets.find((x) => x.id === d.id);
      if (!a) throw new Error(`Asset inconnu : ${d.id}`);
      if (d.decision === "fichier" && !(d.fichiers ?? a.fichiers).length) throw new Error(`${d.id} : envoie d'abord le fichier.`);
    }
    await this.saveProject((s) => {
      for (const d of decisions) {
        const a = s.assets.find((x) => x.id === d.id)!;
        a.decision = d.decision;
        if (d.fichiers) a.fichiers = d.fichiers;
        if (d.note !== undefined) a.note = d.note;
      }
    });
    const touched = this.project.assets.filter((a) => decisions.some((d) => d.id === a.id));
    if (this.phase === "conception") await this.tellConcepteur(`assets:${Date.now()}`, assetsMessage(touched));
  }

  async conceptionMessage(text: string) {
    this.requirePhase("conception", "validation_conception");
    if (this.phase === "validation_conception") await this.saveProject((s) => (s.phase = "conception"));
    await this.tellConcepteur(`humain:${Date.now()}`, `Message de l'humain : ${text}`);
  }

  async rejectConception(note: string) {
    this.requirePhase("validation_conception");
    if (!note.trim()) throw new Error("Dis ce qui ne va pas (note obligatoire).");
    await this.saveProject((s) => {
      s.phase = "conception";
      s.rejections.push(note.trim());
    });
    this.event(null, "conception", "warn", `conception refusée : ${note}`);
    await this.tellConcepteur(
      `refus:${this.project.rejections.length}`,
      `L'humain refuse la conception : « ${note.trim()} ».\nCorrige les sections concernées (pose des questions si besoin), puis soumets à nouveau.`,
    );
  }

  /**
   * Continuer le jeu : un nouveau cycle de conception à partir de la production. La production en cours continue ;
   * le concepteur reprend l'entretien sur la suite, met à jour la conception et ajoute des jalons. Les jalons déjà
   * commencés ou validés sont figés.
   */
  async continueConception(intent: string) {
    this.requirePhase("production");
    if (!intent.trim()) throw new Error("Dis ce que tu veux pour la suite du jeu (intention obligatoire).");
    const n = this.cycle + 1;
    const now = Date.now();
    const started = new Set(this.tickets.list().filter((t) => t.milestone && !NOT_WORK.includes(t.type)).map((t) => t.milestone as string));
    const locked = this.m.tickets.milestones
      .filter((x) => started.has(x.id) || (this.milestones.get(x.id)?.status ?? "a_venir") !== "a_venir")
      .map((x) => x.id);
    await this.saveProject((s) => {
      s.phase = "conception";
      s.cycle = n;
      s.cycleStartedAt = now;
      s.lockedMilestones = locked;
      s.cycleMilestones = this.m.tickets.milestones.map((x) => x.id);
      s.questions = null;
      s.submittedAt = null;
      s.approvedAt = null;
      s.rounds = 0;
      // Le cycle 1 (création du jeu) est noté la première fois, avec ce qu'on sait de lui.
      const prev = s.cycles?.length ? s.cycles : [{ n: 1, intent: "Création du jeu", startedAt: 0, approvedAt: s.approvedAt, architectureTicket: s.architectureTicket }];
      const map = { ...(s.milestoneCycles ?? {}) };
      for (const x of this.m.tickets.milestones) map[x.id] ??= n - 1;
      s.milestoneCycles = map;
      s.cycles = [...prev, { n, intent: intent.trim(), startedAt: now, approvedAt: null, architectureTicket: null }];
    });
    await this.ensureConcepteur();
    const gates = this.m.tickets.milestones.map((x) => `- ${x.id} ${x.title} : ${this.milestones.get(x.id)?.status ?? "a_venir"}${locked.includes(x.id) ? " (figé)" : ""}`).join("\n");
    const done = this.tickets.list().filter((t) => t.status === "termine" && !NOT_WORK.includes(t.type)).length;
    this.event(null, "conception", "ok", `suite du jeu : cycle de conception ${n} ouvert`);
    await this.tellConcepteur(
      `cycle:${n}`,
      `Le jeu « ${this.m.project.name} » existe et continue : cycle de conception ${n}. La production continue pendant ce temps.\n\n` +
        `Ce que l'humain veut pour la suite : « ${intent.trim()} »\n\n` +
        `État : ${done} tickets terminés. Jalons :\n${gates || "(aucun)"}\n\n` +
        `1. Relis docs/conception/ (00-resume.md d'abord), docs/architecture.md et docs/plan.md : c'est le jeu tel qu'il est prévu ; le code est dans game/.\n` +
        `2. Pose tes questions sur la suite (poser_questions) : ce qui change, ce qui s'ajoute, ce qui est retiré, avec des chiffres. Demande les assets nouveaux s'il en faut (demander_assets).\n` +
        `3. Mets à jour les sections concernées (ecrire_section : réécris la section entière, en gardant ce qui reste vrai).\n` +
        `4. definir_jalons : donne seulement les jalons à venir ; les jalons figés sont gardés tels quels en tête de liste. Nouveaux identifiants à la suite (ex. après M8 : M9, M10).\n` +
        `5. soumettre_conception avec un résumé du jeu complet et de ce que ce cycle change.`,
    );
  }

  /**
   * Les cycles du jeu, pour l'interface : intention, dates, état, jalons, tickets. Le cycle 1 existe toujours (création).
   * Un ticket appartient au cycle de son jalon ; sans jalon, au cycle de son ticket d'architecture, sinon au cycle où il a
   * été créé (dates de début des cycles).
   */
  cyclesView() {
    const s = this.project;
    const cur = s.cycle ?? 1;
    const list = s.cycles?.length
      ? s.cycles
      : [{ n: 1, intent: "Création du jeu", startedAt: 0, approvedAt: s.approvedAt, architectureTicket: s.architectureTicket }];
    const msCycle = (id: string) => s.milestoneCycles?.[id] ?? 1;
    const starts = list.map((c) => ({ n: c.n, at: c.startedAt }));
    const cycleOfTicket = (t: Ticket) => {
      if (t.milestone) return msCycle(t.milestone);
      const arch = list.find((c) => c.architectureTicket === t.id);
      if (arch) return arch.n;
      const created = Date.parse(t.created);
      return [...starts].reverse().find((c) => created >= c.at)?.n ?? 1;
    };
    const all = this.tickets.list();
    return list.map((c) => {
      const milestones = this.m.tickets.milestones.filter((x) => msCycle(x.id) === c.n).map((x) => x.id);
      const tickets = all.filter((t) => cycleOfTicket(t) === c.n);
      const work = tickets.filter((t) => !NOT_WORK.includes(t.type));
      const allValid = milestones.length > 0 && milestones.every((id) => this.milestones.get(id)?.status === "valide");
      // conception | validation_conception | architecture (cycle en cours) ; sinon production, ou termine si tous ses jalons sont validés.
      const etat = c.n === cur && s.phase !== "production" ? s.phase : allValid ? "termine" : "production";
      return {
        n: c.n, intent: c.intent, startedAt: c.startedAt || null, approvedAt: c.approvedAt, architectureTicket: c.architectureTicket ?? null,
        courant: c.n === cur, etat, milestones,
        tickets: tickets.map((t) => t.id),
        progress: { done: work.filter((t) => t.status === "termine").length, total: work.filter((t) => t.status !== "abandonne").length },
      };
    });
  }

  /** Approbation humaine : la conception est commitée, puis le ticket d'architecture est créé (il passe en premier). */
  async approveConception(note: string | null) {
    this.requirePhase("validation_conception");
    await this.mainLock.lock(() =>
      this.git.commitPaths(["docs", "usine.yaml", "assets_utilisateur"], `Conception${this.cycle > 1 ? ` (cycle ${this.cycle})` : ""} approuvée${note ? ` : ${note}` : ""}`),
    );
    const t = this.cycle > 1 ? this.createUpdateArchitecture(note) : this.tickets.create(
      {
        title: "Architecture du jeu : fondations, contrats, plan",
        type: "architecture",
        status: "pret",
        priority: 1,
        milestone: null, // l'architecture précède les jalons : elle ne doit pas compter comme travail de M1
        files: ["game/", "docs/architecture.md", "docs/plan.md", "skills/"],
        thinking: "high",
        assignee: "ouvrier",
        body: renderBody({
          contexte:
            `La conception de « ${this.m.project.name} » est approuvée par l'humain : docs/conception/ (commence par 00-resume.md, puis chaque section et 11-jalons.md). ` +
            `Les fichiers fournis par l'humain sont dans assets_utilisateur/ ; ses documents de référence (parfois du code d'exemple réutilisable) dans docs/reference/. Ce ticket pose les fondations sur lesquelles les ouvriers suivants coderont, ticket par ticket (1 à 4 fichiers chacun).` +
            (note ? `\n\nNote de l'humain à l'approbation : ${note}` : ""),
          contrats:
            "Toi seul peux toucher game/src/core/ et game/project.godot. Après toi, chaque ticket ne touche que ses fichiers : tout ce qui est partagé (types, signaux, constantes, autoloads, actions d'entrée, couches physiques) doit exister à la fin de ce ticket.",
          comportement: [
            "Lis toute la conception et les skills qui concernent les choix techniques (outil skill).",
            "Écris docs/architecture.md : modules (dossier, rôle, dépendances), scènes principales et leur arbre de nœuds, flux de données, signaux du bus Events, autoloads, couches et masques physiques, actions d'entrée, extension choisie pour chaque besoin (Jolt, Terrain3D ou Voxel Tools, LimboAI, Recast, Effekseer…) et pourquoi, conventions de nommage.",
            "Crée les contrats dans game/src/core/ : class_name, enums, Resources de configuration avec les valeurs chiffrées de la conception, signaux dans events.gd, actions d'entrée dans project.godot. Chaque fonction publique typée ; les corps non triviaux peuvent rester des stubs qui renvoient une valeur neutre.",
            "Fais de game/src/main.tscn une scène de démarrage minimale qui instancie le monde du premier jalon (même vide) sans erreur.",
            "Écris les tests GUT des contrats (game/tests/unit/test_*.gd) : types, valeurs de configuration, signaux présents.",
            "Écris docs/plan.md : pour chaque jalon, la liste ordonnée des tickets à venir (titre, type, fichiers, dépendances), contrats d'abord. Le pilote s'en servira pour créer les tickets.",
            "Si un patron revient souvent dans ce jeu (ex. comment ajouter un ennemi), écris un skill de projet dans skills/<nom>.md (en-tête YAML titre, description, fichiers).",
          ],
          contraintes: [
            "Godot 4.8, GDScript typé statiquement, avertissements = erreurs.",
            "Ne code pas le gameplay : seulement ce qui est partagé, plus le squelette qui démarre.",
            "Les chiffres viennent de la conception ; s'il en manque un, choisis et note-le dans docs/architecture.md « (choix de l'architecte) ».",
          ],
          criteres: [
            "tools/check.sh passe (import, scripts, tests, gdlint)",
            "docs/architecture.md et docs/plan.md existent et couvrent tous les jalons",
            "chaque signal, type et action d'entrée cité dans docs/architecture.md existe dans le code",
          ],
          tests: ["game/tests/unit/test_contrats.gd (ou plusieurs fichiers test_*.gd) : les contrats existent et ont les valeurs de la conception"],
          pieces_jointes: ["docs/conception/", "docs/reference/", "assets_utilisateur/"],
        }),
      },
      "usine",
    );
    await this.saveProject((s) => {
      s.phase = "architecture";
      s.approvedAt = Date.now();
      s.architectureTicket = t.id;
      const c = s.cycles?.find((x) => x.n === (s.cycle ?? 1));
      if (c) {
        c.approvedAt = s.approvedAt;
        c.architectureTicket = t.id;
      }
    });
    await this.git.commitTickets(`tickets : ${t.id} architecture`);
    this.event(t.id, "conception", "ok", `conception approuvée : ${t.id} (architecture) lancé en premier`);
  }

  /** Cycle de suite : l'architecte met à jour l'architecture et le plan pour les jalons à venir, sans casser l'existant. */
  private createUpdateArchitecture(note: string | null): Ticket {
    const locked = new Set(this.project.lockedMilestones ?? []);
    const next = this.m.tickets.milestones.filter((x) => !locked.has(x.id));
    return this.tickets.create(
      {
        title: `Architecture, cycle ${this.cycle} : mise à jour pour ${next.map((x) => x.id).join(", ") || "la suite"}`,
        type: "architecture",
        status: "pret",
        priority: 1,
        milestone: null,
        files: ["game/", "docs/architecture.md", "docs/plan.md", "skills/"],
        thinking: "high",
        assignee: "ouvrier",
        body: renderBody({
          contexte:
            `Le jeu « ${this.m.project.name} » continue (cycle de conception ${this.cycle}, approuvé par l'humain). La conception mise à jour est dans docs/conception/ (00-resume.md dit ce que ce cycle change) ; ` +
            `jalons à venir : ${next.map((x) => `${x.id} ${x.title}`).join(" ; ") || "voir 11-jalons.md"}. Le code existant fonctionne et est testé : on l'étend, on ne le réécrit pas.` +
            (note ? `\n\nNote de l'humain à l'approbation : ${note}` : ""),
          contrats:
            "Toi seul peux toucher game/src/core/ et game/project.godot. Ajoute ce qui est partagé pour les jalons à venir (types, signaux, constantes, actions d'entrée, couches) ; ne renomme ni ne supprime un contrat utilisé sans mettre à jour tous ses appelants dans ce ticket.",
          comportement: [
            "Lis docs/conception/00-resume.md, les sections modifiées (git log -- docs/conception) et 11-jalons.md, puis docs/architecture.md et docs/plan.md.",
            "Mets à jour docs/architecture.md : nouveaux modules, scènes, signaux, actions, extensions utilisées, et ce qui change dans l'existant.",
            "Ajoute ou étends les contrats dans game/src/core/ (avec les valeurs chiffrées de la conception), signaux dans events.gd, actions d'entrée dans project.godot.",
            "Écris dans docs/plan.md, pour chaque jalon à venir, la liste ordonnée des tickets (titre, type, fichiers, dépendances), contrats d'abord. Ne réécris pas le plan des jalons figés.",
            "Écris les tests GUT des nouveaux contrats ; les tests existants doivent rester verts.",
          ],
          contraintes: [
            "Godot 4.8, GDScript typé statiquement, avertissements = erreurs.",
            "Ne code pas le gameplay : seulement ce qui est partagé.",
            "Rien de ce qui marche ne doit casser : tools/check.sh complet vert.",
          ],
          criteres: [
            "tools/check.sh passe (import, scripts, tous les tests, gdlint)",
            "docs/architecture.md et docs/plan.md couvrent les jalons à venir",
            "chaque nouveau signal, type et action d'entrée cité dans docs/architecture.md existe dans le code",
          ],
          tests: ["game/tests/unit/test_contrats_*.gd : les nouveaux contrats existent et ont les valeurs de la conception"],
          pieces_jointes: ["docs/conception/", "docs/architecture.md", "docs/plan.md", "assets_utilisateur/"],
        }),
      },
      "usine",
    );
  }

  /** L'architecture fusionnée : la production commence, le pilote planifie le premier jalon. */
  private async checkArchitecture() {
    const id = this.project.architectureTicket;
    const t = id ? this.tickets.get(id) : undefined;
    if (!t || t.status !== "termine") return;
    await this.saveProject((s) => (s.phase = "production"));
    this.kit.skills.reload(); // l'architecte a pu ajouter des skills de projet
    this.needsKickoff = true;
    this.event(null, "usine", "ok", "architecture fusionnée : production, le pilote planifie le premier jalon");
  }

  // ================================================================ répartiteur

  private ticking = false;
  private async tick() {
    if (this.ticking || this.closing) return;
    this.ticking = true;
    try {
      this.model = await probeModels(this.m);
      await this.checkMilestones();
      if (this.phase === "conception" && this.model.ok && !this.conceptionStarted) {
        this.conceptionStarted = true;
        await this.conceptionKickoff();
      }
      if (this.phase === "architecture") await this.checkArchitecture();
      if (this.needsKickoff && this.model.ok && this.phase === "production") {
        // Attend que le modèle réponde : un premier message perdu ne serait jamais renvoyé (requestId).
        this.needsKickoff = false;
        await this.kickoff();
      }
      if (this.settings.paused || !this.model.ok) return;
      // Pas de ticket pendant la conception ; seulement l'architecture tant qu'elle n'est pas fusionnée.
      if ((this.phase === "conception" || this.phase === "validation_conception") && !this.producing) return;
      const active = this.allRuns().filter((r) => r.status === "running");
      let free = this.parallel - active.length;
      if (free <= 0) return;
      const busyFiles = active.flatMap((r) => this.tickets.get(r.ticketId)?.files ?? []);
      const current = this.currentMilestone();
      const order = this.m.tickets.milestones.map((x) => x.id);
      const candidates = this.tickets
        .list()
        .filter((t) => t.status === "pret" && !NOT_WORK.includes(t.type) && !this.activeRunOf(t.id))
        .filter((t) => this.phase !== "architecture" || t.type === "architecture")
        .filter((t) => this.tickets.blockedBy(t).length === 0)
        .filter((t) => !this.m.factory.milestoneGate || !t.milestone || !current || order.indexOf(t.milestone) <= order.indexOf(current))
        .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id, "fr", { numeric: true }));
      for (const t of candidates) {
        if (free <= 0) break;
        if (t.files.some((f) => busyFiles.some((b) => b === f || f.startsWith(b) || b.startsWith(f)))) continue;
        const problems = readinessProblems(this.m, t, this.tickets);
        if (problems.length) {
          this.tickets.update(t.id, { status: "brouillon" }, "usine", `pas prêt : ${problems.join(" ; ")}`);
          void this.tellPilot(`incomplet:${t.id}:${t.updated}`, `${t.id} était « pret » mais l'usine l'a refusé :\n- ${problems.join("\n- ")}\nCorrige-le (modifier_ticket) puis repasse-le « pret ».`);
          continue;
        }
        busyFiles.push(...t.files);
        free--;
        await this.startRun(t);
      }
    } catch (e) {
      this.event(null, "usine", "error", `répartiteur : ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.ticking = false;
      this.emitChanged();
    }
  }

  /** Premier jalon (dans l'ordre de usine.yaml) qui a des tickets et n'est pas validé. */
  currentMilestone(): string | null {
    for (const ms of this.m.tickets.milestones) {
      const has = this.tickets.list().some((t) => t.milestone === ms.id && !NOT_WORK.includes(t.type));
      if (has && this.milestones.get(ms.id)?.status !== "valide") return ms.id;
    }
    return null;
  }

  private async saveMilestone(g: MilestoneGate) {
    this.milestones.set(g.id, g);
    await this.harness.commit(async (tx) => {
      (await tx.doc(Milestones)).items[g.id] = clone(g);
    }, ctx);
  }

  /** Jalon dont tous les tickets de travail sont terminés : test humain (et vérification visuelle par le pilote). */
  private async checkMilestones() {
    if (!this.producing) return;
    for (const ms of this.m.tickets.milestones) {
      const work = this.tickets.list().filter((t) => t.milestone === ms.id && !NOT_WORK.includes(t.type));
      if (!work.length) continue;
      const gate = this.milestones.get(ms.id) ?? { id: ms.id, status: "a_venir", ticketId: null };
      const allDone = work.every((t) => ["termine", "abandonne"].includes(t.status)) && work.some((t) => t.status === "termine");
      if (gate.status === "test_humain" && gate.ticketId) {
        const t = this.tickets.get(gate.ticketId);
        if (t?.status === "termine") {
          await this.saveMilestone({ ...gate, status: "valide" });
          this.event(null, "jalon", "ok", `jalon ${ms.id} validé par l'humain`);
          await this.askPlan(ms.id);
        } else if (t) {
          // La fiche suit le jalon : un correctif livré pendant le test devient un point, et le pilote le couvre.
          this.refreshSheet(ms, gate);
          const { criteres, livres } = sheetItems(ms, this.tickets.list());
          if (!gate.sheet) await this.askSheet(ms.id, t.id, null);
          else {
            const missing = uncovered([...criteres, ...livres], gate.sheet.scenarios).map((x) => x.id);
            if (missing.length) await this.askSheet(ms.id, t.id, missing);
          }
        }
        continue;
      }
      if (gate.status === "valide") continue;
      if (!allDone) {
        if (gate.status !== "en_cours" && work.some((t) => t.status !== "brouillon")) await this.saveMilestone({ ...gate, status: "en_cours" });
        continue;
      }
      if (!this.m.factory.milestoneGate) {
        await this.saveMilestone({ ...gate, status: "valide" });
        await this.askPlan(ms.id);
        continue;
      }
      const t = this.tickets.create(
        {
          title: `Test humain ${ms.id} : ${ms.title}`, type: "test_humain", status: "test_humain", milestone: ms.id, assignee: "humain",
          body: renderSheet(ms, this.tickets.list(), this.validatedBefore(ms.id), undefined),  // ticket pas encore créé : aucun à exclure
        },
        "usine",
      );
      await this.saveMilestone({ ...gate, status: "test_humain", ticketId: t.id });
      this.event(t.id, "jalon", "ok", `jalon ${ms.id} terminé : test humain ${t.id}`);
      await this.askSheet(ms.id, t.id, null);
    }
  }

  /** Jalons validés avant celui-ci (dans l'ordre de usine.yaml) : leurs critères entrent dans la non-régression. */
  private validatedBefore(id: string) {
    const order = this.m.tickets.milestones;
    return order.slice(0, Math.max(0, order.findIndex((x) => x.id === id))).filter((x) => this.milestones.get(x.id)?.status === "valide");
  }

  /** Demande au pilote la fiche de test d'un jalon (ou de la compléter : missing liste ce qui n'a pas de scénario). */
  private async askSheet(msId: string, ticketId: string, missing: string[] | null) {
    const ms = this.m.tickets.milestones.find((x) => x.id === msId)!;
    const { criteres, livres } = sheetItems(ms, this.tickets.list());
    // Appelé à chaque tour de l'ordonnanceur : une demande n'est envoyée qu'une fois (le requestId la rend aussi idempotente).
    const rid = missing ? `fiche:${msId}:${missing.join(",")}` : `fiche:${msId}:outil`;
    if (this.sheetAsked.has(rid)) return;
    this.sheetAsked.add(rid);
    if (missing) {
      return this.tellPilot(
        rid,
        `La fiche de test de ${msId} (${ticketId}) n'est plus complète : ${missing.join(", ")} n'ont pas de scénario (nouveaux tickets livrés). ` +
          `Lis ces tickets, puis réécris la fiche entière avec rediger_fiche_test (garde les scénarios existants, ajoute ceux qui manquent).`,
      );
    }
    return this.tellPilot(
      rid,
      `Le jalon ${msId} (${ms.title}) est terminé. L'humain le validera avec la fiche de test de ${ticketId}, qui doit être exhaustive :\n` +
        `1. Lis les critères de sortie (docs/conception/11-jalons.md) et les ${livres.length} tickets livrés visibles en jeu (lister_tickets jalon=${msId}, lire_ticket).\n` +
        `2. Regarde les captures des scénarios standard (read sur les PNG de .cache/shots/). Si un défaut est visible, crée un correctif du jalon ${msId}.\n` +
        `3. Écris la fiche avec rediger_fiche_test : des scénarios à jouer, chacun avec ses étapes précises (touches, endroit, ordre des gestes), ` +
        `le résultat attendu (ce qu'on voit, valeurs de l'ATH) et les éléments qu'il couvre. Les ${criteres.length} critères (${criteres.map((c) => c.id).join(", ") || "aucun"}) ` +
        `et les ${livres.length} tickets (${livres.map((l) => l.id).join(", ") || "aucun"}) doivent tous être couverts : l'outil refuse sinon et dit ce qui manque.\n` +
        `4. Ajoute au journal de ${ticketId} (commenter_ticket) un résumé du jalon en 5 lignes.\n` +
        `Ne modifie pas le corps de ${ticketId} avec modifier_ticket : l'usine le régénère depuis rediger_fiche_test. Si tu avais déjà écrit des scénarios, reprends-les tels quels dans l'outil.`,
    );
  }

  /** Outil du pilote : vérifie la couverture puis publie la fiche dans le ticket de test du jalon. */
  private async writeMilestoneSheet(jalon: string, scenarios: Scenario[]): Promise<string> {
    const ms = this.m.tickets.milestones.find((x) => x.id === jalon);
    if (!ms) throw new Error(`Jalon inconnu : ${jalon}`);
    const gate = this.milestones.get(jalon);
    if (gate?.status !== "test_humain" || !gate.ticketId) throw new Error(`Le jalon ${jalon} n'attend pas de test humain (statut ${gate?.status ?? "a_venir"}).`);
    const { criteres, livres } = sheetItems(ms, this.tickets.list());
    const clean = scenarios.map((s) => ({ couvre: [...new Set(s.couvre.map((c) => c.trim().toUpperCase()))], etapes: s.etapes.trim(), attendu: s.attendu.trim() }));
    const problems = sheetProblems([...criteres, ...livres], clean);
    if (problems.length) throw new Error(`Fiche refusée, rien n'est publié :\n- ${problems.join("\n- ")}`);
    const next = { ...gate, sheet: { scenarios: clean, at: new Date().toISOString() } };
    await this.saveMilestone(next);
    this.refreshSheet(ms, next);
    this.event(gate.ticketId, "jalon", "ok", `fiche de test ${jalon} : ${clean.length} scénarios, ${criteres.length} critères, ${livres.length} tickets`);
    return `Fiche publiée dans ${gate.ticketId} : ${clean.length} scénarios couvrant ${criteres.length} critères et ${livres.length} tickets livrés.`;
  }

  /** Réécrit la fiche du ticket de test si son contenu a changé (nouveau ticket livré, scénarios réécrits). */
  private refreshSheet(ms: MilestoneDef, gate: MilestoneGate) {
    const t = gate.ticketId ? this.tickets.get(gate.ticketId) : undefined;
    if (!t || t.status === "termine") return;
    const body = replaceSheet(t.body, renderSheet(ms, this.tickets.list(), this.validatedBefore(ms.id), gate.sheet, t.id));
    if (body !== t.body) this.tickets.update(t.id, { body }, "usine");
  }

  /** Validation d'un jalon : les validations humaines qu'il englobe passent avec lui. */
  private async validateFolded(t: Ticket) {
    const gate = t.milestone ? this.milestones.get(t.milestone) : undefined;
    if (!gate || gate.ticketId !== t.id) return;
    for (const x of pendingHumanChecks(gate.id, this.tickets.list(), t.id)) {
      await this.action(x.id, "valider", `validé avec le jalon ${gate.id} (${t.id})`);
    }
  }

  /** État de la validation d'un jalon pour l'interface : ticket de test, fiche, ce qui bloque le bouton. */
  milestoneValidation(id: string) {
    const gate = this.milestones.get(id);
    if (gate?.status !== "test_humain" || !gate.ticketId) return null;
    const t = this.tickets.get(gate.ticketId);
    let blocker: string | null = null;
    try { if (t) this.checkMilestoneValidation(t); } catch (e) { blocker = e instanceof Error ? e.message : String(e); }
    const ms = this.m.tickets.milestones.find((x) => x.id === id)!;
    const { criteres, livres } = sheetItems(ms, this.tickets.list());
    return {
      ticketId: gate.ticketId,
      sheet: gate.sheet ? { scenarios: gate.sheet.scenarios.length, at: gate.sheet.at } : null,
      criteres: criteres.length,
      livres: livres.length,
      missing: gate.sheet ? uncovered([...criteres, ...livres], gate.sheet.scenarios).map((x) => x.id) : null,
      folded: pendingHumanChecks(id, this.tickets.list(), gate.ticketId).map((x) => x.id),
      canValidate: !blocker,
      blocker,
    };
  }

  /** Bouton « Valider le jalon » (arbre, ticket) : valide le ticket de test du jalon. */
  async validateMilestone(id: string, note?: string) {
    const gate = this.milestones.get(id);
    if (gate?.status !== "test_humain" || !gate.ticketId) throw new Error(`Le jalon ${id} n'attend pas de validation (statut ${gate?.status ?? "a_venir"}).`);
    await this.action(gate.ticketId, "valider", note ?? `jalon ${id} validé`);
    return this.milestones.get(id);
  }

  /** Un jalon ne passe que sur une fiche complète, et sans travail en cours dans le jalon. */
  private checkMilestoneValidation(t: Ticket) {
    const gate = t.milestone ? this.milestones.get(t.milestone) : undefined;
    if (!gate || gate.ticketId !== t.id) return;
    const ms = this.m.tickets.milestones.find((x) => x.id === gate.id)!;
    const open = this.tickets.list().filter((x) => x.milestone === ms.id && !NOT_WORK.includes(x.type) && !["termine", "abandonne", "brouillon"].includes(x.status));
    if (open.length) throw new Error(`Jalon ${ms.id} : ${open.length} ticket(s) encore en cours (${open.map((x) => x.id).join(", ")}). Valide quand ils sont livrés et couverts par la fiche.`);
    if (!gate.sheet) throw new Error(`Jalon ${ms.id} : la fiche de test n'est pas encore rédigée par le pilote.`);
    const { criteres, livres } = sheetItems(ms, this.tickets.list());
    const missing = uncovered([...criteres, ...livres], gate.sheet.scenarios);
    if (missing.length) throw new Error(`Jalon ${ms.id} : la fiche ne couvre pas encore ${missing.map((x) => x.id).join(", ")}.`);
  }

  /** Après la validation d'un jalon : le pilote planifie le suivant (une seule fois par jalon). */
  private async askPlan(validated: string) {
    const order = this.m.tickets.milestones;
    const i = order.findIndex((x) => x.id === validated);
    const next = order[i + 1];
    if (!next) return this.event(null, "jalon", "ok", "dernier jalon validé : le plan est terminé");
    await this.tellPilot(
      `planifier:${next.id}`,
      `Le jalon ${validated} est validé par l'humain. Planifie maintenant le jalon ${next.id} (${next.title}) :\n` +
        `1. Relis sa section dans docs/conception/11-jalons.md, docs/architecture.md et les sections de conception concernées.\n` +
        `2. Lis les tickets existants de ${next.id} (lister_tickets jalon=${next.id}) : complète-les, ne crée pas de doublon.\n` +
        `3. Crée les tickets manquants, contrats d'abord, avec leurs dépendances. Termine par la liste des tickets prêts.`,
    );
  }

  /** Au premier démarrage : le pilote prend connaissance du projet et complète le jalon courant. */
  private async kickoff() {
    if (this.cycle > 1) return this.cycleKickoff();
    const current = this.currentMilestone() ?? this.m.tickets.milestones[0]?.id;
    await this.tellPilot(
      "demarrage",
      `La conception est approuvée et l'architecture est fusionnée : la production commence. Jalon courant : ${current}.\n` +
        `1. Lis docs/conception/00-resume.md, docs/architecture.md, docs/plan.md (s'il existe) puis la section ${current} de docs/conception/11-jalons.md.\n` +
        `2. lister_tickets : des tickets existent peut-être déjà. Relis les « brouillon » et les « pret » du jalon ${current}.\n` +
        `3. Complète le jalon : crée seulement les tickets manquants (contrats d'abord), corrige les brouillons, passe « pret » ce qui est autonome.\n` +
        `Ne touche pas aux tickets déjà « pret » qui sont corrects. Termine par un résumé en 10 lignes maximum.`,
    );
  }

  /** Après l'architecture d'un cycle de suite : le pilote planifie le premier jalon à venir (une fois par cycle). */
  private async cycleKickoff() {
    const locked = new Set(this.project.lockedMilestones ?? []);
    const next = this.m.tickets.milestones.find((x) => !locked.has(x.id) && this.milestones.get(x.id)?.status !== "valide");
    const intent = this.project.cycles?.find((c) => c.n === this.cycle)?.intent ?? "";
    await this.tellPilot(
      `demarrage:cycle${this.cycle}`,
      `Le jeu continue : la conception du cycle ${this.cycle} est approuvée et l'architecture mise à jour est fusionnée.${intent ? ` Intention de l'humain : « ${intent} ».` : ""}\n` +
        `1. Lis docs/conception/00-resume.md (ce que ce cycle change), les sections modifiées, docs/architecture.md et docs/plan.md.\n` +
        `2. Finis d'abord ce qui reste des jalons en cours (ne les replanifie pas).\n` +
        (next ? `3. Planifie le jalon ${next.id} (${next.title}) : tickets manquants, contrats d'abord, avec dépendances ; ils démarreront quand les jalons précédents seront validés.\n` : "") +
        `Termine par un résumé en 10 lignes maximum.`,
    );
  }

  // ================================================================ un run

  async startRun(t: Ticket) {
    const attempt = t.attempts + 1;
    const id = `${t.id}#${attempt}`;
    const previous = this.runsOf(t.id).find((r) => r.status !== "running");
    const rm = this.m.models.roles.ouvrier;
    const r: Run = {
      id, ticketId: t.id, attempt, phase: "preparation", status: "running", startedAt: Date.now(), endedAt: null,
      phaseTimes: { preparation: Date.now() }, base: "", branch: `t/${t.id}`, worktree: this.git.worktreeDir(t.id),
      worker: { conversationId: null, model: rm.model, thinking: t.thinking ?? rm.thinking }, workerOutcome: null, gates: [],
      scope: null, reviews: [], captures: [], error: null, feedback: previous?.status === "ko" ? previous.feedback : null,
      tokens: { input: 0, output: 0 }, stopRequested: false,
    };
    this.tickets.update(t.id, { status: "en_cours", attempts: attempt, assignee: "ouvrier" }, "usine", `tentative ${attempt}/${this.m.factory.maxAttempts}`);
    await this.saveRun(r);
    this.event(t.id, "run", "info", `${t.id} lancé (tentative ${attempt}) : ${t.title}`);
    void this.drive(id);
  }

  async stop(ticketId: string) {
    const r = this.activeRunOf(ticketId);
    if (!r) return;
    r.stopRequested = true;
    await this.saveRun(r);
    for (const cid of [r.worker.conversationId, ...r.reviews.map((x) => x.conversationId)])
      if (cid) await (await this.conversation(cid)).abort(ctx).catch(() => {});
  }

  /** Fait avancer un run de phase en phase. Rejouable : chaque phase est idempotente. */
  private async drive(runId: string) {
    if (this.driving.has(runId)) return;
    this.driving.add(runId);
    try {
      for (;;) {
        const r = this.runs.get(runId)!;
        if (r.status !== "running" || this.closing) return;
        if (this.settings.paused) {
          // Suspendu à sa phase : repris par setPaused(false), ou au démarrage si l'usine n'est plus en pause.
          if (!r.paused) { r.paused = true; await this.saveRun(r); }
          return;
        }
        if (r.stopRequested) return await this.finish(r, "aborted", "arrêté par l'humain");
        const t = this.tickets.get(r.ticketId);
        if (!t) return await this.finish(r, "aborted", "ticket supprimé");
        switch (r.phase) {
          case "preparation": await this.phasePrepare(r, t); break;
          case "travail": await this.phaseWork(r, t); break;
          case "controles": await this.phaseGates(r, t); break;
          case "relecture": await this.phaseReview(r, t); break;
          case "integration": await this.phaseIntegrate(r, t); break;
          default: return;
        }
      }
    } catch (e) {
      const r = this.runs.get(runId)!;
      const msg = e instanceof Error ? e.message : String(e);
      // À l'arrêt, le run reste « running » à sa phase : il reprendra au prochain démarrage.
      if (!this.closing) {
        this.event(r.ticketId, "run", "error", `erreur de l'usine (${r.phase}) : ${msg}`);
        await this.factoryError(r, `Erreur de l'usine pendant « ${r.phase} » : ${msg}`);
      }
    } finally {
      this.driving.delete(runId);
      this.emitChanged();
    }
  }

  private async phasePrepare(r: Run, t: Ticket) {
    r.base ||= await this.git.head();
    // Première tentative : on repart de la base. Tentatives suivantes : on garde le travail déjà fait sur la branche.
    r.worktree = await this.git.prepareWorktree(t.id, r.base, r.attempt === 1 || !r.feedback);
    if (r.attempt > 1 && r.feedback) r.base = (await run(`git merge-base HEAD ${await this.git.branch()}`, { cwd: r.worktree })).out.trim() || r.base;
    await this.setPhase(r, "travail");
  }

  private ticketForAgent(t: Ticket) {
    const body = t.body.replace(/\n## Journal\s*\n[\s\S]*$/, "").trim();
    return `# ${t.id} : ${t.title}\nType : ${t.type}${t.milestone ? ` · Jalon : ${t.milestone}` : ""}\n\n## Fichiers autorisés\n${t.files.map((f) => `- \`${f}\``).join("\n")}\n\n${body}`;
  }

  /** Skills de la spécialité et ceux qui correspondent aux fichiers ou au texte du ticket : les plus utiles en entier. */
  private skillsBrief(t: Ticket): string {
    const base = this.m.agents.specialites[t.type]?.skills ?? [];
    const ids = this.kit.skills.forTicket(base, t.files, `${t.title}\n${t.body}`);
    if (!ids.length) return "";
    const full = ids.slice(0, 3);
    const rest = ids.slice(3);
    return (
      `\n## Skills pour ce ticket (vérifiés pour Godot 4.8 et les extensions installées : ils priment sur ta mémoire)\n${this.kit.skills.render(full)}\n` +
      (rest.length ? `\nÀ charger aussi avec l'outil skill si utile : ${rest.join(", ")}.\n` : "")
    );
  }

  private async phaseWork(r: Run, t: Ticket) {
    if (!r.worker.conversationId)
      await this.newConversation({
        role: "ouvrier", title: `Ouvrier ${r.id}`, ticketId: t.id, cwd: r.worktree, thinking: t.thinking, spec: { type: t.type },
        attach: (cid) => (r.worker.conversationId = cid),
      });
    await this.saveRun(r);
    const brief =
      `Tentative ${r.attempt}/${this.m.factory.maxAttempts}. Ton dossier de travail est le worktree ${r.worktree} (chemins relatifs à ce dossier).\n` +
      (r.feedback
        ? `\n## Retour de la tentative précédente — corrige SEULEMENT ceci\nLa branche contient déjà le travail précédent : ne repars pas de zéro.\n${r.feedback}\n`
        : "") +
      `\n${this.ticketForAgent(t)}\n${this.skillsBrief(t)}\nTu as terminé quand run_check passe. Termine par l'outil rapport.`;
    const n = r.resumes ?? 0;
    this.event(t.id, "ouvrier", "info", n ? `ouvrier : reprise (conversation ${r.worker.conversationId})` : `ouvrier au travail (conversation ${r.worker.conversationId})`);
    r.workerOutcome = n
      ? await this.ask(
          r.worker.conversationId!,
          "Ton tour précédent a été interrompu. Tes fichiers sont intacts. Reprends exactement où tu en étais, puis termine comme prévu (run_check, puis rapport).",
          `run:${r.id}:travail:reprise${n}`,
          this.m.factory.workerTimeoutMin * 60_000,
        )
      : await this.ask(r.worker.conversationId!, brief, `run:${r.id}:travail`, this.m.factory.workerTimeoutMin * 60_000);
    // Panne du moteur du modèle (RAM critique, GPU perdu, crash) : l'ouvrier n'a rien pu faire, ce n'est pas sa faute.
    // On attend que le moteur revienne puis on redemande dans la même conversation, sans consommer de tentative.
    while (!r.stopRequested && !this.settings.paused && r.workerOutcome?.startsWith("unanswered") && (r.engineRetries ?? 0) < MAX_ENGINE_RETRIES) {
      const k = (r.engineRetries ?? 0) + 1;
      r.engineRetries = k;
      await this.saveRun(r);
      const waitS = Math.min(60 * k, 300);
      this.event(t.id, "ouvrier", "warn", `moteur du modèle en panne (${r.workerOutcome}) : nouvel essai ${k}/${MAX_ENGINE_RETRIES} dans ${waitS} s, sans compter de tentative`);
      for (let i = 0; i < waitS && !r.stopRequested && !this.settings.paused; i++) await new Promise((res) => setTimeout(res, 1000));
      if (r.stopRequested || this.settings.paused) break;
      r.workerOutcome = await this.ask(
        r.worker.conversationId!,
        "Le moteur du modèle était tombé : ton tour a été interrompu avant d'aboutir. Tes fichiers sont intacts. Reprends le travail du ticket, puis termine (run_check, puis rapport).",
        `run:${r.id}:travail:moteur${k}`,
        this.m.factory.workerTimeoutMin * 60_000,
      );
    }
    if (r.stopRequested) return;
    if (r.workerOutcome?.startsWith("unanswered") && !this.settings.paused)
      return this.factoryError(r, `Le moteur du modèle n'a pas répondu après ${MAX_ENGINE_RETRIES} relances (${r.workerOutcome}) — vérifie la RAM/le GPU, puis « Relancer ».`);
    if (this.settings.paused && r.workerOutcome?.startsWith("unanswered")) {
      // Interrompu par la pause : on reste en phase « travail », la reprise continuera la même conversation.
      r.resumes = Math.max(r.resumes ?? 0, n + 1);
      await this.saveRun(r);
      return;
    }
    await this.git.commitWork(r.worktree, `${t.id} : travail de l'ouvrier, tentative ${r.attempt} (non relu)`);
    const report = this.reports.get(r.worker.conversationId!);
    if (r.workerOutcome === "timeout") {
      this.event(t.id, "ouvrier", "warn", `délai de ${this.m.factory.workerTimeoutMin} min dépassé`);
    } else if (report?.bloque) {
      return this.fail(r, `L'ouvrier s'est déclaré bloqué : ${report.bloque}`, `L'ouvrier précédent était bloqué :\n${report.bloque}`);
    }
    await this.setPhase(r, "controles");
  }

  private async phaseGates(r: Run, t: Ticket) {
    this.tickets.update(t.id, { status: "verification" }, "usine");
    const changed = (await this.git.changedFiles(r.worktree, r.base)).filter((f) => !f.startsWith(".cache/") && !f.startsWith(".usine/"));
    const allowed = t.files.flatMap((f) => [f, `${f}.uid`, `${f}.import`]);
    const outOfScope = this.git.outOfScope(changed, allowed, t.type);
    r.scope = { changed, outOfScope };
    r.gates = [];
    if (changed.length === 0) return this.fail(r, "Aucun fichier modifié.", "Ta tentative précédente n'a modifié aucun fichier. Implémente le ticket.");
    if (outOfScope.length)
      return this.fail(
        r,
        `Hors périmètre : ${outOfScope.join(", ")}`,
        `Fichiers modifiés hors de « Fichiers autorisés » (annule ces changements, ils sont interdits) :\n${outOfScope.map((f) => `- ${f}`).join("\n")}`,
      );
    const logDir = join(this.m.factory.data, "logs", r.id.replace("#", "-"));
    for (const g of this.m.gates) {
      if (g.when === "captures" && t.captures.length === 0) continue;
      const shotsDir = g.produces ? resolve(r.worktree, fill(g.produces, { ticket: t.id })) : null;
      const cmd = fill(g.run, { captures: t.captures.map((c) => JSON.stringify(c)).join(" "), ticket: t.id, out: JSON.stringify(shotsDir ?? "") });
      const logPath = join(logDir, `${g.id}.log`);
      this.event(t.id, "controle", "info", `contrôle ${g.id}…`);
      const res = await run(cmd, { cwd: r.worktree, timeoutMs: g.timeout_s * 1000, logFile: logPath });
      r.gates.push({ name: g.id, ok: res.code === 0, durationMs: res.durationMs, excerpt: tail(res.out, 40), logPath });
      if (shotsDir && existsSync(shotsDir)) r.captures = readdirSync(shotsDir).filter((f) => f.endsWith(".png")).map((f) => join(shotsDir, f));
      await this.saveRun(r);
      if (res.code !== 0)
        return this.fail(
          r,
          `Contrôle « ${g.label} » en échec${res.timedOut ? " (délai dépassé)" : ""}.`,
          `Le contrôle « ${g.label} » (${g.run}) échoue${res.timedOut ? " : délai dépassé, cherche une boucle infinie" : ""}. Sortie :\n\`\`\`\n${tail(res.out, 50)}\n\`\`\``,
        );
      this.event(t.id, "controle", "ok", `contrôle ${g.id} OK (${minutes(res.durationMs)})`);
    }
    await this.setPhase(r, "relecture");
  }

  private reviewersFor(t: Ticket): ReviewerDef[] {
    return this.m.agents.relecteurs.filter(
      (rv) =>
        (!rv.types || rv.types.includes(t.type)) &&
        (!rv.labels || rv.labels.some((l) => t.labels.includes(l))) &&
        (rv.when !== "captures" || t.captures.length > 0),
    );
  }

  private async phaseReview(r: Run, t: Ticket) {
    this.tickets.update(t.id, { status: "revue" }, "usine");
    const reviewers = this.reviewersFor(t);
    if (!reviewers.length) return this.setPhase(r, "integration");
    const diff = await this.git.diff(r.worktree, r.base);
    const report = r.worker.conversationId ? this.reports.get(r.worker.conversationId) : undefined;
    const material =
      `${this.ticketForAgent(t)}\n\n## Résultat des contrôles automatiques\n${r.gates.map((g) => `- ${g.name} : ${g.ok ? "OK" : "KO"}`).join("\n")}\n` +
      `\n## Rapport de l'ouvrier\n${report ? `${report.fait}\nHypothèses : ${report.hypotheses.join(" ; ") || "aucune"}\nIncertain : ${report.incertain.join(" ; ") || "rien"}` : "(pas de rapport)"}\n` +
      (r.captures.length ? `\n## Captures (ouvre-les avec read)\n${r.captures.map((c) => `- ${c}`).join("\n")}\n` : "") +
      `\n## Diff (base ${r.base.slice(0, 8)})\n\`\`\`diff\n${diff.length > 80_000 ? `${diff.slice(0, 80_000)}\n… (tronqué : lis les fichiers dans le worktree)` : diff}\n\`\`\`\n` +
      `\nLe worktree est ton dossier de travail (lecture seule). Termine par l'outil verdict.`;

    await Promise.all(
      reviewers.map(async (rv) => {
        let rr = r.reviews.find((x) => x.reviewer === rv.id);
        if (rr?.status === "done") return;
        if (!rr) {
          rr = { reviewer: rv.id, label: rv.label, conversationId: null, status: "running", verdict: null, points: [], summary: null };
          r.reviews.push(rr);
        }
        const res = rr;
        if (!res.conversationId)
          await this.newConversation({
            role: "relecteur", title: `${rv.label} ${r.id}`, ticketId: t.id, cwd: r.worktree, spec: { reviewer: rv, type: t.type },
            attach: (cid) => (res.conversationId = cid),
          });
        await this.saveRun(r);
        const timeout = this.m.factory.reviewerTimeoutMin * 60_000;
        await this.ask(res.conversationId!, material, `run:${r.id}:relecture:${rv.id}`, timeout);
        if (res.status === "running" && this.settings.paused) {
          // Interrompue par la pause : cette relecture sera refaite à neuf à la reprise.
          r.reviews = r.reviews.filter((x) => x !== res);
          await this.saveRun(r);
          return;
        }
        if (res.status === "running" && !r.stopRequested)
          await this.ask(res.conversationId!, "Tu n'as pas appelé l'outil verdict. Appelle-le maintenant.", `run:${r.id}:relecture:${rv.id}:relance`, timeout);
        if (res.status === "running") {
          res.status = "failed";
          res.summary = "aucun verdict rendu";
        }
        await this.saveRun(r);
        this.event(t.id, "relecture", res.verdict === "correction" ? "warn" : res.status === "failed" ? "warn" : "ok", `${rv.label} : ${res.verdict ?? res.status}${res.summary ? ` — ${res.summary}` : ""}`);
      }),
    );
    if (r.stopRequested || this.settings.paused) return;
    const blocking = r.reviews.flatMap((x) =>
      x.points.filter((p) => !p.ok && (p.bloquant || this.m.agents.reviewPolicy === "unanime")).map((p) => ({ ...p, by: x.label })),
    );
    const failed = r.reviews.filter((x) => x.status === "failed");
    if (failed.length === r.reviews.length) return this.fail(r, "Aucun relecteur n'a rendu de verdict.", null, true);
    if (blocking.length)
      return this.fail(
        r,
        `Relecture : ${blocking.length} point(s) bloquant(s).`,
        blocking.map((p, i) => `- Défaut ${i + 1} (${p.by}) : ${p.texte}${p.fichier ? `\n  Où : ${p.fichier}` : ""}`).join("\n"),
      );
    await this.setPhase(r, "integration");
  }

  private async phaseIntegrate(r: Run, t: Ticket) {
    if (!this.m.factory.autoMerge) {
      this.tickets.update(t.id, { status: "test_humain", assignee: "humain" }, "usine", "contrôles et relectures verts : fusion manuelle demandée");
      return this.finish(r, "ok", null, false);
    }
    await this.mainLock.lock(async () => {
      let dirty = await this.git.dirtyOutsideTickets();
      // Filet : un fichier fourni par l'humain resté hors git (ancienne version, copie à la main) est commité, pas bloquant.
      const assets = dirty.filter((f) => f.startsWith("assets_utilisateur/"));
      if (assets.length) {
        await this.git.commitPaths(assets, `assets : ${assets.length} fichier(s) fourni(s) par l'humain`);
        this.event(t.id, "assets", "info", `commités avant la fusion : ${assets.join(", ")}`);
        dirty = await this.git.dirtyOutsideTickets();
      }
      if (dirty.length) throw new Error(`la branche principale a des changements non commités (${dirty.slice(0, 5).join(", ")}) : commite-les ou annule-les, puis relance le ticket`);
      const before = await this.git.head(r.worktree);
      const merge = await this.git.mergeMainInto(r.worktree);
      if (!merge.ok) return void (await this.fail(r, `Conflit avec la branche principale : ${merge.conflict}`, `Conflit de fusion avec la branche principale sur : ${merge.conflict}. Reprends ces fichiers à partir de leur version actuelle.`, false, true));
      if ((await this.git.head(r.worktree)) !== before) {
        const check = this.m.gates.find((g) => g.id === "check");
        if (check) {
          const res = await run(check.run, { cwd: r.worktree, timeoutMs: check.timeout_s * 1000, logFile: join(this.m.factory.data, "logs", r.id.replace("#", "-"), "check-apres-fusion.log") });
          r.gates.push({ name: "check après fusion", ok: res.code === 0, durationMs: res.durationMs, excerpt: tail(res.out, 40), logPath: "" });
          if (res.code !== 0) return void (await this.fail(r, "La vérification échoue une fois la branche principale fusionnée.", `Après fusion de la branche principale, la vérification échoue :\n\`\`\`\n${tail(res.out, 50)}\n\`\`\``));
        }
      }
      this.tickets.update(t.id, { status: "termine", assignee: null }, "usine", `fusionné (${r.id})`);
      await this.git.commitTickets(`tickets : ${t.id} terminé`);
      await this.git.integrate(t.id, t.title);
      await this.git.removeWorktree(t.id, true);
      await this.refreshMainImport();
      await this.finish(r, "ok", null);
      this.event(t.id, "fusion", "ok", `${t.id} fusionné en ${minutes(Date.now() - r.startedAt)} (tentative ${r.attempt})`);
    });
  }

  /**
   * Après une fusion : réimport Godot de la branche principale. Sans lui, game/.godot (ignoré par git) garde l'index des
   * classes globales d'avant, et le jeu lancé par l'humain ne connaît pas les class_name ajoutées ; les worktrees, qui
   * copient ce dossier, partent aussi d'un index à jour. Un échec n'est qu'un avertissement.
   */
  private async refreshMainImport() {
    if (!this.m.toolpacks.godot) return;
    const godot = this.m.toolpacks.godot;
    const res = await run(`timeout 600 ${JSON.stringify(resolve(this.m.root, godot.godot))} --headless --path ${JSON.stringify(godot.project)} --import`, {
      cwd: this.m.root, timeoutMs: 660_000, logFile: join(this.m.factory.data, "logs", "import-main.log"),
    });
    if (res.code !== 0) this.event(null, "usine", "warn", `réimport de la branche principale en échec (${join(this.m.factory.data, "logs", "import-main.log")})`);
  }

  // ================================================================ issues

  private async finish(r: Run, status: Run["status"], error: string | null, final = true) {
    r.status = status;
    r.error = error;
    r.endedAt = Date.now();
    r.phase = status === "ok" ? "fini" : "echec";
    r.tokens = await this.tokensOf(r);
    await this.saveRun(r);
    if (status === "aborted") {
      const t = this.tickets.get(r.ticketId);
      if (t && FACTORY_STATUSES.includes(t.status)) this.tickets.update(t.id, { status: "bloque", assignee: "humain" }, "usine", error ?? "arrêté");
      this.event(r.ticketId, "run", "warn", `${r.id} arrêté : ${error}`);
    }
    void final;
  }

  /**
   * Échec d'une tentative : retour d'information précis pour la suivante, ou blocage après le maximum.
   * `noCharge` : la faute n'est pas celle de l'ouvrier (relecteurs muets) — la tentative ne compte pas.
   */
  /**
   * Une erreur de l'usine (git, disque, outil) n'est pas la faute de l'ouvrier : pas de tentative décomptée, et le ticket
   * passe « bloque » pour l'humain (le relancer après correction), sans boucler ni déranger le pilote.
   */
  private async factoryError(r: Run, error: string) {
    const failedPhase = r.phase;
    r.feedback = null;
    r.resumePhase = failedPhase !== "fini" && failedPhase !== "echec" ? failedPhase : null;
    await this.finish(r, "ko", error);
    const t = this.tickets.get(r.ticketId);
    if (!t) return;
    this.tickets.update(t.id, { status: "bloque", assignee: "humain", attempts: Math.max(0, t.attempts - 1) }, "usine", `${error} — corrige puis « Relancer ».`);
  }

  private async fail(r: Run, error: string, feedback: string | null, noCharge = false, keepWorktree = true) {
    r.feedback = feedback;
    r.resumePhase = null;
    await this.finish(r, "ko", error);
    const t = this.tickets.get(r.ticketId);
    if (!t) return;
    if (noCharge) this.tickets.update(t.id, { attempts: Math.max(0, t.attempts - 1) }, "usine");
    const attempts = this.tickets.require(t.id).attempts;
    if (attempts >= this.m.factory.maxAttempts && !this.producing) {
      this.tickets.update(t.id, { status: "bloque", assignee: "humain" }, "usine", `échec après ${attempts} tentatives : ${error} — corrige ou précise le ticket, puis « Relancer ».`);
      this.event(t.id, "run", "error", `${t.id} bloqué après ${attempts} tentatives : ${error}`);
    } else if (attempts >= this.m.factory.maxAttempts) {
      this.tickets.update(t.id, { status: "bloque", assignee: "pilote" }, "usine", `échec après ${attempts} tentatives : ${error}`);
      this.event(t.id, "run", "error", `${t.id} bloqué après ${attempts} tentatives : ${error}`);
      await this.tellPilot(
        `bloque:${t.id}:${attempts}`,
        `${t.id} « ${t.title} » a échoué ${attempts} fois. Dernière erreur : ${error}\n${feedback ? `Détail :\n${feedback}\n` : ""}` +
          `Replanifie : découpe-le en tickets plus petits (contrat d'abord, exemples chiffrés), ou précise le ticket et repasse-le « pret » ` +
          `(remets aussi ses tentatives à zéro en le recréant si nécessaire), ou demander_humain si c'est un problème de design.`,
      );
    } else {
      this.tickets.update(t.id, { status: "pret" }, "usine", `tentative ${attempts} en échec : ${error}`);
      this.event(t.id, "run", "warn", `${r.id} en échec : ${error}`);
    }
    void keepWorktree;
  }

  private async recordReport(cid: number, report: WorkerReport) {
    this.reports.set(cid, report);
    const r = this.runOfConversation(cid);
    if (!r) return;
    const dir = join(this.m.factory.data, "reports");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, `${r.id.replace("#", "-")}.md`),
      `# Rapport ${r.id}\n\n${report.fait}\n\n## Hypothèses\n${report.hypotheses.map((h) => `- ${h}`).join("\n") || "- aucune"}\n\n## Incertain\n${report.incertain.map((h) => `- ${h}`).join("\n") || "- rien"}\n${report.bloque ? `\n## Bloqué\n${report.bloque}\n` : ""}`,
    );
    this.tickets.appendJournal(r.ticketId, "ouvrier", `rapport : ${report.fait}`);
    this.event(r.ticketId, "ouvrier", report.bloque ? "warn" : "info", `rapport de l'ouvrier${report.bloque ? " (bloqué)" : ""}`);
  }

  private async recordVerdict(cid: number, v: Verdict) {
    const r = this.runOfConversation(cid);
    const rr = r?.reviews.find((x) => x.conversationId === cid);
    if (!r || !rr) return;
    Object.assign(rr, { status: "done", verdict: v.verdict, points: v.points, summary: v.resume } satisfies Partial<ReviewResult>);
    await this.saveRun(r);
  }

  /** Somme des jetons des conversations d'un run. */
  async tokensOf(r: Run) {
    const total = { input: 0, output: 0 };
    for (const cid of [r.worker.conversationId, ...r.reviews.map((x) => x.conversationId)]) {
      if (!cid) continue;
      const u = await this.usage(cid);
      total.input += u.input;
      total.output += u.output;
    }
    return total;
  }

  async usage(cid: number): Promise<{ input: number; output: number }> {
    try {
      const w = await (await this.conversation(cid)).watch(ctx, { min: 1, max: 2 });
      try {
        return sumUsage((w.value.docs as Record<string, unknown>)["pi.usage"]);
      } finally {
        await w.stop();
      }
    } catch {
      return { input: 0, output: 0 };
    }
  }

  private canResumeRun(t: Ticket, r: Run): boolean {
    if (t.status !== "bloque" || r.status !== "ko") return false;
    if (!r.resumePhase || r.resumePhase === "preparation" || r.resumePhase === "fini" || r.resumePhase === "echec") return false;
    const wtRoot = resolve(this.m.factory.worktrees) + "/";
    return !!r.worktree && resolve(r.worktree).startsWith(wtRoot) && existsSync(r.worktree);
  }

  /** Reprend un run interrompu par une erreur de l'usine à la phase exacte où il a échoué, sans refaire le travail déjà validé. */
  private async resumeRun(t: Ticket, r: Run, note: string | null) {
    const phase = r.resumePhase!;
    r.resumePhase = null;
    r.status = "running";
    r.phase = phase;
    r.endedAt = null;
    r.error = null;
    r.stopRequested = false;
    r.paused = false;
    r.phaseTimes[phase] = Date.now();
    if (phase === "travail") {
      r.engineRetries = 0;
      r.workerOutcome = null;
      if (r.worker.conversationId) r.resumes = (r.resumes ?? 0) + 1;
    } else if (phase === "relecture") {
      r.reviews = r.reviews.filter((x) => x.status === "done");
    }
    const status = phase === "travail" ? "en_cours" : phase === "controles" ? "verification" : "revue";
    this.tickets.update(
      t.id,
      { status, assignee: "ouvrier", attempts: Math.max(t.attempts, r.attempt) },
      "humain",
      note ?? `repris à l'étape « ${phase} »`,
    );
    await this.saveRun(r);
    this.event(t.id, "run", "info", `${r.id} repris à l'étape « ${phase} »`);
    void this.drive(r.id);
  }

  // ================================================================ snapshots & rollback

  async listSnapshots(): Promise<{ head: string; branch: string; dirty: string[]; snapshots: SnapshotInfo[] }> {
    const [head, branch, dirty, snapshots] = await Promise.all([
      this.git.head(),
      this.git.branch(),
      this.git.dirtyOutsideTickets(),
      this.git.listSnapshots(),
    ]);
    return { head, branch, dirty, snapshots };
  }

  /** Crée un snapshot (tag git annoté snap/*) de l'état courant du jeu et des tickets. */
  async createSnapshot(name: string, note = ""): Promise<SnapshotInfo> {
    const label = name.trim();
    if (!label) throw new Error("Nom du snapshot obligatoire.");
    return this.mainLock.lock(async () => {
      let dirty = await this.git.dirtyOutsideTickets();
      const assets = dirty.filter((f) => f.startsWith("assets_utilisateur/"));
      if (assets.length) {
        await this.git.commitPaths(assets, `assets : ${assets.length} fichier(s) fourni(s) par l'humain`);
        dirty = await this.git.dirtyOutsideTickets();
      }
      if (dirty.length)
        throw new Error(`La branche principale a des changements non commités (${dirty.slice(0, 5).join(", ")}) : commite-les ou annule-les avant de créer un snapshot.`);
      await this.git.commitTickets(`tickets : snapshot « ${label} »`);
      const snap = await this.git.createSnapshot(label, note);
      this.event(null, "snapshot", "ok", `snapshot créé : ${snap.name} (${snap.tag})`);
      this.emitChanged();
      return snap;
    });
  }

  /**
   * Revient sur un snapshot (tag git snap/*) : code du jeu, docs et tickets/.
   * Met l'usine en pause, arrête les runs en cours, crée une sauvegarde automatique avant de reculer,
   * réinitialise la branche principale, recharge les tickets et réimporte Godot.
   */
  async rollbackSnapshot(tag: string): Promise<{ rolledBackTo: SnapshotInfo; backup: SnapshotInfo | null; tickets: number }> {
    return this.mainLock.lock(async () => {
      const existing = await this.git.listSnapshots();
      const target = existing.find((s) => s.tag === tag);
      if (!target) throw new Error(`Snapshot introuvable : ${tag}`);
      let dirty = await this.git.dirtyOutsideTickets();
      const assets = dirty.filter((f) => f.startsWith("assets_utilisateur/"));
      if (assets.length) {
        await this.git.commitPaths(assets, `assets : ${assets.length} fichier(s) fourni(s) par l'humain`);
        dirty = await this.git.dirtyOutsideTickets();
      }
      if (dirty.length)
        throw new Error(`Changements non commités hors tickets (${dirty.slice(0, 5).join(", ")}) : commite-les ou annule-les avant le rollback.`);

      if (!this.settings.paused) {
        this.settings.paused = true;
        await this.saveSettings();
      }
      const active = this.allRuns().filter((r) => r.status === "running");
      for (const r of active) {
        await this.stop(r.ticketId);
        if (!this.driving.has(r.id)) await this.finish(r, "aborted", `arrêté par rollback vers ${tag}`);
      }
      // Laisse brièvement les boucles drive() en cours enregistrer leur arrêt.
      for (let i = 0; i < 20 && active.some((r) => this.driving.has(r.id)); i++) await sleep(100);

      await this.git.commitTickets(`tickets : avant rollback vers ${tag}`);
      let backup: SnapshotInfo | null = null;
      const before = await this.git.listSnapshots();
      if (!before.some((s) => s.isCurrent))
        backup = await this.git.createSnapshot(`Avant rollback vers ${target.name}`, `Sauvegarde automatique avant retour sur ${tag}`, true);

      await this.git.clearTicketWorktrees();
      await this.git.rollbackToSnapshot(tag);
      this.tickets.reload();

      // Aucun run n'est actif après un rollback : les tickets figés « dans l'usine » au moment du snapshot repassent « pret ».
      for (const t of this.tickets.list())
        if (FACTORY_STATUSES.includes(t.status)) this.tickets.update(t.id, { status: "pret", assignee: null }, "usine", `rollback vers ${tag}`);

      // Resynchronise les jalons durables avec les tickets revenus du snapshot.
      for (const ms of this.m.tickets.milestones) {
        const gate = this.milestones.get(ms.id);
        if (!gate) continue;
        const work = this.tickets.list().filter((t) => t.milestone === ms.id && !NOT_WORK.includes(t.type));
        const hasActive = work.some((t) => t.status !== "brouillon");
        const t = gate.ticketId ? this.tickets.get(gate.ticketId) : undefined;
        if (!t) await this.saveMilestone({ id: ms.id, status: hasActive ? "en_cours" : "a_venir", ticketId: null });
        else if (t.status === "termine") { if (gate.status !== "valide") await this.saveMilestone({ ...gate, status: "valide" }); }
        else if (t.status === "test_humain") { if (gate.status !== "test_humain") await this.saveMilestone({ ...gate, status: "test_humain" }); }
        else await this.saveMilestone({ id: ms.id, status: hasActive ? "en_cours" : "a_venir", ticketId: null });
      }

      await this.refreshMainImport();
      this.event(null, "snapshot", "warn", `rollback vers « ${target.name} » (${tag}) — usine mise en pause`);
      this.emitChanged();
      return { rolledBackTo: target, backup, tickets: this.tickets.list().length };
    });
  }

  async deleteSnapshot(tag: string) {
    await this.mainLock.lock(async () => {
      await this.git.deleteSnapshot(tag);
      this.event(null, "snapshot", "info", `snapshot supprimé : ${tag}`);
      this.emitChanged();
    });
  }

  // ================================================================ actions humaines

  async action(ticketId: string, action: string, note: string | null) {
    const t = this.tickets.require(ticketId);
    switch (action) {
      case "arreter":
        if (!this.activeRunOf(t.id)) throw new Error("Ce ticket n'est pas dans l'usine.");
        await this.stop(t.id);
        return;
      case "relancer": {
        if (this.activeRunOf(t.id)) throw new Error("Ce ticket est déjà dans l'usine.");
        const last = this.runsOf(t.id)[0];
        if (last && this.canResumeRun(t, last)) {
          await this.resumeRun(t, last, note);
          return;
        }
        this.tickets.update(t.id, { status: "pret", attempts: 0 }, "humain", note ?? "relancé");
        return;
      }
      case "abandonner":
        if (this.activeRunOf(t.id)) await this.stop(t.id);
        this.tickets.update(t.id, { status: "abandonne" }, "humain", note ?? undefined);
        await this.git.removeWorktree(t.id, false);
        return;
      case "valider":
        if (t.status !== "test_humain") throw new Error("Seul un ticket « test humain » se valide.");
        this.checkMilestoneValidation(t);
        this.tickets.update(t.id, { status: "termine", assignee: null }, "humain", note ?? "validé");
        await this.validateFolded(t);
        if (t.type !== "test_humain" && this.m.factory.autoMerge === false) {
          await this.mainLock.lock(async () => {
            await this.git.commitTickets(`tickets : ${t.id} validé`);
            await this.git.integrate(t.id, t.title);
            await this.git.removeWorktree(t.id, true);
          });
        }
        await this.checkMilestones();
        return;
      case "refuser":
        if (t.status !== "test_humain") throw new Error("Seul un ticket « test humain » se refuse.");
        if (!note) throw new Error("Dis ce qui ne va pas (note obligatoire).");
        const sheet = note.startsWith("Retour de la feuille de test");
        if (sheet) {
          // Le retour complet reste lisible dans le ticket (le journal n'en garde qu'une ligne).
          const stamp = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });
          const block = `## Retour humain du ${stamp}\n\n${note.split("\n").map((l) => `> ${l}`).join("\n")}\n\n`;
          const body = /^## Journal\s*$/m.test(t.body) ? t.body.replace(/^## Journal\s*$/m, `${block}## Journal`) : `${t.body.trimEnd()}\n\n${block}`;
          this.tickets.update(t.id, { body }, "humain");
        }
        this.tickets.appendJournal(t.id, "humain", `refusé : ${note}`);
        await this.tellPilot(
          `refus:${t.id}:${Date.now()}`,
          sheet
            ? `L'humain a refusé ${t.id} « ${t.title} » avec sa feuille de test :\n\n${note}\n\n` +
                `Traite chaque entrée : un ticket correctif par défaut Dn (jalon ${t.milestone ?? "courant"}, critères chiffrés, test de régression ; lis les captures jointes avec read), ` +
                `un ticket par demande An (jalon ${t.milestone ?? "courant"}), un ticket brouillon par idée In. Ne touche pas aux points marqués OK. ` +
                `Puis commente ${t.id} (commenter_ticket) avec la correspondance « D1 → T-xxxx, … ». ${t.id} reste en test humain.`
            : `L'humain a refusé ${t.id} « ${t.title} » : « ${note} ».\nReformule son retour en critères chiffrés, puis crée les tickets correctifs (type correctif, jalon ${t.milestone ?? "courant"}). ` +
                `Ajoute leurs ids au journal de ${t.id} (commenter_ticket). ${t.id} reste en test humain.`,
        );
        return;
      default:
        throw new Error(`Action inconnue : ${action}`);
    }
  }

  async comment(ticketId: string, text: string) {
    const t = this.tickets.require(ticketId);
    this.tickets.appendJournal(t.id, "humain", text);
    await this.tellPilot(
      `commentaire:${t.id}:${Date.now()}`,
      `Commentaire de l'humain sur ${t.id} « ${t.title} » (statut ${t.status}) : « ${text} ».\nAgis en conséquence (modifier le ticket s'il n'est pas dans l'usine, créer un correctif, ou répondre par commenter_ticket).`,
    );
  }

  /** Message libre de l'humain ; ses images (chemins du dépôt, sous assets_utilisateur/) sont jointes au message. */
  async humanMessage(text: string, images: string[] = []) {
    const head = `Message de l'humain : ${text}`;
    await this.tellPilot(`humain:${Date.now()}`, images.length ? this.withImages(head, images) : head);
  }

  /**
   * Message de l'humain hors de l'interface (Telegram) : soumis au pilote, puis sa réponse est renvoyée.
   * Le requestId rend l'envoi idempotent (une mise à jour Telegram relue après un redémarrage n'est pas renvoyée).
   */
  async askPilot(text: string, images: string[], requestId: string, timeoutMs = 15 * 60_000): Promise<string> {
    if (!this.producing) throw new Error(`Le pilote ne travaille qu'en production (phase actuelle : ${this.phase}).`);
    const head = `Message de l'humain (Telegram, réponds-lui directement et brièvement) : ${text}`;
    const c = await this.conversation(this.pilotId);
    const submission = await c.submit({ type: "input", content: images.length ? this.withImages(head, images) : head, requestId, whenBusy: "followUp" }, ctx);
    this.emitChanged();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<"timeout">((r) => (timer = setTimeout(() => r("timeout"), timeoutMs)));
    const settled = await Promise.race([submission.wait(ctx), timeout]);
    clearTimeout(timer);
    if (settled === "timeout") return "Le pilote n'a pas répondu à temps : sa réponse sera visible dans l'interface.";
    if (settled.status !== "done") return `Le pilote n'a pas pu répondre (${(settled as { reason?: string }).reason ?? "erreur du modèle"}).`;
    // Seulement ce qu'il a écrit après ce message-ci (jamais une réponse plus ancienne).
    const view = await readView(c, this.pilotId, this.agents.get(this.pilotId));
    const mine = view.messages.findLastIndex((m) => m.role === "user" && m.text.includes(head.slice(0, 200)));
    const last = mine < 0 ? undefined : view.messages.slice(mine + 1).reverse().find((m) => m.role === "assistant" && m.text.trim());
    return last?.text.trim() || "(le pilote a agi sans répondre par écrit : voir l'interface)";
  }

  /** Un message avec des images jointes (envoyées par l'humain : assets_utilisateur/ ou pièces jointes), pour un agent qui voit. */
  private withImages(head: string, images: string[]): UserInput {
    const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
    const parts: UserInput = [{ type: "text", text: head }];
    for (const rel of images.slice(0, 8)) {
      const abs = resolve(this.m.root, rel);
      const mime = MIME[extname(abs).toLowerCase()];
      const okDir = [join(this.m.root, "assets_utilisateur"), join(this.m.factory.data, "pieces")].some((d) => abs.startsWith(d + "/"));
      if (!okDir || !mime || !existsSync(abs)) throw new Error(`Image refusée : ${rel}`);
      if (statSync(abs).size > 15 * 1024 * 1024) throw new Error(`Image trop lourde (15 Mo max) : ${rel}`);
      parts.push({ type: "image", data: readFileSync(abs).toString("base64"), mimeType: mime });
    }
    return parts;
  }

  // ================================================================ atelier d'assets

  listAteliers(): Atelier[] {
    return [...this.ateliers.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getAtelier(id: string): Atelier {
    const a = this.ateliers.get(id);
    if (!a) throw new Error(`Atelier introuvable : ${id}`);
    return a;
  }

  private async saveAtelier(a: Atelier) {
    a.updatedAt = Date.now();
    this.ateliers.set(a.id, a);
    await this.harness.commit(async (tx) => {
      const d = await tx.doc(AtelierDoc);
      d.items[a.id] = clone(a);
      d.next = Math.max(d.next, this.atelierNext);
    }, ctx);
    this.emitChanged();
  }

  /** Ouvre un atelier : copie de travail du jeu, agent « asset » en conversation avec l'humain, premier message. */
  async createAtelier(o: { titre: string; description: string; kind: string; cible?: string | null; usage?: string; images?: string[] }) {
    if (!o.titre.trim() || !o.description.trim()) throw new Error("Titre et description obligatoires");
    if (o.cible && !existsSync(join(this.m.root, o.cible))) throw new Error(`Asset introuvable : ${o.cible}`);
    const id = `A-${this.atelierNext++}`;
    const now = Date.now();
    const a: Atelier = {
      id, titre: o.titre.trim(), description: o.description.trim(), kind: o.kind || "modele", cible: o.cible ?? null, usage: (o.usage ?? "").trim(),
      statut: "preparation", conversationId: 0, worktree: "", versions: [], ticketId: null, createdAt: now, updatedAt: now,
      images: [...(o.images ?? [])],
    };
    await this.saveAtelier(a);
    this.event(null, "atelier", "info", `atelier ${id} ouvert : ${a.titre} (préparation de la copie de travail)`);
    // La préparation (worktree + import Godot) prend du temps : en arrière-plan.
    void (async () => {
      try {
        a.worktree = await this.git.prepareWorktree(id, await this.git.head(), true);
        await this.newConversation({
          role: "ouvrier", infoRole: "atelier", spec: { type: "asset", atelier: true }, title: `Atelier ${id} : ${a.titre}`, ticketId: null, cwd: a.worktree,
          attach: (cid) => (a.conversationId = cid),
        });
        a.statut = "en_cours";
        await this.saveAtelier(a);
        const src = a.cible ? this.sourceOf(a.cible) : null;
        const head =
          `Atelier ${id} — ${a.cible ? `MODIFIER l'asset existant ${a.cible}${src ? ` (source : ${src})` : ""}` : `CRÉER un nouvel asset (${a.kind})`} : « ${a.titre} ».\n\n` +
          `Demande de l'humain :\n${a.description}\n\n` +
          (a.usage ? `Usage dans le jeu : ${a.usage}\n\n` : "") +
          `Tu es dans une copie du jeu (${a.worktree}) : rien n'y est fusionné. Produis une première version, regarde-la, puis proposer_version.` +
          this.referencesNote(a);
        a.imagesAnnoncees = this.syncReferenceImages(a).length;
        await this.saveAtelier(a);
        const c = await this.conversation(a.conversationId);
        await c.submit({ type: "input", content: o.images?.length ? this.withImages(head, o.images) : head, requestId: `atelier:${id}:debut`, whenBusy: "followUp" }, ctx);
      } catch (e) {
        a.statut = "abandonne";
        await this.saveAtelier(a);
        this.event(null, "atelier", "error", `atelier ${id} : ${e instanceof Error ? e.message : String(e)}`);
      }
    })();
    return a;
  }

  /** Source probable d'un asset (ex. game/assets/models/x.glb → game/assets/sculta/x.sculta). */
  private sourceOf(path: string): string | null {
    const name = basename(path).replace(/\.[^.]+$/, "");
    for (const cand of [`game/assets/sculta/${name}.sculta`, path.replace(/\.[^.]+$/, ".sculta")]) if (existsSync(join(this.m.root, cand))) return cand;
    return null;
  }

  async messageAtelier(id: string, text: string, images: string[] = []) {
    const a = this.getAtelier(id);
    if (a.statut !== "en_cours") throw new Error(`Atelier ${id} : ${a.statut === "preparation" ? "encore en préparation" : "fermé"}`);
    let head = `Retour de l'humain : ${text || "(voir les images)"}`;
    if (a.assemblage?.parHumain) {
      head += `\n\nL'humain a modifié l'assemblage dans l'interface (repars de cet état, ne l'écrase pas) :\n${this.describeAssemblage(a)}`;
      a.assemblage.parHumain = false;
      await this.saveAtelier(a);
    }
    // Images pas encore signalées à l'agent (nouvelles, ou d'avant la copie dans son dossier) : leurs chemins chez lui.
    if (images.length) a.images = [...(a.images ?? []), ...images];
    const synced = this.syncReferenceImages(a);
    if (synced.length > (a.imagesAnnoncees ?? 0)) { head += this.referencesNote(a, synced.slice(a.imagesAnnoncees ?? 0)); a.imagesAnnoncees = synced.length; }
    a.updatedAt = Date.now();
    await this.saveAtelier(a);
    const c = await this.conversation(a.conversationId);
    await c.submit({ type: "input", content: images.length ? this.withImages(head, images) : head, requestId: `atelier:${id}:${Date.now()}`, whenBusy: "followUp" }, ctx);
  }

  /** Appelé par l'outil proposer_version : fige une copie de la version (fichier, source, aperçu) hors de la copie de travail. */
  async proposeVersion(cid: number, p: ProposeArgs, cwd: string): Promise<string> {
    const a = [...this.ateliers.values()].find((x) => x.conversationId === cid);
    if (!a) throw new Error("Cette conversation n'est pas un atelier.");
    const inside = (rel: string) => {
      const abs = resolve(cwd, rel);
      if (!abs.startsWith(cwd + "/") || !existsSync(abs) || !statSync(abs).isFile()) throw new Error(`Fichier introuvable dans ton dossier : ${rel}`);
      return abs;
    };
    const file = inside(p.fichier);
    const piece = p.piece ? slugPiece(p.piece) : PRINCIPAL;
    if (!piece) throw new Error("Nom de pièce invalide : lettres, chiffres, _ ou - (ex. coque, aile, train_avant).");
    // Contrôles du code : l'agent ne peut pas montrer un rendu périmé ni un modèle aux pièces flottantes.
    if (/\.(glb|gltf)$/i.test(file)) {
      const guess = resolve(cwd, p.apercu ?? `.cache/assets/${basename(file).replace(/\.[^.]+$/, "")}.png`);
      if (!existsSync(guess)) throw new Error("Refusé : aucun aperçu. Lance godot_asset, REGARDE l'aperçu (outil read), compare-le à la demande, puis reproposer.");
      if (statSync(guess).mtimeMs + 1500 < statSync(file).mtimeMs)
        throw new Error("Refusé : l'aperçu est plus ancien que le .glb (tu ne l'as pas regardé après ta dernière modification). Régénère-le avec godot_asset, regarde-le, puis reproposer.");
    }
    let multi: string[] = [];
    if (p.source && /\.sculta$/i.test(p.source) && !p.pieces_separees) {
      const src = inside(p.source);
      const sculta = `"${process.env.USINE_SCULTA ?? join(USINE_ROOT, "factory/node_modules/.bin/sculta")}"`;
      const ev = await run(`${sculta} eval --scene --json "${src}"`, { cwd, timeoutMs: 60_000 });
      let info: Record<string, { components?: number }> = {};
      try { info = JSON.parse(ev.out.slice(ev.out.indexOf("{"))).parts ?? {}; } catch { /* sortie illisible : pas de contrôle */ }
      const parts = Object.keys(info);
      multi = Object.entries(info).filter(([, v]) => (v.components ?? 1) > 1).map(([k, v]) => `${k} (${v.components})`);
      const r = await run(`${sculta} lint --scene --critique "${src}"`, { cwd, timeoutMs: 60_000 });
      const contacts = /^contacts:\s*(.*)$/m.exec(r.out)?.[1] ?? "";
      const links = [...contacts.matchAll(/([\w]+)<->([\w]+)=(INTERSECTING|CONTACT|TOUCHING)/g)];
      if (parts.length > 1) {
        const comp = new Map(parts.map((x) => [x, x]));
        const find = (x: string): string => (comp.get(x) === x ? x : find(comp.get(x)!));
        for (const [, x, y] of links) if (comp.has(x!) && comp.has(y!)) comp.set(find(x!), find(y!));
        const groups = new Map<string, string[]>();
        for (const x of parts) groups.set(find(x), [...(groups.get(find(x)) ?? []), x]);
        if (groups.size > 1) {
          const sorted = [...groups.values()].sort((x, y) => y.length - x.length);
          throw new Error(
            `Refusé : pièces flottantes (sans contact avec le reste) : ${sorted.slice(1).map((g) => g.join("+")).join(" ; ")}. ` +
              "Rattache-les (chevauchement léger ou contact), regénère, regarde l'aperçu sous plusieurs angles, puis reproposer. " +
              "Si elles doivent vraiment être séparées, rappelle proposer_version avec pieces_separees=true.",
          );
        }
      }
    }
    const n = a.versions.length + 1;
    const dir = join(this.m.factory.data, "atelier", a.id, `v${n}`);
    mkdirSync(dir, { recursive: true });
    const keep = (abs: string) => {
      const dest = join(dir, basename(abs));
      copyFileSync(abs, dest);
      return relative(this.m.root, dest);
    };
    let apercu: string | null = null;
    const guess = p.apercu ?? (/\.(glb|gltf)$/i.test(file) ? `.cache/assets/${basename(file).replace(/\.[^.]+$/, "")}.png` : null);
    if (guess && existsSync(resolve(cwd, guess))) apercu = keep(inside(guess));
    else if (/\.(png|jpe?g|webp)$/i.test(file)) apercu = null;
    const before = new Set(a.versions.map(pieceOf));
    const v: AtelierVersion = { n, ...(piece !== PRINCIPAL ? { piece } : {}), fichier: keep(file), source: p.source ? keep(inside(p.source)) : null, apercu, note: p.note.trim(), at: Date.now() };
    a.versions.push(v);
    // Deuxième pièce : l'asset devient un assemblage (la première pièce reste à l'origine).
    if (!a.assemblage && before.size && !before.has(piece)) {
      const as = this.assemblageOf(a);
      for (const x of before) as.placements.push({ id: `${x}-1`, piece: x, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] });
    }
    if (a.assemblage) await this.rebuildAssemblage(a);
    await this.saveAtelier(a);
    this.event(null, "atelier", "ok", `atelier ${a.id} : version ${n} proposée (pièce ${piece})`);
    const unplaced = a.assemblage && !a.assemblage.placements.some((x) => x.piece === piece);
    return `Version ${n} de la pièce « ${piece} » montrée à l'humain. Attends son retour.` +
      (unplaced ? `\nLa pièce « ${piece} » n'est pas encore dans l'assemblage : place-la avec assembler (et regarde le rendu) avant de finir ton tour.` : "") +
      (multi.length ? `\nAttention : ces pièces contiennent des morceaux non reliés entre eux : ${multi.join(", ")}. Si ce sont des morceaux flottants, c'est un défaut à corriger à la prochaine version.` : "");
  }

  // ---------------------------------------------------------------- bibliothèque de textures d'un atelier

  private hashes = new Map<string, { mtime: number; size: number; hash: string }>();
  /** Empreinte d'un fichier (gardée tant qu'il ne change pas). */
  private fileHash(abs: string): string | null {
    try {
      const st = statSync(abs);
      const hit = this.hashes.get(abs);
      if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.hash;
      const hash = createHash("sha1").update(readFileSync(abs)).digest("hex");
      this.hashes.set(abs, { mtime: st.mtimeMs, size: st.size, hash });
      return hash;
    } catch { return null; }
  }

  /**
   * Ateliers d'avant l'enregistrement des images : retrouve les images que l'humain a jointes à la discussion en
   * comparant leur contenu aux fichiers reçus (pièces jointes, assets_utilisateur).
   */
  private async backfillAtelierImages(a: Atelier) {
    if (a.images || !a.conversationId) return;
    const conv = await this.harness.conversation(a.conversationId as ConversationId, ctx).catch(() => null);
    if (!conv) return;
    const w = await conv.watch(ctx, { min: 200, max: 400 });
    const wanted: string[] = [];
    try {
      const raw = w.value as unknown as { entries: readonly { model?: readonly { role?: string; content?: unknown }[] }[] };
      for (const e of raw.entries) for (const m of e.model ?? []) {
        if (m.role !== "user" || !Array.isArray(m.content)) continue;
        for (const p of m.content as { type?: string; data?: string }[])
          if (p.type === "image" && p.data) wanted.push(createHash("sha1").update(Buffer.from(p.data, "base64")).digest("hex"));
      }
    } finally {
      await w.stop();
    }
    const byHash = new Map<string, string>();
    for (const dir of [join(this.m.factory.data, "pieces"), join(this.m.root, "assets_utilisateur")]) {
      if (!existsSync(dir)) continue;
      for (const f of readdirSync(dir)) {
        if (!/\.(png|jpe?g|webp)$/i.test(f)) continue;
        const h = this.fileHash(join(dir, f));
        if (h && !byHash.has(h)) byHash.set(h, relative(this.m.root, join(dir, f)));
      }
    }
    a.images = [...new Set(wanted.map((h) => byHash.get(h)).filter((x): x is string => !!x))];
    await this.saveAtelier(a);
    this.event(null, "atelier", "info", `atelier ${a.id} : ${a.images.length} image(s) de la discussion retrouvée(s)`);
  }

  /**
   * Textures proposées pour cet atelier, sans doublon de contenu : d'abord les images envoyées dans la discussion
   * (références et textures de l'asset), puis les textures déjà posées dans l'atelier.
   */
  atelierBibliotheque(a: Atelier): { chemin: string; source: "discussion" | "atelier" }[] {
    const seen = new Set<string>();
    const out: { chemin: string; source: "discussion" | "atelier" }[] = [];
    const add = (rel: string, source: "discussion" | "atelier") => {
      if (!/\.(png|jpe?g)$/i.test(rel)) return;
      const h = this.fileHash(join(this.m.root, rel));
      if (!h || seen.has(h)) return;
      seen.add(h);
      out.push({ chemin: rel, source });
    };
    for (const p of a.images ?? []) add(p, "discussion");
    const dir = join(this.m.factory.data, "atelier", a.id, "textures");
    if (existsSync(dir))
      for (const f of readdirSync(dir).map((x) => ({ x, t: statSync(join(dir, x)).mtimeMs })).sort((p, q) => q.t - p.t))
        add(relative(this.m.root, join(dir, f.x)), "atelier");
    return out;
  }

  /** Vue d'un atelier pour l'interface : l'atelier et sa bibliothèque de textures. */
  atelierView(id: string) {
    const a = this.getAtelier(id);
    if (!a.images && a.conversationId) void this.backfillAtelierImages(a).catch(() => {});
    return { ...a, bibliotheque: this.atelierBibliotheque(a) };
  }

  // ---------------------------------------------------------------- pièces et assemblage

  private assemblageOf(a: Atelier): Assemblage {
    return (a.assemblage ??= { rev: 0, placements: [], versions: {}, materiaux: {}, fichier: null, apercu: null, apercuRev: 0, parHumain: false });
  }

  /** Version retenue d'une pièce : celle choisie dans l'assemblage, sinon la plus récente. */
  private pieceVersion(a: Atelier, piece: string): AtelierVersion | undefined {
    const vs = a.versions.filter((v) => pieceOf(v) === piece);
    const want = a.assemblage?.versions[piece];
    return vs.find((v) => v.n === want) ?? vs.at(-1);
  }

  private pieceMaterials(a: Atelier, piece: string): string[] {
    const v = this.pieceVersion(a, piece);
    if (!v || !/\.glb$/i.test(v.fichier)) return [];
    try { return glbMaterials(readFileSync(join(this.m.root, v.fichier))); } catch { return []; }
  }

  /** Copie figée d'une texture dans le dossier de l'atelier (nom préfixé par son empreinte). */
  private freezeTexture(a: Atelier, abs: string): string {
    if (!existsSync(abs) || !statSync(abs).isFile()) throw new Error(`Texture introuvable : ${abs}`);
    if (!/\.(png|jpe?g)$/i.test(abs)) throw new Error(`Texture ${basename(abs)} : PNG ou JPEG attendu`);
    const data = readFileSync(abs);
    const dir = join(this.m.factory.data, "atelier", a.id, "textures");
    const dest = join(dir, `${createHash("sha1").update(data).digest("hex").slice(0, 8)}-${basename(abs).replace(/[^\w.\-]+/g, "_")}`);
    if (!existsSync(dest)) { mkdirSync(dir, { recursive: true }); writeFileSync(dest, data); }
    return relative(this.m.root, dest);
  }

  /**
   * Applique des changements d'assemblage (contrôlés par le code). `texBase` : dossier où chercher les textures
   * relatives (copie de travail de l'agent) ; null pour l'humain (chemins du dépôt : upload, asset du jeu).
   */
  private applyAssemblage(a: Atelier, x: AssembleArgs & { materiauxComplets?: MateriauArgs[] }, texBase: string | null) {
    const as = this.assemblageOf(a);
    const pieces = new Set(a.versions.map(pieceOf));
    const known = (p: string) => {
      if (!pieces.has(p)) throw new Error(`Pièce inconnue : « ${p} ». Pièces proposées : ${[...pieces].join(", ") || "aucune"} (propose d'abord une version avec proposer_version et son paramètre piece).`);
      return p;
    };
    const vec = (v: number[] | undefined, def: Vec3, what: string): Vec3 => {
      if (v === undefined) return def;
      if (v.length !== 3 || v.some((c) => typeof c !== "number" || !Number.isFinite(c))) throw new Error(`${what} : trois nombres attendus [x, y, z]`);
      return [v[0]!, v[1]!, v[2]!];
    };
    if (x.versions) for (const { piece, version } of x.versions) {
      known(piece);
      if (!a.versions.some((v) => v.n === version && pieceOf(v) === piece)) throw new Error(`La version ${version} n'est pas une version de « ${piece} ».`);
      as.versions[piece] = version;
    }
    if (x.placements) {
      const count = new Map<string, number>();
      as.placements = x.placements.map((p: PlacementArgs) => {
        const piece = known(p.piece);
        const k = (count.get(piece) ?? 0) + 1;
        count.set(piece, k);
        const echelle = vec(p.echelle, [1, 1, 1], `échelle de ${piece}`);
        if (echelle.some((c) => Math.abs(c) < 1e-4)) throw new Error(`échelle de ${piece} : aucune composante nulle`);
        return { id: `${piece}-${k}`, piece, position: vec(p.position, [0, 0, 0], `position de ${piece}`), rotation: vec(p.rotation, [0, 0, 0], `rotation de ${piece}`), echelle };
      });
    }
    const setMat = (m: MateriauArgs) => {
      known(m.piece);
      const mats = this.pieceMaterials(a, m.piece);
      if (mats.length && !mats.includes(m.materiau)) throw new Error(`Matériau « ${m.materiau} » absent de « ${m.piece} ». Ses matériaux : ${mats.join(", ")}.`);
      const key = `${m.piece}/${m.materiau}`;
      // effacer : repart de zéro ; avec d'autres réglages dans le même appel, ils s'appliquent ensuite.
      if (m.effacer) delete as.materiaux[key];
      const r: Reglage = { ...(as.materiaux[key] ?? {}) };
      const unit = (v: number, w: string) => { if (!Number.isFinite(v) || v < 0 || v > 1) throw new Error(`${w} : entre 0 et 1`); return v; };
      if (m.couleur !== undefined) { if (m.couleur) { hexToLinear(m.couleur); r.couleur = m.couleur.toLowerCase(); } else delete r.couleur; }
      if (m.emission !== undefined) { if (m.emission) { hexToLinear(m.emission); r.emission = m.emission.toLowerCase(); } else delete r.emission; }
      if (m.metal !== undefined) r.metal = unit(m.metal, "metal");
      if (m.rugosite !== undefined) r.rugosite = unit(m.rugosite, "rugosite");
      if (m.taille !== undefined) { if (!(m.taille > 0)) throw new Error("taille : nombre de mètres > 0"); r.taille = m.taille; }
      if (m.decalage !== undefined) {
        const d = m.decalage;
        if (!Array.isArray(d) || d.length !== 2 || d.some((x) => typeof x !== "number" || !Number.isFinite(x))) throw new Error("decalage : deux nombres [du, dv]");
        // Une case de plus ou de moins ne change rien : ramené dans [0, 1).
        const w = (x: number) => Math.round((((x % 1) + 1) % 1) * 10000) / 10000;
        if (d[0] === 0 && d[1] === 0) delete r.decalage; else r.decalage = [w(d[0]!), w(d[1]!)];
      }
      if (m.angle !== undefined) {
        if (!Number.isFinite(m.angle)) throw new Error("angle : nombre de degrés");
        const a = Math.round((((m.angle % 360) + 540) % 360 - 180) * 10) / 10;
        if (a === 0) delete r.angle; else r.angle = a;
      }
      if (m.projection !== undefined) {
        if (m.projection && !a.projection) throw new Error("projection : pas de vues de référence mesurées (mesurer_references d'abord).");
        if (m.projection) r.projection = true; else delete r.projection;
      }
      if (m.texture !== undefined) {
        if (!m.texture) delete r.texture;
        else {
          const inAtelier = join(this.m.factory.data, "atelier", a.id, "textures") + "/";
          const abs = texBase ? resolve(texBase, m.texture) : resolve(this.m.root, m.texture);
          const root = texBase ?? this.m.root;
          if (!abs.startsWith(root + "/")) throw new Error(`Texture hors du dossier : ${m.texture}`);
          r.texture = abs.startsWith(inAtelier) ? relative(this.m.root, abs) : this.freezeTexture(a, abs);
        }
      }
      if (Object.keys(r).length) as.materiaux[key] = r;
      else delete as.materiaux[key];
    };
    if (x.materiauxComplets) { as.materiaux = {}; x.materiauxComplets.forEach(setMat); }
    for (const m of x.materiaux ?? []) setMat(m);
  }

  /** Reconstruit le .glb fusionné de l'assemblage (nouvelle révision). */
  private async rebuildAssemblage(a: Atelier) {
    const as = this.assemblageOf(a);
    as.rev++;
    const dir = join(this.m.factory.data, "atelier", a.id, "assemblage");
    mkdirSync(dir, { recursive: true });
    const parts = as.placements.flatMap((p) => {
      const v = this.pieceVersion(a, p.piece);
      if (!v || !/\.glb$/i.test(v.fichier)) return [];
      return [{ nom: p.id, piece: p.piece, glb: readFileSync(join(this.m.root, v.fichier)), position: p.position, rotation: p.rotation, echelle: p.echelle }];
    });
    if (!parts.length) { as.fichier = null; return; }
    const proj = a.projection && existsSync(join(this.m.root, a.projection.texture)) ? a.projection : undefined;
    as.boite = assemblyBox(parts);
    const sortie: { colonnesModele?: Record<string, number[]> } = {};
    const glb = assembleGlb(parts, (piece, mat) => as.materiaux[`${piece}/${mat}`], (t) => readFileSync(join(this.m.root, t)), proj, sortie);
    if (sortie.colonnesModele) as.colonnes = sortie.colonnesModele; else delete as.colonnes;
    const file = join(dir, `assemblage-r${as.rev}.glb`);
    writeFileSync(file, glb);
    for (const f of readdirSync(dir)) if (/^assemblage-r\d+\.glb$/.test(f) && f !== basename(file)) rmSync(join(dir, f), { force: true });
    as.fichier = relative(this.m.root, file);
  }

  /** Rendu Godot de la révision courante (null si fait, sinon la raison). */
  private async renderAssemblage(a: Atelier): Promise<string | null> {
    const as = a.assemblage;
    if (!as?.fichier) return "aucune pièce placée";
    if (as.apercu && as.apercuRev === as.rev && existsSync(join(this.m.root, as.apercu))) return null;
    const dir = join(this.m.factory.data, "atelier", a.id, "assemblage");
    const out = join(dir, `apercu-r${as.rev}.png`);
    const err = await renderGlb(this.m.root, join(this.m.root, as.fichier), out, join(this.m.factory.data, "godot-apercu"));
    if (err) return err;
    for (const f of readdirSync(dir)) if (/^apercu-r\d+\.png$/.test(f) && f !== basename(out)) rmSync(join(dir, f), { force: true });
    as.apercu = relative(this.m.root, out);
    as.apercuRev = as.rev;
    return null;
  }

  /** L'assemblage en quelques lignes, pour l'agent. */
  private describeAssemblage(a: Atelier): string {
    const as = a.assemblage;
    if (!as) return "(pas d'assemblage : une seule pièce)";
    const r = (v: Vec3) => `[${v.map((c) => Math.round(c * 1000) / 1000).join(", ")}]`;
    const pieces = [...new Set(a.versions.map(pieceOf))];
    const lines = [
      `Placements (repère Godot, mètres, degrés) :`,
      ...(as.placements.length ? as.placements.map((p) => `- ${p.id} : pièce ${p.piece} (v${this.pieceVersion(a, p.piece)?.n ?? "?"}) position ${r(p.position)} rotation ${r(p.rotation)} échelle ${r(p.echelle)}`) : ["- aucun"]),
    ];
    const unplaced = pieces.filter((x) => !as.placements.some((p) => p.piece === x));
    if (unplaced.length) lines.push(`Pièces non placées : ${unplaced.join(", ")}`);
    const mats = Object.entries(as.materiaux);
    if (mats.length) {
      lines.push("Réglages de matière :");
      for (const [k, v] of mats) lines.push(`- ${k} : ${Object.entries(v).map(([kk, vv]) => `${kk}=${vv}`).join(" ")}`);
    }
    for (const x of pieces) lines.push(`Matériaux de ${x} : ${this.pieceMaterials(a, x).join(", ") || "?"}`);
    return lines.join("\n");
  }

  /**
   * Images de la discussion copiées dans la copie de travail de l'agent (.cache/references/), pour qu'il les mesure et
   * les pose en texture. Renvoie leurs chemins relatifs à son dossier.
   */
  private syncReferenceImages(a: Atelier): string[] {
    if (!a.worktree || !existsSync(a.worktree)) return [];
    const dir = join(a.worktree, ".cache", "references");
    const out: string[] = [];
    for (const img of a.images ?? []) {
      const src = join(this.m.root, img);
      if (!existsSync(src)) continue;
      const dest = join(dir, basename(img));
      if (!existsSync(dest)) { mkdirSync(dir, { recursive: true }); copyFileSync(src, dest); }
      out.push(relative(a.worktree, dest));
    }
    return out;
  }

  /** Phrase pour l'agent : où sont les images de l'humain dans son dossier. */
  private referencesNote(a: Atelier, imgs = this.syncReferenceImages(a)): string {
    if (!imgs.length) return "";
    return `\n\nImages de l'humain, copiées dans ton dossier (références à mesurer, textures à poser) :\n${imgs.map((x) => `- ${x}`).join("\n")}`;
  }

  private atelierOfConversation(cid: number): Atelier {
    const a = [...this.ateliers.values()].find((y) => y.conversationId === cid);
    if (!a) throw new Error("Cette conversation n'est pas un atelier.");
    return a;
  }

  /** Outil mesurer_references : fige les vues de référence de l'atelier et en donne les mesures en mètres. */
  async measureReferences(cid: number, x: ReferencesArgs, cwd: string): Promise<ToolOutput> {
    const a = this.atelierOfConversation(cid);
    if (!(x.longueur > 0 && x.longueur < 10_000)) throw new Error("longueur : la longueur réelle de l'objet en mètres (> 0).");
    if (!x.references?.length) throw new Error("references : au moins une vue (le côté et le dessus de préférence).");
    const dir = join(this.m.factory.data, "atelier", a.id, "references");
    mkdirSync(dir, { recursive: true });
    const refs: { vue: string; image: string }[] = [];
    for (const r of x.references) {
      const vue = r.vue === "cote" ? "cote_gauche" : r.vue;
      if (!(VUES as readonly string[]).includes(vue)) throw new Error(`vue inconnue : ${r.vue} (${VUES.join(", ")})`);
      if (refs.some((y) => y.vue === vue)) throw new Error(`vue ${vue} donnée deux fois`);
      const abs = resolve(cwd, r.image);
      if (!(abs.startsWith(cwd + "/") || abs.startsWith(this.m.root + "/")) || !existsSync(abs) || !statSync(abs).isFile()) throw new Error(`Image introuvable dans ton dossier : ${r.image}`);
      if (!/\.(png|jpe?g|webp)$/i.test(abs)) throw new Error(`${r.image} : PNG, JPEG ou WebP attendu`);
      const dest = join(dir, `${vue}${extname(abs).toLowerCase()}`);
      copyFileSync(abs, dest);
      refs.push({ vue, image: relative(this.m.root, dest) });
    }
    a.references = refs;
    a.longueur = x.longueur;
    await this.saveAtelier(a);
    const mdir = join(dir, "mesures");
    rmSync(mdir, { recursive: true, force: true });
    const res = await compareGlb(this.m.root, null, refs.map((r) => ({ vue: r.vue, image: join(this.m.root, r.image) })), mdir, join(this.m.factory.data, "godot-apercu"), x.longueur);
    if (typeof res === "string") throw new Error(res);
    // Planche de projection (les vues recadrées) : peinture des matériaux en `projection`.
    const atlas = join(mdir, "projection.jpg");
    if (res.projection && existsSync(atlas)) {
      const dest = join(dir, `projection-${createHash("sha1").update(readFileSync(atlas)).digest("hex").slice(0, 8)}.jpg`);
      for (const f of readdirSync(dir)) if (/^projection-[0-9a-f]+\.jpg$/.test(f)) rmSync(join(dir, f), { force: true });
      copyFileSync(atlas, dest);
      a.projection = { texture: relative(this.m.root, dest), vues: res.projection, ...(res.colonnes ? { colonnes: res.colonnes } : {}) };
    } else delete a.projection;
    // Contours par plan (repère sculta), base de generer_piece.
    const contours: Contours = {};
    for (const v of res.vues) {
      const m = v.mesures;
      if (m?.plan_sculta && m.contours_sculta?.length && !contours[m.plan_sculta as keyof Contours]) contours[m.plan_sculta as keyof Contours] = m.contours_sculta;
    }
    const cfile = join(dir, "contours.json");
    writeFileSync(cfile, JSON.stringify(contours));
    a.contours = relative(this.m.root, cfile);
    // Silhouettes en sculta dans le dossier de l'agent : la forme exacte des vues, à intersecter avec ses volumes.
    const sil = silhouettesSculta(res);
    const silRel = ".cache/references/silhouettes.sculta";
    if (sil) { mkdirSync(join(cwd, ".cache/references"), { recursive: true }); writeFileSync(join(cwd, silRel), sil); }
    await this.saveAtelier(a);
    if (a.assemblage) { await this.rebuildAssemblage(a); await this.saveAtelier(a); }
    this.event(null, "atelier", "info", `atelier ${a.id} : ${refs.length} vue(s) de référence mesurée(s)`);
    const out: ToolOutput = [{ type: "text", text:
      `${refs.length} vue(s) de référence enregistrée(s) pour ${a.id} (longueur ${x.longueur} m).\n\n${this.describeMesures(res)}` +
      (sil ? `\n\nSilhouettes exactes (contours des vues, repère sculta, centrées) écrites dans ${silRel} : variables _haut, _cote, _face (prismes à intersecter) et un exemple de coque brute. Copie le bloc en tête de ton .sculta.` : "") +
      (contours.xy && contours.yz ? `\n\nÉtendues pleines par station (repère sculta, pour choisir les zones de generer_piece) :\n${tableau(contours, 32)}` : "") +
      (a.projection ? `\nPlanche de projection prête : assembler(materiaux=[{piece, materiau, projection: true}]) peint ce matériau avec les vues de référence (couleurs, panneaux, marquages).` : "") }];
    if (res.image) out.push({ type: "text", text: "Détourage (référence | silhouette retenue) : si une silhouette inclut le sol, une ombre ou perd une partie de l'objet, dis-le à l'humain et méfie-toi de ses mesures." }, { type: "image", data: readFileSync(res.image).toString("base64"), mimeType: "image/png" });
    return out;
  }

  /** Mesures des références, lisibles par l'agent : boîte et profils tranche par tranche. */
  private describeMesures(res: Comparaison): string {
    const f = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}`);
    const lines: string[] = [
      "Mesures en mètres, depuis le centre de chaque silhouette ; « horizontal » va de la gauche à la droite de l'image, « vertical » du bas vers le haut.",
    ];
    for (const v of res.vues) {
      if (v.erreur) { lines.push(`\n${v.vue} : ${v.erreur}`); continue; }
      const m = v.mesures;
      if (!m) { lines.push(`\n${v.vue} : ${v.mesures_note ?? "pas de mesure"}`); continue; }
      const [h, vv] = m.axes_image;
      lines.push(`\n${v.vue} — horizontal = axe ${h}, vertical = axe ${vv} ; taille ${m.taille_m[0].toFixed(2)} × ${m.taille_m[1].toFixed(2)} m`);
      lines.push(`  tranches verticales (position horizontale : haut / bas) : ${(m.colonnes ?? []).map((c) => `${f(c[0])}: ${f(c[1])}/${f(c[2])}`).join(" ; ")}`);
      lines.push(`  tranches horizontales (position verticale : gauche / droite) : ${(m.rangees ?? []).map((c) => `${f(c[0])}: ${f(c[1])}/${f(c[2])}`).join(" ; ")}`);
    }
    return lines.join("\n");
  }

  /** Comparaison d'un .glb aux références de l'atelier, mise en forme pour l'agent (texte + planche). */
  private async compareOutput(a: Atelier, glb: string, cible: string): Promise<ToolOutput> {
    if (!a.references?.length) return [{ type: "text", text: "Pas de références : appelle d'abord mesurer_references avec les vues que l'humain a fournies." }];
    const dir = join(this.m.factory.data, "atelier", a.id, "comparaison");
    rmSync(dir, { recursive: true, force: true });
    const res = await compareGlb(this.m.root, glb, a.references.map((r) => ({ vue: r.vue, image: join(this.m.root, r.image) })), dir, join(this.m.factory.data, "godot-apercu"), a.longueur);
    if (typeof res === "string") return [{ type: "text", text: `Comparaison impossible : ${res}` }];
    const ok = res.vues.filter((v) => typeof v.iou === "number");
    const moyenne = ok.length ? ok.reduce((s, v) => s + v.iou!, 0) / ok.length : 0;
    a.comparaison = { cible, vues: ok.map((v) => ({ vue: v.vue, iou: v.iou! })), moyenne, at: Date.now() };
    await this.saveAtelier(a);
    const r2 = (n: number) => n.toFixed(2);
    const lines = [`Comparaison de ${cible} aux références — recouvrement moyen ${r2(moyenne)} (objectif ≥ 0.85 par vue ; < 0.7 : forme à revoir).`];
    for (const v of res.vues) {
      if (v.erreur || typeof v.iou !== "number") { lines.push(`- ${v.vue} : ${v.erreur ?? "pas de résultat"}`); continue; }
      lines.push(`- ${v.vue} : IoU ${r2(v.iou)}${v.miroir ? " (meilleur en miroir : la référence est vue de l'autre côté ou l'avant est inversé)" : ""} ; ` +
        `taille modèle ${v.modele_m?.map(r2).join(" × ")} m, référence à la même échelle ${v.reference_m?.map(r2).join(" × ")} m ` +
        `(rapport largeur/hauteur ${r2(v.aspect_modele ?? 0)} contre ${r2(v.aspect_reference ?? 0)})`);
      // Les plus gros écarts de profil, positions dans le repère du modèle.
      const top = [...(v.ecarts ?? [])].sort((p, q) => Math.abs(q.reference - q.modele) - Math.abs(p.reference - p.modele)).slice(0, 6);
      for (const e of top) lines.push(`    à ${e.le_long_de}=${e.a >= 0 ? "+" : ""}${r2(e.a)} : étendue en ${e.mesure} ${r2(e.modele)} m au lieu de ${r2(e.reference)} m (${e.modele > e.reference ? "trop" : "pas assez"})`);
    }
    lines.push("Les tailles de référence sont ramenées à l'échelle de ton modèle (même plus grande dimension) : corrige d'abord les proportions, puis les profils. Rouge : manque au modèle ; cyan : en trop.");
    const out: ToolOutput = [{ type: "text", text: lines.join("\n") }];
    if (res.image) out.push({ type: "image", data: readFileSync(res.image).toString("base64"), mimeType: "image/png" });
    return out;
  }

  /** Outil generer_piece : pièce lisse tirée des contours, construite, montrée et proposée comme version. */
  async generatePiece(cid: number, x: GenererArgs, cwd: string): Promise<ToolOutput> {
    const a = this.atelierOfConversation(cid);
    if (!a.contours || !existsSync(join(this.m.root, a.contours))) throw new Error("Pas de contours : appelle d'abord mesurer_references.");
    const c = JSON.parse(readFileSync(join(this.m.root, a.contours), "utf8")) as Contours;
    const piece = slugPiece(x.piece);
    if (!piece) throw new Error("piece : lettres, chiffres, _ ou - (ex. coque, propulseur).");
    const pair = (v: number[] | undefined, w: string): [number, number] => {
      if (!Array.isArray(v) || v.length !== 2 || v.some((n) => !Number.isFinite(n))) throw new Error(`zone.${w} : [min, max] en mètres`);
      return v[0]! <= v[1]! ? [v[0]!, v[1]!] : [v[1]!, v[0]!];
    };
    const zone = { x: pair(x.zone?.x, "x"), y: pair(x.zone?.y, "y"), z: pair(x.zone?.z, "z") };
    const hex = x.couleur && /^#[0-9a-f]{6}$/i.test(x.couleur) ? x.couleur : "#c8c4bc";
    const couleur = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
    const materiau = (x.materiau ?? piece).replace(/[^\w-]+/g, "_");
    let src: string;
    if (x.type === "loft") src = loftSculta(c, { nom: piece, materiau, couleur, zone, exposant: x.exposant, symetrique: x.symetrique, lissage: x.lissage, section: x.section });
    else if (x.type === "revolution") src = revolutionSculta(c, { nom: piece, materiau, couleur, zone, rayon: x.rayon, centre_z: x.centre_z, lissage: x.lissage });
    else if (x.type === "plaque") src = plaqueSculta(c, { nom: piece, materiau, couleur, zone, vue: x.vue, epaisseur: x.epaisseur ?? 0.2, centre: x.centre });
    else if (x.type === "bulle" && x.sur) {
      const sur = slugPiece(x.sur);
      const v = this.pieceVersion(a, sur);
      if (!v?.source) throw new Error(`sur : pas de pièce « ${x.sur} » avec un .sculta (pièces : ${[...new Set(a.versions.map(pieceOf))].join(", ")})`);
      const expr = exprPiece(readFileSync(join(this.m.root, v.source), "utf8"), sur);
      if (!expr) throw new Error(`sur : le .sculta de « ${sur} » n'a pas de ligne « ${sur} = … » (seules les pièces générées par ebaucher/generer_piece servent de support)`);
      src = bulleSurSculta(expr, { nom: piece, materiau, couleur, zone });
    } else if (x.type === "bulle") src = bulleSculta({ nom: piece, materiau, couleur, zone, sommet: x.sommet });
    else throw new Error("type : loft, revolution, plaque ou bulle");
    const b = await this.buildPiece(cid, a, piece, x.type, zone, src, cwd);
    const out: ToolOutput = [{ type: "text", text:
      `Pièce « ${piece} » : ${b.rel} → ${b.glbRel}.\n${b.log}\n${b.msg.replace("Attends son retour.", "")}\n` +
      `Place-la à [0,0,0] dans assembler (repère commun des références) ; une pièce d'un seul côté : une seconde fois en échelle [-1,1,1]. ` +
      `Matériau « ${materiau} » : projection: true pour la peindre avec les images.` }];
    if (b.png) out.push({ type: "image", data: readFileSync(b.png).toString("base64"), mimeType: "image/png" });
    return out;
  }

  /** Écrit le .sculta d'une pièce générée, la construit (sculta + gltfpack) et la propose comme version. */
  private async buildPiece(cid: number, a: Atelier, piece: string, kind: string, zone: { x: number[]; y: number[]; z: number[] }, src: string, cwd: string) {
    const slug = slugPiece(a.titre.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) || a.id.toLowerCase();
    const rel = `game/assets/sculta/${slug}/${piece}.sculta`;
    const r2 = (v: number[]) => v.map((n) => Math.round(n * 100) / 100).join("..");
    const head = `# Pièce « ${piece} » générée (${kind}) depuis les vues de référence.\n# zone x ${r2(zone.x)} y ${r2(zone.y)} z ${r2(zone.z)} — tu peux ajouter des détails en dessous.\n`;
    mkdirSync(join(cwd, dirname(rel)), { recursive: true });
    writeFileSync(join(cwd, rel), head + src);
    const name = `${slug}_${piece}`;
    const glbRel = `game/assets/models/${name}.glb`, rawRel = `.cache/assets/${name}.raw.glb`, pngRel = `.cache/assets/${name}.png`;
    mkdirSync(join(cwd, ".cache/assets"), { recursive: true });
    mkdirSync(join(cwd, "game/assets/models"), { recursive: true });
    const sculta = process.env.USINE_SCULTA ?? join(USINE_ROOT, "factory/node_modules/.bin/sculta");
    const gltfpack = [join(this.m.root, ".bin/gltfpack"), join(USINE_ROOT, ".bin/gltfpack")].find((p) => existsSync(p)) ?? "gltfpack";
    const q = (v: string) => `'${v.replace(/'/g, "'\\''")}'`;
    const r = await run(`${q(sculta)} eval --scene --out ${q(rawRel)} --render ${q(pngRel)} --view quad --size 768 ${q(rel)} && ${q(gltfpack)} -i ${q(rawRel)} -o ${q(glbRel)} -noq -kn >/dev/null`, { cwd, timeoutMs: 180_000 });
    if (r.code !== 0) throw new Error(`Construction de « ${piece} » impossible (zone mal posée ?) :\n${tail(r.out, 15)}`);
    const msg = await this.proposeVersion(cid, { fichier: glbRel, piece, source: rel, apercu: pngRel, note: `${kind} généré depuis les références (zone x ${r2(zone.x)}, y ${r2(zone.y)}, z ${r2(zone.z)})`, pieces_separees: true, continuer: true }, cwd);
    return { rel, glbRel, msg, log: tail(r.out, 6), png: existsSync(join(cwd, pngRel)) ? join(cwd, pngRel) : null };
  }

  /** Outil ebaucher : toutes les pièces lisses tirées des silhouettes, construites, assemblées, peintes et comparées. */
  async ebaucher(cid: number, x: EbaucherArgs, cwd: string): Promise<ToolOutput> {
    const a = this.atelierOfConversation(cid);
    if (!a.contours || !existsSync(join(this.m.root, a.contours))) throw new Error("Pas de contours : appelle d'abord mesurer_references (dessus, côté et face).");
    const c = JSON.parse(readFileSync(join(this.m.root, a.contours), "utf8")) as Contours;
    const e = ebauche(c);
    const faites: string[] = [], erreurs: string[] = [];
    for (const p of e.pieces) {
      try { await this.buildPiece(cid, a, p.piece, p.type, p.zone, p.source, cwd); faites.push(p.piece); }
      catch (err) { erreurs.push(err instanceof Error ? err.message : String(err)); }
    }
    if (!faites.length) throw new Error(`Aucune pièce construite :\n${erreurs.join("\n")}`);
    const gen = new Set(faites);
    const gardees = x.remplacer ? [] : (a.assemblage?.placements ?? []).filter((p) => !gen.has(p.piece))
      .map((p) => ({ piece: p.piece, position: [...p.position], rotation: [...p.rotation], echelle: [...p.echelle] }));
    const placements: PlacementArgs[] = [...gardees];
    for (const p of e.pieces) {
      if (!gen.has(p.piece)) continue;
      placements.push({ piece: p.piece, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] });
      if (p.miroir) placements.push({ piece: p.piece, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [-1, 1, 1] });
    }
    const materiaux: MateriauArgs[] = e.pieces.filter((p) => gen.has(p.piece)).map((p) => ({ piece: p.piece, materiau: p.materiau, ...(a.projection ? { projection: true } : { couleur: "#" + p.couleur.map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("") }) }));
    const versions = e.pieces.filter((p) => gen.has(p.piece)).map((p) => ({ piece: p.piece, version: [...a.versions].reverse().find((v) => pieceOf(v) === p.piece)!.n }));
    const asm = await this.assembleAtelier(cid, { placements, materiaux, versions }, cwd);
    const lignes = [
      `Ébauche : ${faites.length} pièce(s) générée(s) depuis les silhouettes, assemblées (miroir pour les pièces d'un côté)${a.projection ? " et peintes avec les images" : ""}.`,
      ...e.rapport.map((l) => `- ${l}`),
      ...(erreurs.length ? ["Échecs :", ...erreurs.map((l) => `- ${l}`)] : []),
      `Sources : game/assets/sculta/<asset>/<pièce>.sculta. À faire ensuite : ce que le code ne devine pas — verrière (generer_piece type « bulle » posée sur la coque), train d'atterrissage, détails ; ` +
      `refais une pièce mal découpée avec generer_piece (même nom : nouvelle version) ; une pièce fausse se retire de l'assemblage.`,
    ];
    return [{ type: "text", text: lignes.join("\n") }, ...asm];
  }

  /** Outil comparer_reference : un .glb de l'agent, sinon l'assemblage, sinon la dernière version proposée. */
  async compareReference(cid: number, x: CompareArgs, cwd: string): Promise<ToolOutput> {
    const a = this.atelierOfConversation(cid);
    let glb: string, cible: string;
    if (x.fichier) {
      glb = resolve(cwd, x.fichier);
      if (!glb.startsWith(cwd + "/") || !existsSync(glb) || !/\.glb$/i.test(glb)) throw new Error(`.glb introuvable dans ton dossier : ${x.fichier}`);
      cible = x.fichier;
    } else if (a.assemblage?.fichier) {
      glb = join(this.m.root, a.assemblage.fichier);
      cible = `l'assemblage r${a.assemblage.rev}`;
    } else {
      const v = [...a.versions].reverse().find((y) => /\.glb$/i.test(y.fichier));
      if (!v) throw new Error("Rien à comparer : donne fichier (un .glb) ou propose une version.");
      glb = join(this.m.root, v.fichier);
      cible = `la version ${v.n}`;
    }
    return this.compareOutput(a, glb, cible);
  }

  /** Outil assembler de l'agent : applique, reconstruit, rend sous Godot et lui montre le résultat. */
  async assembleAtelier(cid: number, x: AssembleArgs, cwd: string): Promise<ToolOutput> {
    const a = [...this.ateliers.values()].find((y) => y.conversationId === cid);
    if (!a) throw new Error("Cette conversation n'est pas un atelier.");
    if (!a.versions.length) throw new Error("Aucune pièce : propose d'abord une version (proposer_version, paramètre piece).");
    const changed = !!(x.placements || x.materiaux?.length || x.versions?.length);
    if (changed) {
      this.applyAssemblage(a, x, cwd);
      a.assemblage!.parHumain = false;
      await this.rebuildAssemblage(a);
      await this.saveAtelier(a);
      this.event(null, "atelier", "info", `atelier ${a.id} : assemblage r${a.assemblage!.rev} (agent)`);
    } else if (!a.assemblage) {
      this.assemblageOf(a).placements = [...new Set(a.versions.map(pieceOf))].map((piece) => ({ id: `${piece}-1`, piece, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] }));
      await this.rebuildAssemblage(a);
      await this.saveAtelier(a);
    }
    const err = await this.renderAssemblage(a);
    await this.saveAtelier(a);
    const out: ToolOutput = [{ type: "text", text: `Assemblage r${a.assemblage!.rev} (montré à l'humain dans l'interface).\n${this.describeAssemblage(a)}` }];
    if (err) out.push({ type: "text", text: `Pas de rendu : ${err}` });
    else out.push({ type: "text", text: "Rendu Godot (face, côté droit, dessus, 3/4 avant) : vérifie que chaque pièce est à sa place, touche ce qu'elle doit toucher et ne traverse rien." }, { type: "image", data: readFileSync(join(this.m.root, a.assemblage!.apercu!)).toString("base64"), mimeType: "image/png" });
    // Le code compare chaque assemblage aux références dès qu'il y en a (seulement si la forme a pu changer).
    if (a.references?.length && a.assemblage!.fichier && (x.placements || x.versions?.length || !a.comparaison)) out.push(...(await this.compareOutput(a, join(this.m.root, a.assemblage!.fichier), `l'assemblage r${a.assemblage!.rev}`)));
    return out;
  }

  /** L'humain modifie l'assemblage dans l'interface (état complet : placements, versions, matériaux). */
  async setAssemblage(id: string, b: { placements: PlacementArgs[]; versions: Record<string, number>; materiaux: Record<string, Omit<MateriauArgs, "piece" | "materiau">> }) {
    const a = this.getAtelier(id);
    if (a.statut !== "en_cours") throw new Error(`Atelier ${id} : ${a.statut}`);
    if (!a.versions.length) throw new Error("Aucune pièce à assembler.");
    const as = this.assemblageOf(a);
    as.versions = {};
    this.applyAssemblage(a, {
      placements: b.placements,
      versions: Object.entries(b.versions ?? {}).map(([piece, version]) => ({ piece, version })),
      materiauxComplets: Object.entries(b.materiaux ?? {}).map(([k, r]) => {
        const i = k.indexOf("/");
        if (i <= 0) throw new Error(`clé de matériau invalide : ${k} (attendu piece/materiau)`);
        return { ...r, piece: k.slice(0, i), materiau: k.slice(i + 1) };
      }),
    }, null);
    as.parHumain = true;
    await this.rebuildAssemblage(a);
    await this.saveAtelier(a);
    return a;
  }

  /** Rendu Godot à la demande de l'humain. */
  async apercuAtelier(id: string) {
    const a = this.getAtelier(id);
    const err = await this.renderAssemblage(a);
    if (err) throw new Error(err);
    await this.saveAtelier(a);
    return a;
  }

  private addAtelierGlbVersion(a: Atelier, piece: string, glb: Buffer, note: string): AtelierVersion {
    const n = a.versions.length + 1;
    const dir = join(this.m.factory.data, "atelier", a.id, `v${n}`);
    mkdirSync(dir, { recursive: true });
    const dest = join(dir, `${piece}.glb`);
    writeFileSync(dest, glb);
    const before = new Set(a.versions.map(pieceOf));
    const v: AtelierVersion = {
      n,
      ...(piece !== PRINCIPAL ? { piece } : {}),
      fichier: relative(this.m.root, dest),
      source: null,
      apercu: null,
      note,
      at: Date.now(),
    };
    a.versions.push(v);
    if (!a.assemblage && before.size && !before.has(piece)) {
      const as = this.assemblageOf(a);
      for (const x of before) as.placements.push({ id: `${x}-1`, piece: x, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] });
    }
    if (a.assemblage?.versions) delete a.assemblage.versions[piece];
    return v;
  }

  private renumberPlacements(a: Atelier) {
    const as = this.assemblageOf(a);
    const count = new Map<string, number>();
    as.placements = as.placements.map((p) => {
      const k = (count.get(p.piece) ?? 0) + 1;
      count.set(p.piece, k);
      return { ...p, id: `${p.piece}-${k}` };
    });
  }

  /**
   * Crée une forme simple (nouvelle sous-partie) ou l'ajoute / la soustrait (CSG) à une ou plusieurs sous-parties.
   */
  async atelierForme(
    id: string,
    req: {
      mode: "nouvelle" | "ajouter" | "supprimer";
      nom?: string;
      forme: FormeKind;
      params: FormeParams;
      position?: Vec3;
      rotation?: Vec3;
      echelle?: Vec3;
      couleur?: string;
      materiau?: string;
      cibles?: string[];
      piece?: string;
    },
  ) {
    const a = this.getAtelier(id);
    if (a.statut !== "en_cours") throw new Error(`Atelier ${id} : ${a.statut}`);
    const vec = (v: number[] | undefined, def: Vec3, what: string): Vec3 => {
      if (v === undefined) return def;
      if (!Array.isArray(v) || v.length !== 3 || v.some((c) => typeof c !== "number" || !Number.isFinite(c)))
        throw new Error(`${what} : trois nombres attendus [x, y, z]`);
      return [v[0]!, v[1]!, v[2]!];
    };
    const position = vec(req.position, [0, 0, 0], "position");
    const rotation = vec(req.rotation, [0, 0, 0], "rotation");
    const echelle = vec(req.echelle, [1, 1, 1], "échelle");
    if (echelle.some((c) => Math.abs(c) < 1e-4)) throw new Error("échelle : aucune composante nulle");

    const shapeGlb = await buildPrimitiveGlb({ forme: req.forme, params: req.params, couleur: req.couleur, materiau: req.materiau });

    if (req.mode === "nouvelle") {
      const baseSlug = (req.nom ?? req.forme).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32) || req.forme;
      const usedPieces = new Set(a.versions.map(pieceOf));
      let piece = baseSlug;
      for (let i = 2; usedPieces.has(piece); i++) piece = `${baseSlug}_${i}`;
      const hadAsm = !!a.assemblage;
      this.addAtelierGlbVersion(a, piece, shapeGlb, `Forme simple ajoutée par l'humain (${req.forme})`);
      const as = this.assemblageOf(a);
      if (!hadAsm && as.placements.length === 0) {
        for (const p of usedPieces) as.placements.push({ id: `${p}-1`, piece: p, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] });
      }
      as.placements.push({ id: `${piece}-1`, piece, position, rotation, echelle });
      this.renumberPlacements(a);
      as.parHumain = true;
      await this.rebuildAssemblage(a);
      await this.saveAtelier(a);
      this.event(null, "atelier", "info", `atelier ${a.id} : nouvelle sous-partie « ${piece} » (${req.forme})`);
      return a;
    }

    if (req.mode !== "ajouter" && req.mode !== "supprimer") throw new Error(`Mode de forme inconnu : ${String(req.mode)}`);
    const op = req.mode === "ajouter" ? "add" : "cut";
    const as = this.assemblageOf(a);
    const targets = new Map<string, Vec3[]>();
    if (req.cibles?.length) {
      for (const pid of req.cibles) {
        const pl = as.placements.find((x) => x.id === pid);
        if (!pl) throw new Error(`Sous-partie introuvable : ${pid}`);
        if (!targets.has(pl.piece)) targets.set(pl.piece, [pl.position, pl.rotation, pl.echelle]);
      }
    } else if (req.piece) {
      const pl = as.placements.find((x) => x.piece === req.piece);
      targets.set(req.piece, pl ? [pl.position, pl.rotation, pl.echelle] : [[0, 0, 0], [0, 0, 0], [1, 1, 1]]);
    }
    if (!targets.size) throw new Error("Choisis au moins une sous-partie cible.");

    const mShape = trs(position, quatXYZ(rotation), echelle);
    for (const [piece, [pos, rot, scl]] of targets) {
      const v = this.pieceVersion(a, piece);
      if (!v || !/\.glb$/i.test(v.fichier)) throw new Error(`La pièce « ${piece} » n'est pas un modèle .glb.`);
      const baseGlb = readFileSync(join(this.m.root, v.fichier));
      const mTarget = trs(pos, quatXYZ(rot), scl);
      const mLocal = mul(invMat4(mTarget), mShape);
      const localTool = bakeGlbTransform(shapeGlb, mLocal);
      const resGlb = await csgGlb(baseGlb, localTool, op);
      this.addAtelierGlbVersion(
        a,
        piece,
        resGlb,
        `${req.mode === "ajouter" ? "Ajout" : "Soustraction"} de forme (${req.forme}) par l'humain`,
      );
    }
    if (!as.placements.length) {
      for (const piece of targets.keys()) as.placements.push({ id: `${piece}-1`, piece, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] });
      this.renumberPlacements(a);
    }
    as.parHumain = true;
    await this.rebuildAssemblage(a);
    await this.saveAtelier(a);
    this.event(null, "atelier", "info", `atelier ${a.id} : forme ${req.forme} (${req.mode}) appliquée sur ${[...targets.keys()].join(", ")}`);
    return a;
  }

  /** Fusionne (add) ou découpe (cut) une sous-partie cible avec une autre sous-partie de l'assemblage. */
  async atelierBooleen(id: string, req: { op: "add" | "cut"; cibleId: string; outilId: string; retirerOutil?: boolean }) {
    const a = this.getAtelier(id);
    if (a.statut !== "en_cours") throw new Error(`Atelier ${id} : ${a.statut}`);
    if (req.op !== "add" && req.op !== "cut") throw new Error(`Opération booléenne inconnue : ${String(req.op)}`);
    if (!req.cibleId || !req.outilId || req.cibleId === req.outilId)
      throw new Error("Sélectionne deux sous-parties distinctes (cible et outil).");
    const as = this.assemblageOf(a);
    const pA = as.placements.find((x) => x.id === req.cibleId);
    const pB = as.placements.find((x) => x.id === req.outilId);
    if (!pA || !pB) throw new Error("Sous-parties introuvables dans l'assemblage.");
    const vA = this.pieceVersion(a, pA.piece);
    const vB = this.pieceVersion(a, pB.piece);
    if (!vA || !/\.glb$/i.test(vA.fichier) || !vB || !/\.glb$/i.test(vB.fichier))
      throw new Error("Les deux sous-parties doivent être des modèles .glb.");
    const glbA = readFileSync(join(this.m.root, vA.fichier));
    const glbB = readFileSync(join(this.m.root, vB.fichier));
    const mA = trs(pA.position, quatXYZ(pA.rotation), pA.echelle);
    const mB = trs(pB.position, quatXYZ(pB.rotation), pB.echelle);
    const mRel = mul(invMat4(mA), mB);
    const bakedB = bakeGlbTransform(glbB, mRel);
    const resGlb = await csgGlb(glbA, bakedB, req.op);
    this.addAtelierGlbVersion(a, pA.piece, resGlb, `${req.op === "add" ? "Fusion" : "Découpe"} booléenne avec ${pB.id}`);
    if (req.retirerOutil !== false) {
      as.placements = as.placements.filter((x) => x.id !== pB.id);
      this.renumberPlacements(a);
    }
    as.parHumain = true;
    await this.rebuildAssemblage(a);
    await this.saveAtelier(a);
    this.event(null, "atelier", "info", `atelier ${a.id} : ${req.op === "add" ? "fusion" : "découpe"} ${pA.id} ← ${pB.id}`);
    return a;
  }

  /** Prévisualise la simplification de maillage (gltfpack) avant validation de l'atelier. */
  async previewSimplifyAtelier(id: string, req: { version: number | null; ratio: number; agressif?: boolean }) {
    const a = this.getAtelier(id);
    let srcRel: string | null = null;
    if (req.version === null && a.assemblage?.placements.length) {
      if (!a.assemblage.fichier || !existsSync(join(this.m.root, a.assemblage.fichier))) await this.rebuildAssemblage(a);
      srcRel = a.assemblage.fichier;
    } else {
      const v = req.version ? a.versions.find((x) => x.n === req.version) : a.versions.at(-1);
      srcRel = v?.fichier ?? null;
    }
    if (!srcRel || !/\.glb$/i.test(srcRel)) throw new Error("Aucun modèle .glb à simplifier.");
    const inAbs = join(this.m.root, srcRel);
    const outAbs = join(this.m.factory.data, "atelier", a.id, "assemblage", "simplifie-apercu.glb");
    const stats = await simplifyGlbFile(inAbs, outAbs, { ratio: req.ratio, agressif: req.agressif, projectRoot: this.m.root });
    return { ...stats, fichier: relative(this.m.root, outAbs), source: srcRel };
  }

  /** Simplifie un .glb déjà dans le dépôt du jeu (prévisualisation ou application + commit). */
  async simplifyAsset(relPath: string, opts: { ratio: number; agressif?: boolean; preview?: boolean }) {
    if (!relPath || relPath.includes("..") || relPath.startsWith("/")) throw new Error(`Chemin invalide : ${relPath}`);
    if (!/^(game|assets_utilisateur)\//.test(relPath) || !/\.glb$/i.test(relPath))
      throw new Error("Seuls les fichiers .glb sous game/ ou assets_utilisateur/ peuvent être simplifiés.");
    const inAbs = join(this.m.root, relPath);
    if (!existsSync(inAbs)) throw new Error(`Asset introuvable : ${relPath}`);
    if (opts.preview) {
      const outAbs = join(this.m.factory.data, "cache", "simplifier-apercu.glb");
      const stats = await simplifyGlbFile(inAbs, outAbs, { ratio: opts.ratio, agressif: opts.agressif, projectRoot: this.m.root });
      return { ...stats, fichier: relative(this.m.root, outAbs) };
    }
    return this.mainLock.lock(async () => {
      const tmpAbs = `${inAbs}.tmp-simp.glb`;
      const stats = await simplifyGlbFile(inAbs, tmpAbs, { ratio: opts.ratio, agressif: opts.agressif, projectRoot: this.m.root });
      renameSync(tmpAbs, inAbs);
      await this.git.commitPaths(
        [relPath],
        `assets : simplification maillage ${basename(relPath)} (${stats.before.triangles} → ${stats.after.triangles} triangles)`,
      );
      this.event(null, "assets", "ok", `${basename(relPath)} simplifié : ${stats.before.triangles} → ${stats.after.triangles} triangles`);
      this.emitChanged();
      return { ...stats, path: relPath };
    });
  }

  /**
   * L'humain valide une version (ou l'assemblage) : commitée dans assets_utilisateur/atelier/, puis un ticket l'intègre.
   * `n` null : l'assemblage s'il y en a un, sinon la dernière version.
   */
  async validerAtelier(id: string, n: number | null, note: string | null, simplifier?: { ratio: number; agressif?: boolean } | null) {
    const a = this.getAtelier(id);
    if (a.statut !== "en_cours") throw new Error(`Atelier ${id} : ${a.statut}`);
    const slug = a.titre.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "asset";
    const destDir = join(this.m.root, "assets_utilisateur", "atelier", `${a.id}-${slug}`);
    const assemble = n === null && !!a.assemblage?.placements.length;
    if (assemble) return this.validerAssemblage(a, slug, destDir, note, simplifier);
    const v = n ? a.versions.find((x) => x.n === n) : a.versions.at(-1);
    if (!v) throw new Error("Aucune version à valider.");
    mkdirSync(destDir, { recursive: true });
    const copies: string[] = [];
    for (const f of [v.fichier, v.source, v.apercu]) {
      if (!f) continue;
      const dest = join(destDir, basename(f));
      copyFileSync(join(this.m.root, f), dest);
      copies.push(relative(this.m.root, dest));
    }
    let simpNote = "";
    const firstAbs = join(this.m.root, copies[0]!);
    if (simplifier && simplifier.ratio < 1 && /\.glb$/i.test(firstAbs)) {
      const tmp = `${firstAbs}.tmp-simp.glb`;
      const { before, after } = await simplifyGlbFile(firstAbs, tmp, { ratio: simplifier.ratio, agressif: simplifier.agressif, projectRoot: this.m.root });
      renameSync(tmp, firstAbs);
      simpNote = ` Maillage simplifié à ${Math.round(simplifier.ratio * 100)} % (${before.triangles} → ${after.triangles} triangles, ${Math.round(before.bytes / 1024)} → ${Math.round(after.bytes / 1024)} Ko).`;
    }
    await this.mainLock.lock(() => this.git.commitPaths(copies, `atelier ${a.id} : ${a.titre} (version ${v.n} validée)`));
    const fichier = copies[0];
    const source = v.source ? copies[1] : null;
    const label = a.assemblage ? `la version ${v.n} (pièce « ${pieceOf(v)} »)` : `la version ${v.n}`;
    return this.closeAtelier(a, v.n, note, copies, {
      contexte: `L'humain a validé dans l'atelier ${a.id} ${label} de « ${a.titre} » (${a.kind}) : ${fichier}${source ? ` (source : ${source})` : ""}.${simpNote}`,
      fichier: fichier!, source,
    });
  }

  /** Validation de l'assemblage : pièces retenues, textures, .glb fusionné, description et rendu Godot. */
  private async validerAssemblage(a: Atelier, slug: string, destDir: string, note: string | null, simplifier?: { ratio: number; agressif?: boolean } | null) {
    const as = a.assemblage!;
    await this.rebuildAssemblage(a);
    const renderErr = await this.renderAssemblage(a);
    mkdirSync(join(destDir, "pieces"), { recursive: true });
    mkdirSync(join(destDir, "textures"), { recursive: true });
    const copies: string[] = [];
    const copy = (from: string, to: string) => { copyFileSync(join(this.m.root, from), join(destDir, to)); copies.push(relative(this.m.root, join(destDir, to))); return to; };
    const glb = copy(as.fichier!, `${slug}.glb`);
    let simpNote = "";
    if (simplifier && simplifier.ratio < 1) {
      const glbAbs = join(destDir, glb);
      const tmp = `${glbAbs}.tmp-simp.glb`;
      const { before, after } = await simplifyGlbFile(glbAbs, tmp, { ratio: simplifier.ratio, agressif: simplifier.agressif, projectRoot: this.m.root });
      renameSync(tmp, glbAbs);
      simpNote = ` Maillage simplifié à ${Math.round(simplifier.ratio * 100)} % (${before.triangles} → ${after.triangles} triangles, ${Math.round(before.bytes / 1024)} → ${Math.round(after.bytes / 1024)} Ko).`;
    }
    if (!renderErr && as.apercu) copy(as.apercu, `${slug}.png`);
    const pieces: Record<string, { version: number; fichier: string; source: string | null }> = {};
    for (const piece of new Set(as.placements.map((p) => p.piece))) {
      const v = this.pieceVersion(a, piece)!;
      pieces[piece] = {
        version: v.n,
        fichier: copy(v.fichier, `pieces/${piece}${extname(v.fichier)}`),
        source: v.source ? copy(v.source, `pieces/${piece}${extname(v.source)}`) : null,
      };
    }
    const materiaux: Record<string, Reglage> = {};
    for (const [k, r] of Object.entries(as.materiaux)) {
      if (!as.placements.some((p) => k.startsWith(`${p.piece}/`))) continue;
      materiaux[k] = r.texture ? { ...r, texture: copy(r.texture, `textures/${basename(r.texture)}`) } : { ...r };
    }
    const desc = {
      titre: a.titre, atelier: a.id, fichier: glb,
      repere: "Godot : Y en haut, avant en −Z, mètres ; rotations en degrés, ordre XYZ",
      pieces, placements: as.placements, materiaux,
    };
    writeFileSync(join(destDir, "assemblage.json"), JSON.stringify(desc, null, 2) + "\n");
    copies.push(relative(this.m.root, join(destDir, "assemblage.json")));
    await this.mainLock.lock(() => this.git.commitPaths(copies, `atelier ${a.id} : ${a.titre} (assemblage r${as.rev} validé)`));
    const rel = (f: string) => relative(this.m.root, join(destDir, f));
    return this.closeAtelier(a, null, note, copies, {
      contexte:
        `L'humain a validé dans l'atelier ${a.id} l'ASSEMBLAGE de « ${a.titre} » : ${rel(glb)} (toutes les pièces fusionnées, ` +
        `matières et textures incluses).${simpNote} Pièces séparées dans ${rel("pieces/")} (${Object.keys(pieces).join(", ")}), placements et ` +
        `réglages dans ${rel("assemblage.json")} — à utiliser seulement si une pièce doit bouger dans le jeu (train rétractable, tourelle…).`,
      fichier: rel(glb), source: null,
    });
  }

  /** Ferme l'atelier validé : ticket d'intégration, fin de la copie de travail. */
  private async closeAtelier(a: Atelier, n: number | null, note: string | null, copies: string[], x: { contexte: string; fichier: string; source: string | null }) {
    const { fichier, source } = x;
    const t = this.tickets.create(
      {
        title: `${a.cible ? "Remplacer" : "Intégrer"} l'asset « ${a.titre} » (atelier ${a.id})`,
        type: this.m.tickets.types.some((y) => y.id === "asset") ? "asset" : "integration",
        status: "brouillon",
        priority: 2,
        milestone: null,
        labels: ["atelier"],
        files: a.cible ? [a.cible, ...(this.sourceOf(a.cible) ? [this.sourceOf(a.cible)!] : [])] : [],
        body: renderBody({
          contexte:
            x.contexte + `\nDemande d'origine : ${a.description}` + (a.usage ? `\nUsage dans le jeu : ${a.usage}` : "") + (note ? `\nNote de l'humain à la validation : ${note}` : ""),
          contrats: a.cible ? `Le fichier ${a.cible} garde son chemin et son nom : tout ce qui l'utilise continue de marcher.` : "À préciser par le pilote : chemin final dans game/assets/ et code ou scène qui l'utilise.",
          comportement: a.cible
            ? [
                `Remplace ${a.cible} par ${fichier}${source && this.sourceOf(a.cible) ? ` ; mets aussi la source ${source} à la place de ${this.sourceOf(a.cible)} et recompile avec godot_asset` : ""}.`,
                "Vérifie l'import Godot et l'aspect dans le jeu (capture d'un scénario où l'asset est visible).",
              ]
            : [
                `Copie ${fichier} dans le bon dossier de game/assets/${source ? ` (et sa source ${source} à côté des autres sources)` : ""}.`,
                a.usage ? `Branche-le dans le jeu : ${a.usage}.` : "Branche-le là où la conception le prévoit.",
                "Vérifie l'import et l'aspect dans le jeu (capture).",
              ],
          contraintes: ["Ne modifie pas l'asset validé : c'est la version choisie par l'humain."],
          criteres: ["tools/check.sh passe", "l'asset validé apparaît dans le jeu (capture)"],
          tests: ["capture d'un scénario où l'asset est visible"],
          pieces_jointes: copies,
        }),
      },
      "humain",
    );
    a.statut = "valide";
    a.ticketId = t.id;
    await this.saveAtelier(a);
    await this.git.removeWorktree(a.id, true).catch(() => {});
    this.event(t.id, "atelier", "ok", `atelier ${a.id} validé (${n ? `version ${n}` : "assemblage"}) : ticket ${t.id}`);
    return a;
  }

  async abandonnerAtelier(id: string) {
    const a = this.getAtelier(id);
    if (a.statut === "valide") throw new Error("Atelier déjà validé.");
    if (a.conversationId) await (await this.conversation(a.conversationId)).abort(ctx).catch(() => {});
    a.statut = "abandonne";
    await this.saveAtelier(a);
    await this.git.removeWorktree(a.id, true).catch(() => {});
    this.event(null, "atelier", "warn", `atelier ${a.id} abandonné`);
    return a;
  }

  /** Attente active de la fin de tous les runs (utilisé par le test de bout en bout). */
  async idle(timeoutMs: number) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (!this.allRuns().some((r) => r.status === "running")) return true;
      await sleep(1000);
    }
    return false;
  }

  /** Captures disponibles sur disque (fichiers servables). */
  static listPngs(dir: string) {
    return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".png")).map((f) => ({ path: join(dir, f), mtime: statSync(join(dir, f)).mtimeMs })) : [];
  }
}

export { PROVIDER };
