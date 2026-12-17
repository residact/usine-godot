// Maquette de l'API de l'usine (voir factory/API.md) pour développer l'interface web sans le vrai backend.
// Lancement : cd factory && npx tsx scripts/mock-api.ts   →  http://127.0.0.1:4899
// Hub : trois jeux (Trois Planètes en production, Le Jardin des brumes en conception, un troisième au dossier introuvable).
// MOCK_PROJET=<slug> choisit le projet ouvert au démarrage (défaut : jardin-des-brumes) ; MOCK_PROJET=aucun démarre sans projet.
// MOCK_MESURES=vides : /api/metrics sans inférence mesurée (usine fraîchement redémarrée). Assets réels de démonstration : scripts/mock-assets/.
import express, { type Request, type Response } from "express";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const PORT = Number(process.env.PORT || 4899);
const WEB = fileURLToPath(new URL("../web", import.meta.url));
const MARKED = fileURLToPath(new URL("../node_modules/marked/lib/marked.esm.js", import.meta.url));

/* ---------- Configuration ---------- */

const config = {
  statuses: [
    { id: "brouillon", label: "Brouillon", color: "#6b7280" },
    { id: "pret", label: "Prêt", color: "#3b82f6" },
    { id: "en_cours", label: "En cours", color: "#8b5cf6" },
    { id: "verification", label: "Vérification", color: "#06b6d4" },
    { id: "revue", label: "Revue", color: "#f59e0b" },
    { id: "test_humain", label: "Test humain", color: "#ec4899" },
    { id: "bloque", label: "Bloqué", color: "#ef4444" },
    { id: "termine", label: "Terminé", color: "#22c55e" },
    { id: "abandonne", label: "Abandonné", color: "#4b5563" },
  ],
  types: [
    { id: "code", label: "Code" }, { id: "contrat", label: "Contrat" }, { id: "asset", label: "Asset" },
    { id: "shader", label: "Shader" }, { id: "integration", label: "Intégration" }, { id: "correctif", label: "Correctif" },
    { id: "epic", label: "Epic" }, { id: "test_humain", label: "Test humain" }, { id: "architecture", label: "Architecture" },
  ],
  reviewers: [
    { id: "perimetre", label: "Périmètre", description: "Vérifie que seuls les fichiers autorisés sont modifiés." },
    { id: "api_godot", label: "API Godot", description: "Repère les API Godot 3, inexistantes ou mal utilisées." },
    { id: "tests", label: "Tests", description: "Vérifie que les critères d'acceptation sont couverts par des tests." },
    { id: "visuel", label: "Visuel", description: "Regarde les captures et les compare au comportement attendu." },
    { id: "perf", label: "Performance", description: "Allocations par image, boucles coûteuses, nœuds inutiles." },
  ],
};
const TP_MILESTONES = [
  { id: "J0", title: "Socle du projet" }, { id: "J1", title: "Planète et relief" }, { id: "J2", title: "Vol newtonien" },
  { id: "J3", title: "Caméra et contrôles" }, { id: "J4", title: "Trois planètes" },
];
const MODEL_LINK = { label: "Serveur de modèles", url: "http://127.0.0.1:8080/v1/models" };

/* ---------- Données ---------- */

const NOW = Date.now();
const MIN = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();
const body = (ctx: string, extra = "") => `## Contexte

${ctx}

## Contrats

- \`PlanetBody\` expose \`radius: float\`, \`mass: float\` et \`gravity_at(pos: Vector3) -> Vector3\`.

## Comportement attendu

${extra || "Le comportement décrit ci-dessus est observable dans la scène de test."}

## Contraintes

- Godot 4.4, GDScript typé, Jolt Physics.
- Rester dans les fichiers autorisés.

## Critères d'acceptation

- [ ] Le test headless passe (\`godot --headless -s tests/run.gd\`).
- [ ] Aucune erreur dans la sortie de Godot.
- [ ] Capture conforme au scénario.

## Tests attendus

- Test unitaire GDScript dans \`game/tests/\`.

## Pièces jointes

Aucune.
`;

type Any = any; // maquette : on reste souple

let seq = 21;
const T = (n: number, title: string, status: string, type: string, ms: string | null, labels: string[], extra: Partial<Any> = {}): Any => ({
  id: `T-${String(n).padStart(4, "0")}`, title, status, type, priority: 2, milestone: ms, labels, depends: [], files: [],
  parent: null, thinking: null, captures: [], attempts: 0, assignee: null,
  created: iso(NOW - (40 - n) * 60 * MIN), updated: iso(NOW - (16 - n) * 7 * MIN),
  body: body(`Ticket ${n} du jeu Trois Planètes : ${title.toLowerCase()}.`), path: `backlog/T-${String(n).padStart(4, "0")}.md`,
  blockedBy: [], run: null, ...extra,
});

const tickets: Any[] = [
  T(1, "Initialiser le projet Godot 4 avec Jolt Physics", "termine", "code", "J0", ["socle"], { attempts: 1, files: ["game/project.godot", "game/addons/"] }),
  T(2, "Contrat : interface PlanetBody (rayon, masse, gravité)", "termine", "contrat", "J0", ["physique"], { attempts: 1, priority: 1, files: ["game/scripts/planet/planet_body.gd"] }),
  T(3, "Scène de test headless et scénario de capture", "termine", "integration", "J0", ["tests", "outillage"], { attempts: 1, files: ["game/tests/", "tools/capture/"] }),
  T(4, "Relief planétaire : bruit sur sphère cubique (Terrain3D)", "termine", "code", "J1", ["relief"], { attempts: 2, depends: ["T-0002"], files: ["game/scripts/planet/terrain.gd", "game/tests/planet/"] }),
  T(5, "Valider le jalon J1 : relief planétaire", "test_humain", "test_humain", "J1", ["jalon"], { assignee: "humain", depends: ["T-0004", "T-0006", "T-0013"],
    body: "## Contexte\n\nFin du jalon J1. Lancer le jeu et survoler la planète.\n\n## Critères d'acceptation\n\n- [ ] Le relief est continu entre les faces du cube.\n- [ ] L'atmosphère est visible depuis l'orbite.\n- [ ] 60 images/s au sol.\n" }),
  T(6, "Shader d'atmosphère : diffusion de Rayleigh", "revue", "shader", "J1", ["rendu", "atmosphère"], { attempts: 1, priority: 1, thinking: "high",
    files: ["game/shaders/atmosphere.gdshader", "game/scripts/planet/atmosphere.gd", "game/tests/planet/test_atmosphere.gd"], captures: ["tools/capture/atmo_orbite.json"] }),
  T(7, "Vol newtonien : poussée, inertie et gravité de la planète", "en_cours", "code", "J2", ["physique", "vol"], { attempts: 1, priority: 1, depends: ["T-0002"], parent: "T-0016",
    files: ["game/scripts/flight/ship_controller.gd", "game/scripts/flight/thrusters.gd", "game/tests/flight/"],
    body: body("Le vaisseau doit obéir à la mécanique newtonienne : aucune friction dans le vide, la gravité de `PlanetBody` s'applique.",
      "- `Z`/`S` : poussée avant/arrière, `Q`/`D` : latéral, `Espace`/`Ctrl` : vertical.\n- Sans poussée, la vitesse est conservée (au frottement atmosphérique près).\n- La gravité suit `gravity_at()` à chaque pas physique.") }),
  T(8, "Freinage assisté selon le vecteur vitesse", "pret", "code", "J2", ["vol"], { depends: ["T-0007"], parent: "T-0016", files: ["game/scripts/flight/brake_assist.gd"] }),
  T(9, "HUD de vol : vitesse, altitude, vitesse verticale", "pret", "code", "J2", ["hud"], { priority: 3, parent: "T-0016", files: ["game/ui/hud/"] }),
  T(10, "Caméra orbitale lissée autour du vaisseau", "bloque", "code", "J3", ["caméra"], { attempts: 3, files: ["game/scripts/camera/orbit_camera.gd", "game/tests/camera/"] }),
  T(11, "Transition caméra cockpit / troisième personne", "brouillon", "code", "J3", ["caméra"], { depends: ["T-0010"] }),
  T(12, "Placer les trois planètes et leurs orbites", "brouillon", "code", "J4", ["système solaire"], { priority: 3 }),
  T(13, "Matériau de roche procédural (Material Maker)", "termine", "asset", "J1", ["matériaux"], { attempts: 1, files: ["game/materials/rock/"] }),
  T(14, "Planètes en voxels (Voxel Tools)", "abandonne", "code", "J1", ["relief"], { body: "Remplacé par Terrain3D (décision D-004)." }),
  T(15, "Drones de surface : comportement (LimboAI) et navigation (Recast)", "pret", "epic", "J4", ["ia", "drones"], { depends: ["T-0012"] }),
  T(16, "Epic : vol newtonien complet (poussée, freinage, HUD)", "pret", "epic", "J2", ["vol"], { priority: 1,
    body: "## Contexte\n\nRegroupe le vol du jalon J2 : contrôleur newtonien, freinage assisté, HUD.\n\n## Critères d'acceptation\n\n- [ ] Les trois tickets enfants sont terminés.\n" }),
  T(17, "Arbre de comportement des drones (LimboAI)", "brouillon", "code", "J4", ["ia", "drones"], { parent: "T-0015" }),
  T(18, "Navigation Recast sur le relief planétaire", "brouillon", "code", "J4", ["ia", "navigation"], { parent: "T-0015", depends: ["T-0017"] }),
  T(19, "Architecture du jeu : fondations, contrats, plan", "termine", "architecture", null, ["architecture"], { attempts: 1, priority: 1, thinking: "high",
    files: ["game/", "docs/architecture.md", "docs/plan.md"] }),
  T(20, "Correctif : couture visible au pôle nord", "pret", "correctif", "J1", ["correctif", "relief"], { parent: "T-0005", priority: 1,
    files: ["game/scripts/planet/terrain.gd", "game/tests/planet/test_terrain.gd"] }),
  T(21, "Mettre à jour docs/plan.md après J1", "brouillon", "integration", null, ["docs"], { priority: 3 }),
  T(23, "Architecture : mise à jour pour le cycle 2", "termine", "architecture", null, ["architecture"], { attempts: 1, priority: 1, created: iso(NOW - 19 * 24 * 60 * MIN), files: ["game/", "docs/architecture.md", "docs/plan.md"] }),
];
const byId = (id: string) => tickets.find((t) => t.id === id);

const gate = (name: string, ok: boolean, ms: number, excerpt: string, runId: string) =>
  ({ name, ok, durationMs: ms, excerpt, logPath: `.usine/logs/${runId.replace("#", "-")}/${name}.log` });
const OKGATES = (id: string) => [
  gate("import", true, 4200, "Godot 4.4.1 — import terminé, 0 erreur.", id),
  gate("check", true, 11800, "tests/run.gd : 24 tests, 24 réussis, 0 échec.", id),
  gate("perimetre", true, 90, "Tous les fichiers modifiés sont autorisés.", id),
  gate("captures", true, 9300, "2 captures produites.", id),
];
const mkRun = (tid: string, attempt: number, status: string, phase: string, startAgo: number, durMin: number | null, extra: Partial<Any> = {}): Any => {
  const id = `${tid}#${attempt}`;
  return {
    id, ticketId: tid, attempt, phase, status, startedAt: NOW - startAgo * MIN,
    endedAt: durMin == null ? null : NOW - startAgo * MIN + durMin * MIN, branch: `t/${tid}`,
    worktree: `/home/usine/worktrees/${tid}`, worker: { conversationId: 300 + Number(tid.slice(2)) * 10 + attempt, model: "qwen4-35b-a3b", thinking: "medium" },
    gates: [], scope: null, reviews: [], captures: [], error: null, tokens: { input: 48_000 + attempt * 9000, output: 6100 + attempt * 800 }, ...extra,
  };
};
const img = (name: string) => `/api/files?path=${encodeURIComponent(`.usine/captures/${name}.png`)}`;
const rv = (reviewer: string, status: string, verdict: string | null, summary: string | null, points: Any[], cid: number) =>
  ({ reviewer, label: config.reviewers.find((r) => r.id === reviewer)!.label, conversationId: cid, status, verdict, points, summary });

const runs: Any[] = [
  mkRun("T-0001", 1, "ok", "fini", 900, 14, { gates: OKGATES("T-0001#1"), scope: { changed: ["game/project.godot", "game/addons/jolt/jolt.gdextension"], outOfScope: [] } }),
  mkRun("T-0002", 1, "ok", "fini", 840, 9, { gates: OKGATES("T-0002#1"), scope: { changed: ["game/scripts/planet/planet_body.gd"], outOfScope: [] } }),
  mkRun("T-0003", 1, "ok", "fini", 800, 22, { gates: OKGATES("T-0003#1"), scope: { changed: ["game/tests/run.gd", "tools/capture/capture.gd"], outOfScope: [] } }),
  mkRun("T-0004", 1, "ko", "echec", 700, 31, {
    gates: [gate("import", true, 4100, "ok", "T-0004#1"), gate("check", false, 13200, "FAIL test_terrain.gd:42 — couture visible entre les faces +X et +Z (écart 0.84 m > 0.01 m)", "T-0004#1")],
    scope: { changed: ["game/scripts/planet/terrain.gd", "game/project.godot"], outOfScope: ["game/project.godot"] }, error: "check : 1 test échoue ; project.godot modifié hors périmètre",
  }),
  mkRun("T-0004", 2, "ok", "fini", 640, 26, { gates: OKGATES("T-0004#2"), scope: { changed: ["game/scripts/planet/terrain.gd", "game/tests/planet/test_terrain.gd"], outOfScope: [] },
    captures: [img("T-0004-orbite"), img("T-0004-sol")] }),
  mkRun("T-0013", 1, "ok", "fini", 500, 18, { gates: OKGATES("T-0013#1"), scope: { changed: ["game/materials/rock/rock.tres"], outOfScope: [] } }),
  ...[1, 2, 3].map((a) => mkRun("T-0010", a, "ko", "echec", 400 - a * 40, 24, {
    gates: [gate("import", true, 4000, "ok", `T-0010#${a}`), gate("check", false, 12100, `FAIL test_orbit_camera.gd — la caméra traverse le relief (3 tests échouent, essai ${a})`, `T-0010#${a}`)],
    scope: { changed: ["game/scripts/camera/orbit_camera.gd"], outOfScope: [] }, error: "check : 3 tests échouent (collision caméra/relief)",
  })),
  mkRun("T-0006", 1, "running", "relecture", 34, null, {
    gates: OKGATES("T-0006#1"),
    scope: { changed: ["game/shaders/atmosphere.gdshader", "game/scripts/planet/atmosphere.gd", "game/tests/planet/test_atmosphere.gd"], outOfScope: [] },
    captures: [img("T-0006-orbite"), img("T-0006-crepuscule")],
    reviews: [
      rv("perimetre", "done", "accepte", "3 fichiers modifiés, tous autorisés.", [{ ok: true, bloquant: false, texte: "Périmètre respecté" }], 201),
      rv("api_godot", "done", "correction", "Une API Godot 3 subsiste.", [
        { ok: false, bloquant: true, texte: "`hint_color` n'existe plus en Godot 4 : utiliser `source_color`.", fichier: "game/shaders/atmosphere.gdshader" },
        { ok: true, bloquant: false, texte: "`RenderingServer` correctement utilisé" }], 202),
      rv("tests", "running", null, null, [], 203),
      rv("visuel", "running", null, null, [], 204),
      rv("perf", "done", "accepte", "16 pas d'intégration par pixel : acceptable.", [
        { ok: true, bloquant: false, texte: "Pas d'allocation dans _process" },
        { ok: false, bloquant: false, texte: "Envisager une LUT pour la densité optique", fichier: "game/shaders/atmosphere.gdshader" }], 205),
    ],
  }),
  mkRun("T-0007", 1, "running", "travail", 6, null, { worker: { conversationId: 101, model: "qwen4-35b-a3b", thinking: "medium" } }),
];

/* ---------- Conversations ---------- */

const conversations = new Map<number, Any>();
const msg = (at: number, role: string, text: string, extra: Partial<Any> = {}) => ({ at, role, text, ...extra });

conversations.set(1, {
  conversationId: 1, role: "pilote", title: "Pilote de l'usine", busy: false, live: null, usage: { input: 412_000, output: 38_500 },
  messages: [
    msg(NOW - 300 * MIN, "system", "Tu es le pilote de l'usine. Tu découpes les idées en tickets au format ouvrier, tu réponds aux questions et tu traites les refus."),
    msg(NOW - 290 * MIN, "user", "Je veux pouvoir **voler autour de la planète** avec une vraie physique newtonienne."),
    msg(NOW - 289 * MIN, "assistant", "Je découpe en trois tickets :\n\n1. **T-0007** Vol newtonien (poussée, inertie, gravité)\n2. **T-0008** Freinage assisté\n3. **T-0009** HUD de vol\n\nT-0008 dépend de T-0007.",
      { thinking: "Le contrat PlanetBody existe (T-0002). Le vol doit l'utiliser. Le freinage dépend du contrôleur.", toolCalls: [{ id: "c1", name: "create_ticket", args: JSON.stringify({ title: "Vol newtonien", milestone: "J2", files: ["game/scripts/flight/"] }) }] }),
    msg(NOW - 289 * MIN, "tool", "T-0007 créé (statut prêt).", { tool: { callId: "c1", name: "create_ticket", isError: false } }),
  ],
});

const WORKER_SCRIPT: { text: string; thinking: string; tool: { name: string; args: Any; output: string } }[] = [
  { thinking: "Je lis d'abord le contrat PlanetBody pour connaître gravity_at().", text: "Je commence par lire le contrat de la planète.",
    tool: { name: "read", args: { path: "game/scripts/planet/planet_body.gd" }, output: "class_name PlanetBody\nextends Node3D\n\n@export var radius: float = 6000.0\n@export var mass: float = 5.9e15\n\nfunc gravity_at(pos: Vector3) -> Vector3:\n\tvar d := global_position - pos\n\treturn d.normalized() * G * mass / d.length_squared()" } },
  { thinking: "Le contrôleur sera un RigidBody3D avec custom_integrator pour maîtriser la gravité.", text: "J'écris le contrôleur du vaisseau avec un intégrateur personnalisé.",
    tool: { name: "write", args: { path: "game/scripts/flight/ship_controller.gd" }, output: "Fichier écrit (84 lignes)." } },
  { thinking: "Il faut un test : sans poussée, la vitesse orbitale est conservée.", text: "J'ajoute un test de conservation de la vitesse.",
    tool: { name: "write", args: { path: "game/tests/flight/test_inertia.gd" }, output: "Fichier écrit (41 lignes)." } },
  { thinking: "Je lance les tests headless.", text: "Je lance la suite de tests.",
    tool: { name: "bash", args: { command: "godot --headless -s tests/run.gd -- --filter flight" }, output: "test_inertia.gd ... ok\ntest_thrust.gd ... ok\n2 tests, 2 réussis" } },
];

conversations.set(101, {
  conversationId: 101, role: "ouvrier", title: "Ouvrier · T-0007 Vol newtonien", busy: true, usage: { input: 31_200, output: 2_400 },
  messages: [
    msg(NOW - 6 * MIN, "system", "Tu es un ouvrier de l'usine. Tu ne modifies que les fichiers autorisés du ticket."),
    msg(NOW - 6 * MIN, "user", "# T-0007 Vol newtonien\n\nFichiers autorisés :\n- `game/scripts/flight/ship_controller.gd`\n- `game/scripts/flight/thrusters.gd`\n- `game/tests/flight/`"),
  ],
  live: null,
});

function genericConversation(cid: number): Any {
  const reviewer = cid >= 201 && cid <= 205 ? config.reviewers[cid - 201] : null;
  const role = reviewer ? "relecteur" : "ouvrier";
  const c: Any = {
    conversationId: cid, role, title: reviewer ? `Relecteur ${reviewer.label} · T-0006` : `Ouvrier · conversation ${cid}`,
    busy: reviewer ? [203, 204].includes(cid) : false, live: null, usage: { input: 18_000, output: 1_900 },
    messages: [
      msg(NOW - 20 * MIN, "system", reviewer ? `Tu es le relecteur « ${reviewer.label} ». ${reviewer.description}` : "Tu es un ouvrier de l'usine."),
      msg(NOW - 19 * MIN, "user", "Relis le diff ci-joint et rends un verdict structuré."),
      msg(NOW - 18 * MIN, "assistant", "Je regarde le diff et les captures.", { toolCalls: [{ id: "r1", name: "read_diff", args: "{}" }] }),
      msg(NOW - 18 * MIN, "tool", "diff --git a/game/shaders/atmosphere.gdshader ...\n(+142 −0)",
        { tool: { callId: "r1", name: "read_diff", isError: false, images: reviewer?.id === "visuel" ? [img("T-0006-orbite")] : undefined } }),
    ],
  };
  if (c.busy) c.live = { text: "Analyse en cours des points de contrôle…", thinking: "Je compare la capture au comportement attendu.", tools: [] };
  conversations.set(cid, c);
  return c;
}

/* ---------- Timeline, état ---------- */

const timeline: Any[] = [];
/** Événement dans le fil du projet `b` (par défaut Trois Planètes) ; diffusé seulement si c'est le projet ouvert. */
const addEvent = (ticketId: string | null, kind: string, level: string, message: string, b: Bundle = tp) => {
  const ev = { at: Date.now(), ticketId, kind, level, message };
  b.timeline.push(ev);
  if (b.timeline.length > 500) b.timeline.shift();
  if (active() === b) for (const c of streamClients) sse(c, "timeline", ev);
  return ev;
};
[[null, "usine", "info", "Usine démarrée (parallélisme 2)"], ["T-0004", "controles", "error", "check échoue : couture entre les faces"],
  ["T-0004", "integration", "ok", "Fusionné dans main (essai 2)"], ["T-0010", "bloque", "error", "Échec après 3 tentatives"],
  ["T-0006", "relecture", "info", "5 relecteurs lancés"], ["T-0006", "relecture", "warn", "API Godot : correction demandée"],
  ["T-0007", "travail", "info", "Ouvrier démarré (qwen4-35b-a3b)"]].forEach((e, i) =>
  timeline.push({ at: NOW - (7 - i) * 4 * MIN, ticketId: e[0], kind: e[1], level: e[2], message: e[3] }));

const factory: Any = {
  paused: false, parallel: 2, running: ["T-0006", "T-0007"],
  model: { url: "http://127.0.0.1:8080/v1", ok: true, models: ["qwen4-35b-a3b", "qwen4-35b-a3b-vision"], error: null },
  pilot: { conversationId: 1, busy: false },
  metrics: { done: 5, failed: 4, firstTryRate: 0.67, medianMinutes: 18.5, tokensIn: 1_284_000, tokensOut: 96_300 },
};

function computeTickets(b: Bundle) {
  for (const t of b.tickets) {
    t.blockedBy = t.depends.filter((d: string) => b.tickets.find((x) => x.id === d)?.status !== "termine");
    const rs = b.runs.filter((r) => r.ticketId === t.id).sort((x, y) => y.attempt - x.attempt);
    t.run = rs[0] || null;
  }
  // Pause de l'usine : les runs en cours sont suspendus à leur phase (RunSummary.paused).
  for (const r of b.runs) r.paused = !!b.factory.paused && r.status === "running";
}

function milestonesOf(b: Bundle) {
  return b.milestones.map((m) => {
    const ts = b.tickets.filter((t) => t.milestone === m.id && t.status !== "abandonne");
    const done = ts.filter((t) => t.status === "termine").length;
    const status = ts.length && done === ts.length ? "valide" : ts.some((t) => t.status === "test_humain") ? "test_humain"
      : ts.some((t) => t.status !== "brouillon" && t.status !== "pret") ? "en_cours" : "a_venir";
    return { ...m, total: ts.length, done, status };
  });
}

function computed(): Any {
  const b = active();
  if (!b) return { project: null, projects: projectsView(), conception: null, factory: null, tickets: [], runs: [], milestones: [], timeline: [] };
  computeTickets(b);
  const { tickets, runs, factory, timeline } = b;
  const milestones = milestonesOf(b);
  return {
    project: projectInfo(b, true), projects: projectsView(), conception: conceptionView(b),
    factory, tickets, runs: runs.slice(-50), milestones, timeline: timeline.slice(-200),
  };
}

/* ---------- SSE ---------- */

const streamClients = new Set<Response>();
const convClients = new Map<number, Set<Response>>();
function sse(res: Response, event: string, data: unknown) { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }
function openSse(req: Request, res: Response) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.write(": ok\n\n");
}
let broadcastTimer: NodeJS.Timeout | null = null;
function changed() {
  if (broadcastTimer) return;
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null;
    const s = computed();
    for (const c of streamClients) sse(c, "state", s);
  }, 300);
}
setInterval(() => { const s = computed(); for (const c of streamClients) sse(c, "state", s); }, 15_000);
function pushConv(cid: number) {
  const c = conversations.get(cid);
  for (const res of convClients.get(cid) || []) sse(res, "view", c);
}
const touch = (t: Any) => { t.updated = new Date().toISOString(); };

/* ---------- Simulation ---------- */

let step = 0, charPos = 0;
setInterval(() => {
  const run = runs.find((r) => r.worker.conversationId === 101 && r.status === "running");
  if (!run || factory.paused || active() !== tp) return;
  const conv = conversations.get(101);
  const s = WORKER_SCRIPT[step % WORKER_SCRIPT.length];
  charPos += 14;
  conv.busy = true;
  conv.live = {
    thinking: s.thinking.slice(0, charPos), text: s.text.slice(0, Math.max(0, charPos - s.thinking.length)),
    tools: charPos > s.thinking.length + s.text.length ? [{ name: s.tool.name, args: JSON.stringify(s.tool.args), output: charPos > s.thinking.length + s.text.length + 40 ? s.tool.output : "" }] : [],
  };
  conv.usage.output += 14;
  if (charPos > s.thinking.length + s.text.length + 60) {
    const id = `w${Date.now()}`;
    conv.messages.push(msg(Date.now(), "assistant", s.text, { thinking: s.thinking, toolCalls: [{ id, name: s.tool.name, args: JSON.stringify(s.tool.args) }] }));
    conv.messages.push(msg(Date.now(), "tool", s.tool.output, { tool: { callId: id, name: s.tool.name, isError: false } }));
    conv.live = null;
    conv.usage.input += 2400;
    run.tokens.input += 2400; run.tokens.output += 300;
    step++; charPos = 0;
    addEvent(run.ticketId, "outil", "info", `Ouvrier : ${s.tool.name} ${Object.values(s.tool.args)[0]}`);
    if (step % WORKER_SCRIPT.length === 0) advance(run);
    changed();
  }
  pushConv(101);
}, 1000);

function advance(run: Any) {
  const t = byId(run.ticketId);
  const order = ["travail", "controles", "relecture", "integration", "fini"];
  const next = order[order.indexOf(run.phase) + 1] || "fini";
  run.phase = next;
  if (next === "controles") { t.status = "verification"; run.gates = OKGATES(run.id); run.scope = { changed: t.files.filter((f: string) => !f.endsWith("/")), outOfScope: [] }; }
  if (next === "relecture") {
    t.status = "revue";
    run.reviews = config.reviewers.map((r, i) => rv(r.id, "done", "accepte", "Rien à signaler.", [{ ok: true, bloquant: false, texte: "Conforme" }], 400 + i));
  }
  if (next === "fini") {
    run.status = "ok"; run.endedAt = Date.now(); t.status = "termine"; t.attempts = run.attempt;
    factory.running = factory.running.filter((id: string) => id !== t.id);
    factory.metrics.done++;
    addEvent(t.id, "integration", "ok", `Fusionné dans main (essai ${run.attempt})`);
    const nextT = tickets.find((x) => x.status === "pret" && x.depends.every((d: string) => byId(d)?.status === "termine") && x.type !== "epic");
    if (nextT) startRun(nextT);
  } else addEvent(t.id, next, "info", `Phase : ${next}`);
  touch(t);
}

function startRun(t: Any) {
  const attempt = runs.filter((r) => r.ticketId === t.id).length + 1;
  t.status = "en_cours"; t.attempts = attempt; touch(t);
  const r = mkRun(t.id, attempt, "running", "travail", 0, null, { worker: { conversationId: 101, model: "qwen4-35b-a3b", thinking: "medium" }, tokens: { input: 0, output: 0 } });
  r.startedAt = Date.now();
  runs.push(r);
  factory.running.push(t.id);
  const conv = conversations.get(101);
  conv.title = `Ouvrier · ${t.id} ${t.title}`;
  conv.messages = conv.messages.slice(0, 1).concat([msg(Date.now(), "user", `# ${t.id} ${t.title}\n\n${t.body}`)]);
  step = 0; charPos = 0;
  addEvent(t.id, "travail", "info", "Ouvrier démarré (qwen4-35b-a3b)");
}

const AMBIENT: [string | null, string, string, string][] = [
  ["T-0006", "relecture", "info", "Relecteur Tests : lecture de test_atmosphere.gd"],
  ["T-0006", "relecture", "info", "Relecteur Visuel : analyse de la capture orbite"],
  [null, "modele", "info", "Serveur de modèles : 2 requêtes en cours"],
  ["T-0007", "travail", "info", "Ouvrier : 2 fichiers modifiés"],
  [null, "pilote", "info", "Pilote : backlog relu, rien à découper"],
  ["T-0010", "bloque", "warn", "En attente d'une décision humaine"],
];
let amb = 0;
setInterval(() => {
  if (active() !== tp) return;
  const a = AMBIENT[amb++ % AMBIENT.length];
  addEvent(a[0], a[1], a[2], a[3]);
  changed();
}, 3000);

/* ---------- Hub : projets ---------- */

type Phase = "conception" | "validation_conception" | "architecture" | "production";
type Bundle = {
  slug: string; name: string; description: string; dir: string; createdAt: number; present: boolean;
  phase: Phase;
  tickets: Any[]; runs: Any[]; factory: Any; timeline: Any[];
  milestones: { id: string; title: string }[];
  /** État de conception (ProjectState + jalons détaillés + références). */
  c: {
    conversationId: number | null; questions: Any | null; assets: Any[]; submittedAt: number | null; approvedAt: number | null;
    rejections: string[]; architectureTicket: string | null; jalons: Any[]; references: string[];
    cycle: number; cycles: { n: number; intent: string; startedAt: number; approvedAt: number | null; architectureTicket?: string | null }[]; lockedMilestones: string[];
    /** Cycle d'origine de chaque jalon (1 par défaut). */
    milestoneCycles: Record<string, number>;
  };
  /** Personnel (extrait de usine.yaml) : rôles, limites. */
  staff: Any;
  /** Fichiers texte du dépôt (sections de conception, références) et fichiers envoyés (assets_utilisateur/). */
  files: Map<string, string>;
  uploads: Map<string, { type: string; data: Buffer }>;
};

const SECTIONS = [
  ["pitch", "Pitch et intention"], ["gameplay", "Gameplay"], ["monde", "Monde et décor"],
  ["personnages", "Personnages, ennemis, objets"], ["direction_artistique", "Direction artistique"], ["assets", "Assets"],
  ["interface", "Interface"], ["audio", "Audio"], ["technique", "Choix techniques"], ["perimetre", "Périmètre et risques"],
] as const;
const sectionPath = (id: string) => {
  const i = SECTIONS.findIndex((s) => s[0] === id);
  return `docs/conception/${String(i + 1).padStart(2, "0")}-${id.replace(/_/g, "-")}.md`;
};
const sectionsOf = (b: Bundle) => SECTIONS.map(([id, titre]) => {
  const content = b.files.get(sectionPath(id)) ?? "";
  return { id, titre, path: sectionPath(id), chars: content.length, done: content.trim().length >= 300 };
});

/** Texte Markdown plausible d'une section (≥ 300 caractères). */
function sectionText(b: Bundle, id: string, titre: string, lead: string) {
  return `# ${titre}\n\n${lead}\n\n## Décisions\n\n- Ce choix découle de l'entretien avec l'humain et des documents de référence.\n` +
    `- Il reste cohérent avec le pitch de « ${b.name} » : ${b.description || "jeu en cours de conception"}.\n` +
    `- Les chiffres (tailles, durées, vitesses) sont donnés en unités du jeu : 1 unité = 1 mètre.\n\n` +
    `## Critères vérifiables\n\n- [ ] Observable dans une scène de test dédiée.\n- [ ] Capture d'écran de référence produite par l'usine.\n`;
}

function problemsOf(b: Bundle) {
  if (b.phase !== "conception") return [];
  const p: string[] = [];
  for (const s of sectionsOf(b)) if (!s.done) p.push(`section « ${s.titre} » ${s.chars ? "trop courte (300 caractères minimum)" : "pas écrite"} (ecrire_section ${s.id})`);
  if (b.c.jalons.length < 2) p.push("jalons : au moins 2 (definir_jalons), le premier jouable le plus tôt possible");
  for (const j of b.c.jalons) if (!j.sortie?.length) p.push(`jalon ${j.id} : critères de sortie manquants`);
  for (const a of b.c.assets) if (a.obligatoire && !a.decision) p.push(`asset « ${a.id} » : l'humain n'a pas encore répondu`);
  if (b.c.questions) p.push("des questions attendent encore la réponse de l'humain");
  return p;
}

const stripDir = (prefix: string, paths: string[]) => paths.filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
/** Vue des cycles (même calcul que cyclesView() du serveur) : état, jalons, tickets, progression. */
const NOT_WORK = ["epic", "architecture", "test_humain"];
function cyclesView(b: Bundle) {
  const cur = b.c.cycle ?? 1;
  const msCycle = (id: string) => b.c.milestoneCycles[id] ?? 1;
  const ms = milestonesOf(b);
  const cycleOfTicket = (t: Any) => {
    if (t.milestone) return msCycle(t.milestone);
    const arch = b.c.cycles.find((c) => c.architectureTicket === t.id);
    if (arch) return arch.n;
    const created = Date.parse(t.created);
    return [...b.c.cycles].reverse().find((c) => created >= c.startedAt)?.n ?? 1;
  };
  return b.c.cycles.map((c) => {
    const milestones = ms.filter((x) => msCycle(x.id) === c.n).map((x) => x.id);
    const tickets = b.tickets.filter((t) => cycleOfTicket(t) === c.n);
    const work = tickets.filter((t) => !NOT_WORK.includes(t.type));
    const allValid = milestones.length > 0 && milestones.every((id) => ms.find((x) => x.id === id)?.status === "valide");
    const etat = c.n === cur && b.phase !== "production" ? b.phase : allValid ? "termine" : "production";
    return {
      n: c.n, intent: c.intent, startedAt: c.startedAt || null, approvedAt: c.approvedAt, architectureTicket: c.architectureTicket ?? null,
      courant: c.n === cur, etat, milestones, tickets: tickets.map((t) => t.id),
      progress: { done: work.filter((t) => t.status === "termine").length, total: work.filter((t) => t.status !== "abandonne").length },
    };
  });
}

function conceptionView(b: Bundle) {
  return {
    phase: b.phase, conversationId: b.c.conversationId, sections: sectionsOf(b), jalons: b.c.jalons, questions: b.c.questions,
    assets: b.c.assets, problemes: problemsOf(b), submittedAt: b.c.submittedAt, approvedAt: b.c.approvedAt, rejections: b.c.rejections,
    architectureTicket: b.c.architectureTicket, references: b.c.references,
    fichiers: stripDir("assets_utilisateur/", [...b.uploads.keys()]),
    cycle: b.c.cycle, cycles: cyclesView(b), lockedMilestones: b.c.lockedMilestones,
    milestoneCycles: Object.fromEntries(b.milestones.map((m) => [m.id, b.c.milestoneCycles[m.id] ?? 1])),
  };
}

/* ---------- Personnel (GET/PUT /api/staff) ---------- */

const THINKING = ["off", "minimal", "low", "medium", "high", "xhigh"];
const STAFF_ROLES = ["pilote", "concepteur", "ouvrier", "relecteur"];
const AVAILABLE = ["qwen4-35b-a3b", "qwen4-35b-a3b-vision", "qwen4-8b-instruct"];
function newStaff(): Any {
  return {
    contextWindow: 131_072, maxTokens: 16_384, pilotCompactAt: 96_000, keepRecentTokens: 24_000,
    maxLlmConcurrency: 3, maxAttempts: 3, workerTimeoutMin: 30, reviewerTimeoutMin: 12,
    roles: { pilote: { model: "qwen4-35b-a3b", thinking: "medium" }, concepteur: { model: "qwen4-35b-a3b", thinking: "high" },
      ouvrier: { model: "qwen4-35b-a3b", thinking: "medium" }, relecteur: { model: "qwen4-35b-a3b-vision", thinking: "low" } },
  };
}
function staffView(b: Bundle): Any {
  const st = b.staff;
  const conv = (cid: number | null) => (cid != null ? conversations.get(cid) : null);
  const pilot = conv(b.factory.pilot.conversationId);
  const concepteur = conv(b.c.conversationId);
  const runsIn = b.runs.reduce((a, r) => a + (r.tokens?.input || 0), 0);
  const runsOut = b.runs.reduce((a, r) => a + (r.tokens?.output || 0), 0);
  const reviews = b.runs.reduce((a, r) => a + (r.reviews?.length || 0), 0);
  return {
    endpoint: b.factory.model.url, available: AVAILABLE, modelOk: b.factory.model.ok, vision: true,
    contextWindow: st.contextWindow, maxTokens: st.maxTokens, pilotCompactAt: st.pilotCompactAt, keepRecentTokens: st.keepRecentTokens,
    parallel: b.factory.parallel, maxLlmConcurrency: st.maxLlmConcurrency ?? 3, maxAttempts: st.maxAttempts, workerTimeoutMin: st.workerTimeoutMin, reviewerTimeoutMin: st.reviewerTimeoutMin,
    roles: STAFF_ROLES.map((role) => ({ role, model: st.roles[role].model, thinking: st.roles[role].thinking,
      maxTokens: st.roles[role].maxTokens ?? st.maxTokens, maxTokensOwn: st.roles[role].maxTokens ?? null,
      conversations: role === "pilote" ? 1 : role === "concepteur" ? (b.c.conversationId != null ? 1 : 0) : role === "ouvrier" ? b.runs.length : reviews })),
    specialites: [{ type: "contrat", thinking: "high" }, { type: "shader", thinking: "high" }, { type: "asset", thinking: "low" }, { type: "correctif", thinking: "medium" }],
    reviewers: config.reviewers.map((r) => ({ id: r.id, label: r.label })),
    usage: {
      pilote: pilot?.usage ?? { input: 0, output: 0 }, concepteur: concepteur?.usage ?? { input: 0, output: 0 },
      ouvriers: { input: runsIn, output: runsOut }, runs: b.runs.length,
    },
  };
}
/** Valide tout le corps avant d'appliquer (comme le vrai serveur) ; renvoie un message d'erreur ou null. */
function applyStaff(b: Bundle, body: Any): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "Corps attendu : objet JSON";
  const NUMS: Record<string, [number, number]> = {
    contextWindow: [4096, 2_000_000], maxTokens: [256, 1_000_000], pilotCompactAt: [1024, 2_000_000],
    parallel: [1, 8], maxLlmConcurrency: [1, 16], maxAttempts: [1, 10], workerTimeoutMin: [1, 240], reviewerTimeoutMin: [1, 240],
  };
  for (const k of Object.keys(body)) if (k !== "roles" && !(k in NUMS)) return `Champ inconnu : ${k}`;
  const next: Any = { ...b.staff, roles: Object.fromEntries(Object.entries(b.staff.roles).map(([k, v]) => [k, { ...(v as Any) }])), parallel: b.factory.parallel };
  for (const [k, [lo, hi]] of Object.entries(NUMS)) {
    if (!(k in body)) continue;
    const v = body[k];
    if (!Number.isInteger(v) || v < lo || v > hi) return `${k} : entier entre ${lo} et ${hi} attendu (reçu ${JSON.stringify(v)})`;
    next[k] = v;
  }
  if (body.roles !== undefined) {
    if (!body.roles || typeof body.roles !== "object") return "roles : objet { rôle: { model?, thinking? } } attendu";
    for (const [role, v] of Object.entries(body.roles as Any)) {
      if (!STAFF_ROLES.includes(role)) return `Rôle inconnu : ${role}`;
      const x = v as Any;
      if ("model" in x && (typeof x.model !== "string" || !x.model.trim())) return `${role} : modèle vide`;
      if ("thinking" in x && !THINKING.includes(x.thinking)) return `${role} : réflexion « ${x.thinking} » inconnue (${THINKING.join(", ")})`;
      if ("maxTokens" in x && x.maxTokens !== null && (!Number.isInteger(x.maxTokens) || x.maxTokens < 1024 || x.maxTokens > 262_144))
        return `${role} : maxTokens entre 1024 et 262144, ou null pour la limite globale (reçu ${JSON.stringify(x.maxTokens)})`;
      Object.assign(next.roles[role], "model" in x ? { model: x.model.trim() } : {}, "thinking" in x ? { thinking: x.thinking } : {},
        "maxTokens" in x ? { maxTokens: x.maxTokens } : {});
    }
  }
  for (const role of STAFF_ROLES) {
    const m = next.roles[role].maxTokens;
    if (m != null && m * 2 > next.contextWindow) return `${role} : maxTokens × 2 (${m * 2}) doit rester ≤ contextWindow (${next.contextWindow})`;
  }
  if (next.maxTokens * 2 > next.contextWindow) return `maxTokens × 2 (${next.maxTokens * 2}) doit rester ≤ contextWindow (${next.contextWindow})`;
  if (next.pilotCompactAt > next.contextWindow - next.maxTokens) return `pilotCompactAt (${next.pilotCompactAt}) doit rester ≤ contextWindow − maxTokens (${next.contextWindow - next.maxTokens})`;
  if (next.pilotCompactAt <= next.keepRecentTokens) return `pilotCompactAt doit dépasser keepRecentTokens (${next.keepRecentTokens})`;
  b.factory.parallel = next.parallel;
  delete next.parallel;
  b.staff = next;
  return null;
}

let nextCid = 500;
function newFactory(pilotCid: number): Any {
  return {
    paused: false, parallel: 2, running: [],
    model: { url: "http://127.0.0.1:8080/v1", ok: true, models: ["qwen4-35b-a3b", "qwen4-35b-a3b-vision"], error: null },
    pilot: { conversationId: pilotCid, busy: false },
    metrics: { done: 0, failed: 0, firstTryRate: null, medianMinutes: null, tokensIn: 0, tokensOut: 0 },
  };
}
function pilotConversation(cid: number, name: string) {
  conversations.set(cid, {
    conversationId: cid, role: "pilote", title: `Pilote · ${name}`, busy: false, live: null, usage: { input: 0, output: 0 },
    messages: [msg(Date.now() - 60 * MIN, "system", "Tu es le pilote de l'usine. Tu attends que la conception soit approuvée pour découper les jalons en tickets.")],
  });
}
function concepteurConversation(cid: number, b: Bundle, messages: Any[]) {
  conversations.set(cid, {
    conversationId: cid, role: "concepteur", title: `Concepteur · ${b.name}`, busy: false, live: null, usage: { input: 64_000, output: 7_200 },
    messages: [msg(b.createdAt, "system", "Tu es le concepteur de l'usine. Tu interroges l'humain (formulaires, demandes d'assets) et tu écris docs/conception/ section par section."),
      ...messages],
  });
}
const placeholderUpload = (name: string) => ({ type: "image/svg+xml", data: Buffer.from(fakeImage(`assets_utilisateur/${name}`)) });

function newBundle(o: { slug: string; name: string; description: string; dir: string; phase: Phase; createdAt?: number; present?: boolean }): Bundle {
  const pilot = nextCid++;
  pilotConversation(pilot, o.name);
  return {
    ...o, createdAt: o.createdAt ?? Date.now(), present: o.present ?? true,
    tickets: [], runs: [], factory: newFactory(pilot), timeline: [], milestones: [],
    c: { conversationId: null, questions: null, assets: [], submittedAt: null, approvedAt: null, rejections: [], architectureTicket: null, jalons: [], references: [],
      cycle: 1, cycles: [{ n: 1, intent: o.description || "Création du jeu", startedAt: o.createdAt ?? Date.now(), approvedAt: null, architectureTicket: null }], lockedMilestones: [], milestoneCycles: {} },
    files: new Map(), uploads: new Map(), staff: newStaff(),
  };
}

/* Trois Planètes : le projet historique, en production (données ci-dessus). */
const tp: Bundle = {
  slug: "trois-planetes", name: "Trois Planètes", description: "Exploration spatiale newtonienne de trois planètes, sous Godot 4.",
  dir: "/home/usine/DEV/jeux/trois-planetes", createdAt: NOW - 30 * 24 * 60 * MIN, present: true, phase: "production",
  tickets, runs, factory, timeline, milestones: TP_MILESTONES,
  c: {
    conversationId: 40, questions: null, submittedAt: NOW - 29 * 24 * 60 * MIN, approvedAt: NOW - 29 * 24 * 60 * MIN + 40 * MIN,
    rejections: ["Le vol doit être newtonien dès J2, pas « arcade » : reprends la section Gameplay."], architectureTicket: "T-0019",
    // Deux cycles : le socle (terminé), puis planètes, vol et drones (en production).
    cycle: 2, lockedMilestones: [],
    cycles: [
      { n: 1, intent: "Création du jeu : le socle d'une exploration spatiale newtonienne.", startedAt: NOW - 30 * 24 * 60 * MIN, approvedAt: NOW - 29 * 24 * 60 * MIN + 40 * MIN, architectureTicket: "T-0019" },
      { n: 2, intent: "Planètes, vol newtonien et drones de surface", startedAt: NOW - 20 * 24 * 60 * MIN, approvedAt: NOW - 19 * 24 * 60 * MIN, architectureTicket: "T-0023" },
    ],
    milestoneCycles: { J0: 1, J1: 2, J2: 2, J3: 2, J4: 2 },
    jalons: TP_MILESTONES.map((m) => ({ ...m, objectif: `Livrer « ${m.title} » jouable.`, sortie: ["Scène de démonstration jouable", "Tests headless au vert"] })),
    references: ["notes-vision.md"],
    assets: [{ id: "vaisseau", categorie: "modele_3d", description: "Vaisseau du joueur, 12 m, silhouette massive", usage: "Vue troisième personne et cockpit", obligatoire: true, decision: "generer", fichiers: [], note: "Style industriel, pas de chrome" }],
  },
  files: new Map(), uploads: new Map([["assets_utilisateur/planete-ref.png", placeholderUpload("planete-ref.png")]]),
  staff: newStaff(),
};
for (const [id, titre] of SECTIONS) tp.files.set(sectionPath(id), sectionText(tp, id, titre, `Section « ${titre} » de Trois Planètes, approuvée.`));
tp.files.set("docs/reference/notes-vision.md", "# Notes de vision\n\nTrois planètes, une étoile, un vaisseau. Pas de friction dans le vide.\n");
concepteurConversation(40, tp, [
  msg(NOW - 29 * 24 * 60 * MIN, "assistant", "Conception soumise : 10 sections, 5 jalons. L'humain l'a approuvée."),
]);

/* Le Jardin des brumes : en conception, un formulaire de 4 questions et 3 demandes d'assets en attente. */
const jdb = newBundle({
  slug: "jardin-des-brumes", name: "Le Jardin des brumes",
  description: "Jeu contemplatif : un robot jardinier restaure un jardin suspendu dans la brume.",
  dir: "/home/usine/DEV/jeux/jardin-des-brumes", phase: "conception", createdAt: NOW - 50 * MIN,
});
jdb.c.conversationId = 50;
jdb.c.references = ["notes-jardin.md", "croquis/serre.png"];
jdb.files.set("docs/reference/notes-jardin.md", "# Notes\n\n- Un robot jardinier, lent et attachant.\n- La brume monte et descend avec l'heure du jour.\n- Pas de combat.\n");
jdb.uploads.set("assets_utilisateur/brume-matin.jpg", placeholderUpload("brume-matin.jpg"));
jdb.files.set(sectionPath("pitch"), sectionText(jdb, "pitch", "Pitch et intention",
  "Un petit robot jardinier se réveille dans un jardin suspendu, englouti par la brume. Le joueur replante, taille, irrigue : " +
  "chaque parcelle restaurée fait reculer la brume et révèle un morceau du jardin. Émotion visée : la sérénité, le plaisir de voir renaître."));
jdb.files.set(sectionPath("gameplay"), sectionText(jdb, "gameplay", "Gameplay",
  "Boucle de 30 s : repérer une plante fanée, l'arroser ou la tailler. Boucle de 5 min : restaurer une parcelle et dissiper sa brume. " +
  "Boucle d'une heure : ouvrir une nouvelle terrasse du jardin. Contrôles : ZQSD pour se déplacer, clic gauche pour l'outil, molette pour changer d'outil."));
jdb.files.set(sectionPath("monde"), "# Monde et décor\n\nTerrasses suspendues reliées par des passerelles. À définir : l'échelle exacte.\n");
jdb.c.jalons = [
  { id: "J1", title: "Une parcelle jouable", objectif: "Le robot se déplace, arrose et la brume recule sur une parcelle.", sortie: ["Déplacement fluide à 60 images/s", "La brume recule quand la parcelle est restaurée"] },
  { id: "J2", title: "Le jardin complet", objectif: "Trois terrasses, cycle jour/nuit, musique." },
];
jdb.c.questions = {
  intro: "Quelques choix structurants avant d'écrire **Monde**, **Interface** et **Technique**.",
  askedAt: NOW - 4 * MIN,
  items: [
    { id: "camera", question: "Quelle caméra pour suivre le robot ?", type: "choix",
      options: ["Troisième personne (épaule)", "Vue isométrique fixe", "Première personne"],
      recommande: "Troisième personne (épaule) : on voit le robot jardiner et la brume autour de lui.", aide: "La caméra conditionne les contrôles et la lisibilité de la brume." },
    { id: "saisons", question: "Quelles saisons dans la première version ?", type: "choix_multiple",
      options: ["Printemps", "Été", "Automne", "Hiver"], recommande: "Printemps et Automne : deux ambiances contrastées suffisent pour commencer.", aide: null },
    { id: "duree", question: "Durée visée d'une partie complète, en minutes ?", type: "nombre", options: null,
      recommande: "90 minutes, pour finir la première version en une soirée.", aide: "Sert à dimensionner le nombre de terrasses et de plantes." },
    { id: "danger", question: "Le robot peut-il être en danger (chute, brume toxique) ?", type: "oui_non", options: null,
      recommande: "Non : le jeu reste contemplatif, sans échec possible.", aide: null },
  ],
};
jdb.c.assets = [
  { id: "robot_jardinier", categorie: "modele_3d", description: "Le robot jardinier (personnage joueur), 1,2 m, silhouette ronde, un arrosoir intégré",
    usage: "Personnage joueur, visible en permanence en troisième personne", obligatoire: true, decision: null, fichiers: [], note: null },
  { id: "musique_ambiance", categorie: "musique", description: "Nappe d'ambiance calme, 3 à 4 minutes, en boucle",
    usage: "Fond sonore du jardin, varie avec la brume", obligatoire: false, decision: null, fichiers: [], note: null },
  { id: "palette_reference", categorie: "image_reference", description: "Une ou deux images d'ambiance : brume, lumière dorée du matin",
    usage: "Guide la direction artistique et les shaders de brume", obligatoire: false, decision: "fichier", fichiers: ["assets_utilisateur/brume-matin.jpg"], note: "Photo prise en Auvergne" },
];
concepteurConversation(50, jdb, [
  msg(NOW - 50 * MIN, "user", "Nouveau projet : « Le Jardin des brumes ». L'humain a fourni des documents de référence (docs/reference/) : lis-les TOUS d'abord.\n- docs/reference/notes-jardin.md\n- docs/reference/croquis/serre.png\n\nCommence l'entretien."),
  msg(NOW - 49 * MIN, "assistant", "Je lis d'abord tes notes et le croquis de la serre.", { toolCalls: [{ id: "k1", name: "read", args: JSON.stringify({ path: "docs/reference/notes-jardin.md" }) }] }),
  msg(NOW - 49 * MIN, "tool", "# Notes\n\n- Un robot jardinier, lent et attachant.\n- La brume monte et descend avec l'heure du jour.\n- Pas de combat.", { tool: { callId: "k1", name: "read", isError: false } }),
  msg(NOW - 40 * MIN, "assistant", "Tes notes suffisent pour écrire le **pitch** et le **gameplay**. J'ai aussi défini deux jalons.",
    { thinking: "Pas de combat : la boucle repose sur la restauration. Le premier jalon doit être jouable vite.",
      toolCalls: [{ id: "k2", name: "ecrire_section", args: JSON.stringify({ section: "pitch" }) }, { id: "k3", name: "ecrire_section", args: JSON.stringify({ section: "gameplay" }) }] }),
  msg(NOW - 40 * MIN, "tool", "Section pitch écrite (612 caractères).", { tool: { callId: "k2", name: "ecrire_section", isError: false } }),
  msg(NOW - 40 * MIN, "tool", "Section gameplay écrite (655 caractères).", { tool: { callId: "k3", name: "ecrire_section", isError: false } }),
  msg(NOW - 4 * MIN, "assistant", "Il me manque quelques choix structurants : je t'envoie un formulaire de 4 questions, et 3 demandes d'assets.",
    { toolCalls: [{ id: "k4", name: "poser_questions", args: JSON.stringify({ questions: 4 }) }, { id: "k5", name: "demander_assets", args: JSON.stringify({ assets: 3 }) }] }),
  msg(NOW - 4 * MIN, "tool", "Formulaire affiché à l'humain. Ton tour s'arrête : ses réponses te reviendront dans un message.", { tool: { callId: "k4", name: "poser_questions", isError: false } }),
  msg(NOW - 4 * MIN, "tool", "3 demandes d'assets affichées.", { tool: { callId: "k5", name: "demander_assets", isError: false } }),
]);

/* Un projet dont le dossier a disparu (present: false). */
const absent = newBundle({ slug: "rallye-lunaire", name: "Rallye lunaire", description: "Course de buggys en basse gravité.",
  dir: "/home/usine/DEV/jeux/rallye-lunaire", phase: "conception", createdAt: NOW - 9 * 24 * 60 * MIN, present: false });

const projects: Bundle[] = [tp, jdb, absent];
const startSlug = process.env.MOCK_PROJET ?? "jardin-des-brumes";
let activeSlug: string | null = startSlug === "aucun" ? null : projects.some((p) => p.slug === startSlug) ? startSlug : "jardin-des-brumes";
function active(): Bundle | null { return projects.find((p) => p.slug === activeSlug) ?? null; }
const projectInfo = (b: Bundle, withDir: boolean) =>
  ({ slug: b.slug, name: b.name, description: b.description, ...(withDir ? { dir: b.dir } : {}), phase: b.phase });
function projectsView() {
  return {
    list: projects.map((b) => ({ slug: b.slug, name: b.name, description: b.description, dir: b.dir, createdAt: b.createdAt,
      phase: b.present ? b.phase : null, actif: b.slug === activeSlug, present: b.present })),
    active: activeSlug,
  };
}

/* ---------- Simulation du concepteur ---------- */

/** Le concepteur « réfléchit » puis répond ; `then` applique les effets de sa réponse (sections, questions…). */
function concepteurReply(b: Bundle, thinking: string, text: string, then?: () => void, delay = 2200) {
  const cid = b.c.conversationId;
  const conv = cid != null ? conversations.get(cid) : null;
  if (!conv) return;
  conv.busy = true;
  conv.live = { thinking, text: "", tools: [] };
  pushConv(cid!);
  setTimeout(() => {
    conv.messages.push(msg(Date.now(), "assistant", text, { thinking }));
    conv.live = null; conv.busy = false;
    conv.usage.input += 5200; conv.usage.output += 380;
    then?.();
    pushConv(cid!);
    changed();
  }, delay);
}
const tellConcepteur = (b: Bundle, text: string) => {
  const conv = b.c.conversationId != null ? conversations.get(b.c.conversationId) : null;
  conv?.messages.push(msg(Date.now(), "user", text));
};

/** Soumet la conception dès que rien ne manque (c'est le code qui décide, pas l'agent). */
function maybeSubmit(b: Bundle) {
  if (b.phase !== "conception" || problemsOf(b).length) return;
  b.phase = "validation_conception";
  b.c.submittedAt = Date.now();
  tellConcepteur(b, "[usine] Conception complète : soumise à l'humain pour validation.");
  addEvent(null, "conception", "ok", "Conception soumise à l'humain", b);
}

function writeMissingSections(b: Bundle) {
  for (const s of sectionsOf(b)) if (!s.done) b.files.set(s.path, sectionText(b, s.id, s.titre, `Section « ${s.titre} » écrite d'après les réponses de l'humain.`));
  for (const j of b.c.jalons) if (!j.sortie?.length) j.sortie = ["Démonstration jouable de bout en bout", "Tests headless au vert"];
  if (b.c.jalons.length < 2) b.c.jalons.push({ id: `J${b.c.jalons.length + 1}`, title: "Version complète", objectif: "Tout le périmètre de la première version.", sortie: ["Partie complète jouable"] });
  addEvent(null, "conception", "info", "Concepteur : sections manquantes écrites", b);
}

const fmtAnswer = (v: unknown) => (Array.isArray(v) ? v.join(", ") : typeof v === "boolean" ? (v ? "oui" : "non") : String(v));

/** Démarrage de la conception d'un nouveau projet : premier formulaire (avec une question texte). */
function kickoff(b: Bundle) {
  const cid = nextCid++;
  b.c.conversationId = cid;
  concepteurConversation(cid, b, [msg(Date.now(), "user", `Nouveau projet : « ${b.name} ».` +
    (b.c.references.length ? `\nDocuments de référence :\n${b.c.references.map((f) => `- docs/reference/${f}`).join("\n")}` : "\nAucun document de référence.") + "\n\nCommence l'entretien.")]);
  concepteurReply(b, "Je commence par le cœur du jeu : ce que fait le joueur et pour quelle émotion.",
    "Bonjour ! Avant d'écrire quoi que ce soit, j'ai besoin de comprendre l'intention. Voici un premier formulaire.", () => {
      b.c.questions = {
        intro: "Le cœur du jeu.", askedAt: Date.now(),
        items: [
          { id: "joueur", question: "En une phrase, que fait le joueur la plupart du temps ?", type: "texte", options: null, recommande: null, aide: "Ex. « il pilote un vaisseau entre trois planètes »." },
          { id: "vue", question: "2D ou 3D ?", type: "choix", options: ["3D", "2D", "2,5D (3D vue de côté)"], recommande: "3D : c'est le point fort de l'usine (Godot 4, Jolt).", aide: null },
          { id: "multijoueur", question: "Multijoueur dans la première version ?", type: "oui_non", options: null, recommande: "Non : à garder pour plus tard.", aide: null },
        ],
      };
    }, 1500);
}

/* ---------- Routes ---------- */

const app = express();
// Envoi de fichier brut : avant express.json et le contrôle du Content-Type.
app.post("/api/conception/upload", express.raw({ type: () => true, limit: "200mb" }), (req, res) => {
  const b = active();
  if (!b) return fail(res, 409, NO_PROJECT);
  const name = String(req.query.name ?? "");
  if (!name) return fail(res, 400, "?name=<nom du fichier> manquant");
  if (!Buffer.isBuffer(req.body) || !req.body.length) return fail(res, 400, "Fichier vide");
  const kind = String(req.query.kind ?? "asset");
  if (kind !== "asset" && kind !== "piece") return fail(res, 400, "kind : asset ou piece");
  const dir = kind === "piece" ? ".usine/pieces" : "assets_utilisateur";
  const safe = name.split(/[\\/]/).pop()!.replace(/[^\w.\- ]+/g, "_").replace(/^\.+/, "") || "fichier";
  let file = safe;
  for (let i = 2; b.uploads.has(`${dir}/${file}`); i++) file = safe.replace(/(\.[^.]*)?$/, `-${i}$1`);
  const path = `${dir}/${file}`;
  b.uploads.set(path, { type: String(req.headers["content-type"] || "application/octet-stream"), data: req.body });
  addEvent(null, "assets", "info", kind === "piece" ? `pièce jointe reçue (hors git) : ${path}` : `asset reçu et commité : ${path}`, b);
  changed();
  res.json({ path });
});
app.use(express.json());
app.use((req, res, next) => {
  if (["POST", "PATCH", "PUT"].includes(req.method) && req.path.startsWith("/api/") && !req.is("application/json") && req.path !== "/api/factory/pause" && req.path !== "/api/factory/resume")
    return void res.status(415).json({ error: "Content-Type: application/json requis" });
  next();
});
const fail = (res: Response, code: number, error: string) => void res.status(code).json({ error });
const NO_PROJECT = "Aucun projet ouvert : choisis ou crée un projet.";
// Sans projet ouvert, tout ce qui porte sur un projet répond 409.
const PROJECT_ROUTES = /^\/api\/(tickets|runs|conversations|conception|pilot|factory|files|staff|game|assets|ateliers|metrics|assist)(\/|$)/;
app.use((req, res, next) => {
  if (PROJECT_ROUTES.test(req.path) && !active()) return fail(res, 409, NO_PROJECT);
  next();
});
/** Le projet ouvert (garanti par le middleware ci-dessus). */
const B = () => active()!;
const byIdB = (id: string) => B().tickets.find((t) => t.id === id);

app.get("/api/config", (_q, res) => {
  const b = active();
  if (!b) return void res.json({ project: null, projects: projectsView(), statuses: config.statuses, types: [], reviewers: [], milestones: [], links: [] });
  res.json({ ...config, project: projectInfo(b, false), projects: projectsView(), milestones: b.milestones,
    budgets: { assets: { maxTriangles: 25_000, maxGlbKb: 1024, maxTexturePx: 2048 }, perf: { maxPhysicsMs: 16.6, maxOrphans: 0, regressionPct: 35 } },
    links: [{ label: "Dépôt du jeu", url: `http://127.0.0.1:3000/${b.slug}` }, MODEL_LINK] });
});
app.get("/api/state", (_q, res) => void res.json(computed()));
app.get("/api/stream", (req, res) => {
  openSse(req, res);
  streamClients.add(res);
  sse(res, "state", computed());
  req.on("close", () => streamClients.delete(res));
});

/* ----- Projets ----- */

app.get("/api/projects", (_q, res) => void res.json(projectsView()));
app.post("/api/projects", (req, res) => {
  const bd = req.body || {};
  if (typeof bd.name !== "string" || !bd.name.trim()) return fail(res, 400, "Nom du jeu obligatoire");
  const base = bd.name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "jeu";
  let slug = base;
  for (let i = 2; projects.some((p) => p.slug === slug); i++) slug = `${base}-${i}`;
  const dir = typeof bd.dir === "string" && bd.dir.trim() ? bd.dir.trim().replace(/^~(?=\/|$)/, "/home/usine") : `/home/usine/DEV/jeux/${slug}`;
  const refs: string[] = Array.isArray(bd.references) ? bd.references.map(String).filter((x: string) => x.trim())
    : typeof bd.references === "string" && bd.references.trim() ? [bd.references.trim()] : [];
  const b = newBundle({ slug, name: bd.name.trim(), description: typeof bd.description === "string" ? bd.description.trim() : "", dir, phase: "conception" });
  for (const r of refs) {
    const f = r.replace(/\/+$/, "").split("/").pop() || "reference";
    const isDir = r.endsWith("/") || !/\.[a-z0-9]+$/i.test(f);
    const names = isDir ? [`${f}/notes.md`, `${f}/croquis.png`] : [f];
    for (const n of names) {
      b.c.references.push(n);
      if (n.endsWith(".md") || n.endsWith(".txt")) b.files.set(`docs/reference/${n}`, `# ${n}\n\n[maquette] copie de ${r}\n`);
    }
  }
  projects.push(b);
  addEvent(null, "projet", "ok", `Dépôt créé dans ${dir} (${refs.length} référence(s))`, b);
  if (bd.open !== false) { activeSlug = slug; kickoff(b); }
  changed();
  res.status(201).json({ project: { slug, name: b.name, description: b.description, dir, createdAt: b.createdAt, phase: b.phase }, ...projectsView() });
});
app.post("/api/projects/register", (req, res) => {
  const dir = req.body?.dir;
  if (typeof dir !== "string" || !dir.trim()) return fail(res, 400, "dir obligatoire");
  fail(res, 400, `[maquette] pas de usine.yaml dans ${dir}`);
});
app.post("/api/projects/:slug/open", (req, res) => {
  const b = projects.find((p) => p.slug === req.params.slug);
  if (!b) return fail(res, 404, `Projet inconnu : ${req.params.slug}`);
  if (!b.present) return fail(res, 409, `Dossier introuvable : ${b.dir}`);
  if (activeSlug !== b.slug) {
    activeSlug = b.slug;
    if (b.c.conversationId == null && b.phase === "conception") kickoff(b);
    addEvent(null, "projet", "info", `Projet ouvert : ${b.name}`, b);
  }
  changed();
  res.json(projectsView());
});

/* ----- Conception ----- */

app.get("/api/conception", (_q, res) => void res.json(conceptionView(B())));
app.post("/api/conception/answers", (req, res) => {
  const b = B();
  const answers = req.body?.answers;
  if (!answers || typeof answers !== "object" || Array.isArray(answers)) return fail(res, 400, "answers : objet { idQuestion: réponse } attendu");
  if (b.phase !== "conception") return fail(res, 409, `Impossible en phase « ${b.phase} ».`);
  const q = b.c.questions;
  if (!q) return fail(res, 409, "Aucune question en attente.");
  b.c.questions = null;
  const lines = q.items.map((it: Any) => `- **${it.question}** ${it.id in answers ? fmtAnswer(answers[it.id]) : "_(sans réponse : à toi de trancher)_"}`);
  if (typeof answers._remarque === "string" && answers._remarque.trim()) lines.push(`\nRemarque : ${answers._remarque.trim()}`);
  tellConcepteur(b, `Réponses de l'humain :\n\n${lines.join("\n")}`);
  addEvent(null, "conception", "info", `Réponses au formulaire (${Object.keys(answers).length})`, b);
  concepteurReply(b, "J'intègre les réponses et j'écris les sections qui manquent.",
    "Merci ! J'ai tout ce qu'il me faut : j'écris les sections manquantes et je complète les jalons.", () => {
      writeMissingSections(b);
      if (b.c.cycle >= 2 && !b.c.jalons.some((j) => j.cycle === b.c.cycle)) {
        const num = b.c.jalons.length;
        b.c.jalons.push({ id: `J${num}`, title: "Suite : " + (b.c.cycles.at(-1)?.intent || "nouveau contenu").slice(0, 50), cycle: b.c.cycle,
          objectif: "Le premier morceau de la suite, jouable.", sortie: ["Démonstration jouable de la nouveauté", "Tests headless au vert"] });
      }
      maybeSubmit(b);
    });
  changed();
  res.json(conceptionView(b));
});
app.post("/api/conception/assets", (req, res) => {
  const b = B();
  const d = req.body?.decisions;
  if (!Array.isArray(d)) return fail(res, 400, "decisions : liste attendue");
  if (b.phase !== "conception" && b.phase !== "validation_conception") return fail(res, 409, `Impossible en phase « ${b.phase} ».`);
  for (const x of d) {
    if (![null, "fichier", "generer", "inutile"].includes(x?.decision)) return fail(res, 400, `décision invalide pour ${String(x?.id)}`);
    if (!b.c.assets.some((a) => a.id === x.id)) return fail(res, 400, `asset inconnu : ${String(x.id)}`);
    if (x.decision === "fichier" && !(Array.isArray(x.fichiers) && x.fichiers.length)) return fail(res, 400, `asset « ${x.id} » : envoie d'abord un fichier`);
    for (const f of x.fichiers || []) if (!b.uploads.has(f)) return fail(res, 400, `fichier inconnu : ${f}`);
  }
  for (const x of d) {
    const a = b.c.assets.find((y) => y.id === x.id);
    a.decision = x.decision;
    if (Array.isArray(x.fichiers)) a.fichiers = x.fichiers.map(String);
    if ("note" in x) a.note = x.note ? String(x.note) : null;
  }
  tellConcepteur(b, `Réponses sur les assets :\n\n${d.map((x: Any) => `- ${x.id} : ${x.decision ?? "sans décision"}${x.fichiers?.length ? ` (${x.fichiers.join(", ")})` : ""}${x.note ? ` — ${x.note}` : ""}`).join("\n")}`);
  addEvent(null, "assets", "info", `Décisions sur ${d.length} asset(s)`, b);
  concepteurReply(b, "Je reporte les décisions dans la section Assets.", "Noté : je mets à jour la section **Assets** en conséquence.", () => maybeSubmit(b), 1500);
  changed();
  res.json(conceptionView(b));
});
app.post("/api/conception/message", (req, res) => {
  const b = B();
  const text = req.body?.text;
  if (typeof text !== "string" || !text.trim()) return fail(res, 400, "Texte vide");
  if (b.phase !== "conception" && b.phase !== "validation_conception") return fail(res, 409, `Impossible en phase « ${b.phase} ».`);
  if (b.phase === "validation_conception") { b.phase = "conception"; b.c.submittedAt = null; }
  tellConcepteur(b, `Message de l'humain : ${text.trim()}`);
  concepteurReply(b, "L'humain précise quelque chose : je regarde quelles sections sont touchées.",
    `Bien reçu : « ${text.trim()} ». Je reprends les sections concernées.`, () => maybeSubmit(b));
  changed();
  res.json(conceptionView(b));
});
app.post("/api/conception/continue", (req, res) => {
  const b = B();
  const intent = typeof req.body?.intent === "string" ? req.body.intent.trim() : "";
  if (!intent) return fail(res, 400, "Dis ce que tu veux pour la suite du jeu (intent obligatoire).");
  if (b.phase !== "production") return fail(res, 409, `Impossible en phase « ${b.phase} » : on ne continue un jeu qu'en production.`);
  const locked = milestonesOf(b).filter((m) => m.status !== "a_venir").map((m) => m.id);
  const n = (b.c.cycle || 1) + 1;
  b.c.cycle = n;
  b.c.cycles.push({ n, intent, startedAt: Date.now(), approvedAt: null, architectureTicket: null });
  b.c.lockedMilestones = locked;
  b.phase = "conception"; b.c.submittedAt = null; b.c.questions = null;
  addEvent(null, "conception", "ok", `Cycle ${n} ouvert : ${intent}`, b);
  tellConcepteur(b, `[usine] Nouveau cycle de conception (${n}). L'humain veut : « ${intent} ».\nJalons figés : ${locked.join(", ") || "aucun"}. Ajoute la suite sans les modifier.`);
  concepteurReply(b, "L'humain veut une suite : je regarde ce qui est figé et je pose les questions qui structurent le nouveau jalon.",
    `Cycle ${n} : bien compris. Les jalons ${locked.join(", ") || "existants"} sont figés ; je propose la suite après deux questions.`, () => {
      b.c.questions = {
        intro: `Pour la suite : « ${intent} ».`, askedAt: Date.now(),
        items: [
          { id: "priorite", question: "Qu'est-ce qui doit être jouable en premier dans cette suite ?", type: "texte", options: null, recommande: null, aide: "Le premier nouveau jalon doit être jouable vite." },
          { id: "ampleur", question: "Combien de nouveaux jalons ?", type: "choix", options: ["Un seul", "Deux", "Trois ou plus"], recommande: "Deux : un jouable vite, un de polissage.", aide: null },
        ],
      };
    });
  changed();
  res.json(conceptionView(b));
});
app.get("/api/staff", (_q, res) => void res.json(staffView(B())));
app.put("/api/staff", (req, res) => {
  const b = B();
  const err = applyStaff(b, req.body);
  if (err) return fail(res, 400, err);
  addEvent(null, "personnel", "info", `Personnel modifié : ${Object.keys(req.body).join(", ")} (usine.yaml commité)`, b);
  changed();
  res.json(staffView(b));
});
app.post("/api/game/play", (_q, res) => fail(res, 409, "[maquette] pas d'écran : le jeu ne se lance pas depuis la maquette"));
app.post("/api/conception/:decision", (req, res) => {
  const b = B();
  const note = typeof req.body?.note === "string" && req.body.note.trim() ? req.body.note.trim() : null;
  if (!["approve", "reject"].includes(req.params.decision)) return fail(res, 404, "Décision inconnue (approve | reject)");
  if (b.phase !== "validation_conception") return fail(res, 409, `Impossible en phase « ${b.phase} ».`);
  if (req.params.decision === "reject") {
    if (!note) return fail(res, 400, "Dis ce qui ne va pas (note obligatoire).");
    b.phase = "conception"; b.c.submittedAt = null;
    b.c.rejections.push(note);
    addEvent(null, "conception", "warn", `conception refusée : ${note}`, b);
    tellConcepteur(b, `L'humain refuse la conception : « ${note} ».\nCorrige les sections concernées (pose des questions si besoin), puis soumets à nouveau.`);
    concepteurReply(b, "Le refus porte sur un point précis : je pose une question ciblée avant de corriger.",
      "Compris. Avant de corriger, une précision :", () => {
        b.c.questions = {
          intro: `Suite au refus : « ${note} ».`, askedAt: Date.now(),
          items: [
            { id: "correction", question: "Qu'attends-tu exactement à la place ?", type: "texte", options: null, recommande: null, aide: "Sois concret : un exemple de jeu, une sensation, un chiffre." },
            { id: "portee", question: "Quelles sections dois-je reprendre ?", type: "choix_multiple", options: ["Gameplay", "Monde et décor", "Direction artistique", "Périmètre et risques"],
              recommande: "Gameplay et Périmètre et risques : c'est là que le refus a le plus d'effet.", aide: null },
          ],
        };
      });
  } else {
    b.phase = "architecture"; b.c.approvedAt = Date.now();
    const cyc = b.c.cycles.find((x) => x.n === b.c.cycle);
    if (cyc) cyc.approvedAt = Date.now();
    const before = new Set(b.milestones.map((m) => m.id));
    b.milestones = b.c.jalons.map((j) => ({ id: j.id, title: j.title }));
    for (const m of b.milestones) if (!before.has(m.id)) b.c.milestoneCycles[m.id] = b.c.cycle;
    const firstNew = b.c.cycle >= 2 ? (b.milestones.find((m) => !before.has(m.id)) ?? null) : (b.milestones[0] ?? null);
    b.c.lockedMilestones = [];
    const t = T(++seq, b.c.cycle >= 2 ? `Architecture : mise à jour pour le cycle ${b.c.cycle}` : "Architecture du jeu : fondations, contrats, plan", "pret", "architecture", null, ["architecture"],
      { priority: 1, thinking: "high", assignee: "ouvrier", files: ["game/", "docs/architecture.md", "docs/plan.md", "skills/"], created: iso(Date.now()), updated: iso(Date.now()),
        body: `## Contexte\n\nConception approuvée${note ? ` (note : ${note})` : ""}. Poser les fondations du jeu.\n\n## Critères d'acceptation\n\n- [ ] docs/architecture.md\n- [ ] docs/plan.md\n` });
    b.tickets.push(t);
    b.c.architectureTicket = t.id;
    if (cyc) cyc.architectureTicket = t.id;
    addEvent(null, "conception", "ok", `Conception approuvée${note ? ` : ${note}` : ""}`, b);
    addEvent(t.id, "creation", "info", "Ticket d'architecture créé", b);
    // L'architecture « tourne » puis le projet passe en production.
    setTimeout(() => {
      t.status = "en_cours"; t.attempts = 1; touch(t);
      const r = mkRun(t.id, 1, "running", "travail", 0, null, { worker: { conversationId: nextCid++, model: "qwen4-35b-a3b", thinking: "high" }, tokens: { input: 0, output: 0 } });
      r.startedAt = Date.now();
      b.runs.push(r); b.factory.running.push(t.id);
      addEvent(t.id, "travail", "info", "Ouvrier démarré (architecture)", b);
      changed();
    }, 1500);
    setTimeout(() => {
      const r = b.runs.find((x) => x.ticketId === t.id);
      if (r) { r.status = "ok"; r.phase = "fini"; r.endedAt = Date.now(); r.gates = OKGATES(r.id); }
      t.status = "termine"; touch(t);
      b.factory.running = b.factory.running.filter((id: string) => id !== t.id);
      b.factory.metrics.done++;
      b.phase = "production";
      const j1 = firstNew?.id ?? null;
      b.tickets.push(T(++seq, "Déplacement du personnage joueur", "pret", "code", j1, ["joueur"], { created: iso(Date.now()), updated: iso(Date.now()) }));
      b.tickets.push(T(++seq, "Scène de démonstration du premier jalon", "brouillon", "integration", j1, ["demo"], { created: iso(Date.now()), updated: iso(Date.now()) }));
      addEvent(t.id, "integration", "ok", "Architecture fusionnée : passage en production", b);
      addEvent(null, "pilote", "info", `Pilote : jalon ${j1} découpé en 2 tickets`, b);
      changed();
    }, 12_000);
  }
  changed();
  res.json(conceptionView(b));
});

/* ----- Tickets, runs, conversations, usine ----- */

app.get("/api/tickets/:id", (req, res) => {
  const b = B();
  computeTickets(b);
  const t = byIdB(req.params.id);
  if (!t) return fail(res, 404, `Ticket ${req.params.id} introuvable`);
  res.json({ ticket: t, runs: b.runs.filter((r) => r.ticketId === t.id), history: b.timeline.filter((e) => e.ticketId === t.id) });
});
app.post("/api/tickets", (req, res) => {
  const b = B();
  const bd = req.body || {};
  if (!bd.title?.trim()) return fail(res, 400, "Le titre est obligatoire");
  if (bd.status && !["brouillon", "pret"].includes(bd.status)) return fail(res, 400, "Statut initial : brouillon ou pret uniquement");
  const t = T(++seq, bd.title.trim(), bd.status || "brouillon", bd.type || "code", bd.milestone ?? null, bd.labels || [],
    { priority: bd.priority || 2, depends: bd.depends || [], files: bd.files || [], body: bd.body || "", created: iso(Date.now()), updated: iso(Date.now()) });
  b.tickets.push(t);
  computeTickets(b);
  addEvent(t.id, "creation", "info", `Ticket créé par l'humain : ${t.title}`, b);
  changed();
  res.status(201).json(t);
});
const IN_FACTORY = ["en_cours", "verification", "revue"];
app.patch("/api/tickets/:id", (req, res) => {
  const b = B();
  const t = byIdB(req.params.id);
  if (!t) return fail(res, 404, `Ticket ${req.params.id} introuvable`);
  const bd = req.body || {};
  const keys = Object.keys(bd);
  if (IN_FACTORY.includes(t.status) && keys.some((k) => k !== "priority"))
    return fail(res, 409, `${t.id} est en cours dans l'usine : seule la priorité est modifiable. Utilisez « Arrêter » d'abord.`);
  if (bd.status && IN_FACTORY.includes(bd.status)) return fail(res, 409, "Ce statut est réservé à l'usine : passez le ticket en « Prêt ».");
  if (bd.status && !config.statuses.some((s) => s.id === bd.status)) return fail(res, 400, `Statut inconnu : ${bd.status}`);
  for (const k of ["title", "status", "type", "priority", "milestone", "labels", "depends", "files", "body", "thinking", "captures"]) if (k in bd) t[k] = bd[k];
  touch(t);
  computeTickets(b);
  addEvent(t.id, "modification", "info", `Modifié par l'humain : ${keys.join(", ")}`, b);
  changed();
  res.json(t);
});
app.post("/api/tickets/:id/comment", (req, res) => {
  const b = B();
  const t = byIdB(req.params.id);
  if (!t) return fail(res, 404, `Ticket ${req.params.id} introuvable`);
  if (!req.body?.text?.trim()) return fail(res, 400, "Commentaire vide");
  addEvent(t.id, "commentaire", "info", `Humain : ${req.body.text}`, b);
  const pid = b.factory.pilot.conversationId;
  conversations.get(pid)?.messages.push(msg(Date.now(), "user", `Commentaire sur **${t.id}** : ${req.body.text}`));
  pushConv(pid); changed();
  res.json({ ok: true });
});
app.post("/api/tickets/:id/action", (req, res) => {
  const b = B();
  const t = byIdB(req.params.id);
  if (!t) return fail(res, 404, `Ticket ${req.params.id} introuvable`);
  const { action, note } = req.body || {};
  const run = b.runs.filter((r) => r.ticketId === t.id).at(-1);
  const stopRun = (why: string) => {
    if (run?.status === "running") { run.status = "aborted"; run.endedAt = Date.now(); run.error = why; }
    b.factory.running = b.factory.running.filter((id: string) => id !== t.id);
  };
  switch (action) {
    case "relancer": t.status = "pret"; addEvent(t.id, "relance", "info", "Relancé par l'humain", b); break;
    case "arreter":
      if (!IN_FACTORY.includes(t.status)) return fail(res, 409, "Ce ticket n'est pas dans l'usine");
      stopRun("Arrêté par l'humain"); t.status = "bloque"; addEvent(t.id, "arret", "warn", "Arrêté par l'humain", b); break;
    case "abandonner": stopRun("Abandonné"); t.status = "abandonne"; addEvent(t.id, "abandon", "warn", "Abandonné par l'humain", b); break;
    case "valider":
      if (t.status !== "test_humain") return fail(res, 409, "Seul un ticket « test humain » se valide");
      t.status = "termine"; addEvent(t.id, "validation", "ok", "Validé par l'humain", b); break;
    case "refuser": {
      if (t.status !== "test_humain") return fail(res, 409, "Seul un ticket « test humain » se refuse");
      if (!note?.trim()) return fail(res, 400, "Une note est obligatoire pour refuser");
      addEvent(t.id, "refus", "warn", `Refusé : ${note}`, b);
      const c = T(++seq, `Correctif : ${note.slice(0, 60)}`, "brouillon", "correctif", t.milestone, ["correctif"], { parent: t.id, created: iso(Date.now()), updated: iso(Date.now()) });
      b.tickets.push(c);
      addEvent(c.id, "creation", "info", `Créé par le pilote après le refus de ${t.id}`, b);
      break;
    }
    default: return fail(res, 400, `Action inconnue : ${action}`);
  }
  touch(t); computeTickets(b); changed();
  res.json({ ok: true });
});
app.get("/api/runs/:runId/diff", (req, res) => {
  const b = B();
  const run = b.runs.find((r) => r.id === req.params.runId);
  if (!run) return fail(res, 404, `Run ${req.params.runId} introuvable`);
  const files: string[] = run.scope?.changed || b.tickets.find((t) => t.id === run.ticketId)?.files.filter((f: string) => !f.endsWith("/")) || [];
  const out = files.map((f) => `diff --git a/${f} b/${f}\nindex 3f2a1c0..9b8e7d4 100644\n--- a/${f}\n+++ b/${f}\n@@ -1,8 +1,14 @@\n extends Node3D\n \n-var speed := 0.0\n+@export var thrust: float = 18.0\n+var velocity := Vector3.ZERO\n \n func _physics_process(delta: float) -> void:\n-\tposition += transform.basis.z * speed\n+\tvar g := planet.gravity_at(global_position)\n+\tvelocity += (g + _thrust_vector() * thrust) * delta\n+\tglobal_position += velocity * delta\n+\n+func _thrust_vector() -> Vector3:\n+\treturn Input.get_vector(\"gauche\", \"droite\", \"avant\", \"arriere\").normalized()\n`).join("");
  res.type("text/plain").send(out || "");
});
app.get("/api/conversations/:cid", (req, res) => {
  const cid = Number(req.params.cid);
  if (!Number.isInteger(cid)) return fail(res, 400, "Identifiant de conversation invalide");
  res.json(conversations.get(cid) || genericConversation(cid));
});
app.get("/api/conversations/:cid/stream", (req, res) => {
  const cid = Number(req.params.cid);
  const c = conversations.get(cid) || genericConversation(cid);
  openSse(req, res);
  if (!convClients.has(cid)) convClients.set(cid, new Set());
  convClients.get(cid)!.add(res);
  sse(res, "view", c);
  req.on("close", () => convClients.get(cid)?.delete(res));
});
app.post("/api/pilot/message", (req, res) => {
  const b = B();
  const text = req.body?.text?.trim();
  if (!text) return fail(res, 400, "Message vide");
  const pid = b.factory.pilot.conversationId;
  const conv = conversations.get(pid);
  conv.messages.push(msg(Date.now(), "user", text));
  conv.busy = true; b.factory.pilot.busy = true;
  conv.live = { text: "", thinking: "L'humain écrit : je regarde le backlog pour voir ce qui est concerné.", tools: [] };
  pushConv(pid); changed();
  setTimeout(() => {
    conv.messages.push(msg(Date.now(), "assistant", `Bien reçu. Je prends en compte : « ${text} ».\n\n- Je vérifie les tickets concernés\n- Je crée un brouillon si nécessaire`,
      { thinking: conv.live.thinking }));
    conv.live = null; conv.busy = false; b.factory.pilot.busy = false;
    conv.usage.input += 3000; conv.usage.output += 120;
    addEvent(null, "pilote", "info", "Pilote : message de l'humain traité", b);
    pushConv(pid); changed();
  }, 2500);
  res.json({ ok: true });
});
app.post("/api/factory/:action", (req, res) => {
  const b = B();
  if (!["pause", "resume"].includes(req.params.action)) return fail(res, 400, "Action inconnue");
  b.factory.paused = req.params.action === "pause";
  addEvent(null, "usine", b.factory.paused ? "warn" : "ok", b.factory.paused ? "Usine mise en pause" : "Usine relancée", b);
  changed();
  res.json(b.factory);
});
app.put("/api/factory/parallel", (req, res) => {
  const b = B();
  const n = Number(req.body?.parallel);
  if (!Number.isInteger(n) || n < 1 || n > 8) return fail(res, 400, "Le parallélisme doit être entre 1 et 8");
  b.factory.parallel = n;
  addEvent(null, "usine", "info", `Parallélisme réglé à ${n}`, b);
  changed();
  res.json(b.factory);
});

/* ----- Assets du jeu, atelier d'assets, mesures ----- */

// Vrais fichiers (copiés de trois-planetes en lecture seule) pour la visionneuse : modèles .glb, textures, shaders, source.
const MOCK_ASSETS = fileURLToPath(new URL("./mock-assets/", import.meta.url));
const FILE_TYPES: Record<string, string> = {
  ".glb": "model/gltf-binary", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".wav": "audio/wav", ".ogg": "audio/ogg",
  ".gdshader": "text/plain; charset=utf-8", ".sculta": "text/plain; charset=utf-8", ".tres": "text/plain; charset=utf-8",
};
const ASSET_KINDS: Record<string, string> = {
  ".glb": "modele", ".gltf": "modele", ".png": "texture", ".jpg": "texture", ".jpeg": "texture", ".webp": "texture",
  ".tres": "materiau", ".gdshader": "shader", ".efkefc": "effet", ".ogg": "son", ".wav": "son", ".mp3": "son", ".sculta": "source",
};
const extOf = (p: string) => (p.match(/\.[^./]+$/)?.[0] ?? "").toLowerCase();
type Blob_ = { type: string; data: Buffer };
const fromMock = (name: string): Blob_ => ({ type: FILE_TYPES[extOf(name)] ?? "application/octet-stream", data: readFileSync(join(MOCK_ASSETS, name)) });

/** Bip de moteur synthétique (WAV 16 bits mono, 1,6 s) : un vrai son pour le lecteur. */
function engineWav(): Buffer {
  const rate = 22050, n = Math.round(rate * 1.6);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write("WAVE", 8); buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 2, 40);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate, f = 55 + 40 * t + 6 * Math.sin(t * 9);
    ph += (2 * Math.PI * f) / rate;
    const env = Math.min(1, t * 6) * Math.min(1, (1.6 - t) * 4);
    const s = (0.5 * Math.sin(ph) + 0.25 * Math.sin(ph * 2.01) + 0.12 * (Math.random() * 2 - 1)) * env;
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 12000), 44 + i * 2);
  }
  return buf;
}
const COQUE_TRES = `[gd_resource type="StandardMaterial3D" format=3]

[ext_resource type="Texture2D" path="res://assets/materials/metal.png" id="1"]

[resource]
albedo_color = Color(0.62, 0.6, 0.58, 1)
albedo_texture = ExtResource("1")
metallic = 0.85
roughness = 0.42
uv1_scale = Vector3(4, 4, 4)
`;

type HistEntry = { hash: string; at: number; subject: string; ticket: string | null; file: () => Blob_ };
type MockAssetDef = { path: string; history: HistEntry[] };
const DAY = 24 * 60 * MIN;
const hist = (hash: string, agoMin: number, subject: string, file: () => Blob_): HistEntry =>
  ({ hash, at: NOW - agoMin * MIN, subject, ticket: /^(T-\d+)/.exec(subject)?.[1] ?? null, file });
const ship = () => fromMock("player_ship.glb");
const TP_ASSETS: MockAssetDef[] = [
  { path: "game/assets/models/player_ship.glb", history: [
    hist("9c41e07", 2 * DAY / MIN, "T-0009 : coque épaissie, verrière avancée (relu)", ship),
    hist("89eab26", 3 * DAY / MIN, "T-0009 : travail de l'ouvrier, tentative 1 (non relu)", ship),
    hist("4b7d2a1", 4 * DAY / MIN, "T-0004 : prototype de vaisseau (nacelle seule)", () => fromMock("player_wing_pod.glb")),
  ] },
  { path: "game/assets/sculta/player_ship.sculta", history: [
    hist("9c41e07", 2 * DAY / MIN, "T-0009 : coque épaissie, verrière avancée (relu)", () => fromMock("player_ship.sculta")),
    hist("89eab26", 3 * DAY / MIN, "T-0009 : travail de l'ouvrier, tentative 1 (non relu)", () => fromMock("player_ship.sculta")),
  ] },
  { path: "game/assets/models/player_wing_pod.glb", history: [
    hist("8975a75", 1 * DAY / MIN, "T-0016 : nacelle d'aile, tuyère orientable", () => fromMock("player_wing_pod.glb")),
  ] },
  { path: "game/assets/models/player_gear_main.glb", history: [
    hist("66f703e", 30 * 60, "T-0013 : train principal et train avant (relu)", () => fromMock("player_gear_main.glb")),
    hist("5e02bb9", 40 * 60, "T-0013 : travail de l'ouvrier, tentative 1 (non relu)", () => fromMock("player_gear_nose.glb")),
  ] },
  { path: "game/assets/models/player_gear_nose.glb", history: [
    hist("66f703e", 30 * 60, "T-0013 : train principal et train avant (relu)", () => fromMock("player_gear_nose.glb")),
  ] },
  { path: "game/assets/materials/rock.png", history: [
    hist("a91c3f0", 5 * DAY / MIN, "T-0011 : textures de sol, roche plus contrastée", () => fromMock("rock.png")),
    hist("3d88e12", 6 * DAY / MIN, "T-0011 : travail de l'ouvrier, tentative 1 (non relu)", () => fromMock("grass.png")),
  ] },
  { path: "game/assets/materials/metal.png", history: [hist("a91c3f0", 5 * DAY / MIN, "T-0011 : textures de sol et de coque", () => fromMock("metal.png"))] },
  { path: "game/assets/materials/grass.png", history: [hist("a91c3f0", 5 * DAY / MIN, "T-0011 : textures de sol et de coque", () => fromMock("grass.png"))] },
  { path: "game/assets/materials/coque.tres", history: [
    hist("c20f4d9", 2 * DAY / MIN, "T-0009 : matériau de coque métallique", () => ({ type: FILE_TYPES[".tres"], data: Buffer.from(COQUE_TRES) })),
  ] },
  { path: "game/src/world/shaders/atmosphere.gdshader", history: [
    hist("e1b9a44", 90, "T-0006 : diffusion de Rayleigh, halo au limbe", () => fromMock("atmosphere.gdshader")),
    hist("71c0d2e", 8 * 60, "T-0006 : travail de l'ouvrier, tentative 1 (non relu)", () => ({ type: FILE_TYPES[".gdshader"], data: Buffer.from(readFileSync(join(MOCK_ASSETS, "atmosphere.gdshader"), "utf8").split("\n").slice(0, 40).join("\n") + "\n// (version incomplète)\n") })),
  ] },
  { path: "game/src/fx/shaders/thruster.gdshader", history: [hist("b3a5e19", 1 * DAY / MIN, "T-0016 : flamme de tuyère", () => fromMock("thruster.gdshader"))] },
  { path: "game/assets/audio/moteur.wav", history: [hist("f4e7c11", 3 * DAY / MIN, "T-0010 : son du moteur principal", () => ({ type: "audio/wav", data: engineWav() }))] },
  { path: "game/assets/effects/flamme.efkefc", history: [hist("b3a5e19", 1 * DAY / MIN, "T-0016 : effet de flamme (Effekseer)", () => ({ type: "application/octet-stream", data: Buffer.alloc(4096, 7) }))] },
  { path: "assets_utilisateur/atelier/A-2-nacelle/nacelle.glb", history: [
    hist("d7a6f30", 20 * 60, "Atelier A-2 : nacelle de réacteur latérale validée (v2)", () => fromMock("player_wing_pod.glb")),
  ] },
];

/** Inventaire d'un projet : catalogue de la maquette (Trois Planètes) + images envoyées comme assets. */
function assetDefs(b: Bundle): MockAssetDef[] {
  const defs = b === tp ? [...TP_ASSETS] : [];
  for (const [p, up] of b.uploads) {
    if (!p.startsWith("assets_utilisateur/") || !ASSET_KINDS[extOf(p)]) continue;
    defs.push({ path: p, history: [{ hash: "0f1e2d3", at: NOW - DAY, subject: `Asset fourni par l'humain : ${p.split("/").pop()}`, ticket: null, file: () => up }] });
  }
  return defs;
}
function assetsList(b: Bundle) {
  return assetDefs(b).map((d) => {
    const top = d.history[0];
    const ext = extOf(d.path);
    return {
      path: d.path, kind: ASSET_KINDS[ext], ext, size: top.file().data.length, mtime: top.at, fournie: d.path.startsWith("assets_utilisateur/"),
      usedInGame: !d.path.startsWith("assets_utilisateur/"),
      usedBy: d.path.startsWith("assets_utilisateur/") ? [] : ["game/src/main.gd"],
      assembly: null,
      commit: { hash: top.hash, at: top.at, subject: top.subject, ticket: top.ticket }, versions: d.history.length,
    };
  }).sort((a, b2) => b2.commit.at - a.commit.at);
}

/* Ateliers : un agent « asset » en conversation avec l'humain ; chaque version est une copie figée sous .usine/atelier/<id>/v<n>/. */
type AtelierStore = { items: Any[]; next: number; files: Map<string, () => Blob_> };
const ateliersOf = new Map<string, AtelierStore>();
function atelierStore(b: Bundle): AtelierStore {
  let s = ateliersOf.get(b.slug);
  if (!s) ateliersOf.set(b.slug, (s = { items: [], next: 1, files: new Map() }));
  return s;
}
let atelierCid = 9101; // 9001–9003 : ateliers de départ
const VERSION_ROTATION: Record<string, string[]> = {
  modele: ["player_gear_main.glb", "player_gear_nose.glb", "player_wing_pod.glb", "player_ship.glb"],
  texture: ["rock.png", "metal.png", "grass.png"],
};
function addVersion(s: AtelierStore, a: Any, src: string, name: string, note: string, at = Date.now()) {
  const n = a.versions.length + 1;
  const fichier = `.usine/atelier/${a.id}/v${n}/${name}`;
  s.files.set(fichier, () => fromMock(src));
  a.versions.push({ n, fichier, source: null, apercu: null, note, at });
  a.updatedAt = at;
  return n;
}
function atelierConversation(cid: number, a: Any, messages: Any[]) {
  conversations.set(cid, {
    conversationId: cid, role: "ouvrier", title: `Atelier ${a.id} : ${a.titre}`, busy: false, live: null, usage: { input: 0, output: 0 }, messages,
  });
}
const atelierHead = (a: Any) =>
  `Atelier ${a.id} — ${a.cible ? `MODIFIER l'asset existant ${a.cible}` : `CRÉER un nouvel asset (${a.kind})`} : « ${a.titre} ».\n\n${a.description}${a.usage ? `\n\nUsage dans le jeu : ${a.usage}` : ""}`;
const proposeCall = (id: string, fichier: string, note: string) => ({ id, name: "proposer_version", args: JSON.stringify({ fichier, note }) });

{
  const s = atelierStore(tp);
  const t0 = NOW - 3 * 60 * MIN;
  const a1: Any = {
    id: "A-1", titre: "Train d'atterrissage renforcé", kind: "modele", cible: "game/assets/models/player_gear_main.glb",
    description: "Le train principal paraît trop frêle pour un vaisseau de 12 m : jambes plus massives, vérin visible, patin plus large.",
    usage: "Train principal sous les nacelles, visible à chaque atterrissage et en vue extérieure.",
    statut: "en_cours", conversationId: 9001, worktree: "/home/usine/worktrees/atelier-A-1", versions: [], ticketId: null, createdAt: t0, updatedAt: t0,
  };
  addVersion(s, a1, "player_gear_main.glb", "player_gear_main.glb", "Point de départ : l'asset actuel, jambes allongées de 15 % pour dégager la tuyère. Je propose ensuite d'épaissir le fût.", t0 + 9 * MIN);
  addVersion(s, a1, "player_gear_nose.glb", "player_gear_main.glb", "Jambe unique plus épaisse (Ø 0,42 m), vérin apparent à l'arrière, patin élargi à 0,9 m. Moins de détails fins pour rester lisible de loin.", t0 + 52 * MIN);
  addVersion(s, a1, "player_gear_main.glb", "player_gear_main.glb", "Retour à la double jambe comme demandé, mais avec le fût épais de la v2 et des entretoises. Patin 1,1 m, 2 140 triangles.", t0 + 118 * MIN);
  atelierConversation(9001, a1, [
    msg(t0, "system", "Tu es l'agent de l'atelier d'assets. Tu modifies ou crées un asset dans ta copie de travail, tu le rends avec godot_asset, puis tu appelles proposer_version. L'humain regarde chaque version en 3D, commente ou valide."),
    msg(t0 + MIN, "user", atelierHead(a1)),
    msg(t0 + 2 * MIN, "assistant", "Je lis d'abord la source sculta du train principal pour repérer les cotes.", { thinking: "Le fichier source est game/assets/sculta/player_gear_main.sculta. La jambe fait 0,28 m de diamètre.", toolCalls: [{ id: "a1", name: "read", args: JSON.stringify({ path: "game/assets/sculta/player_gear_main.sculta" }) }] }),
    msg(t0 + 2 * MIN, "tool", "jambe { cylindre r=0.14 h=1.6 }\nverin { cylindre r=0.05 h=1.1 }\npatin { boite 0.6 0.08 0.35 }", { tool: { callId: "a1", name: "read", isError: false } }),
    msg(t0 + 9 * MIN, "assistant", "Première version prête : je pars de l'existant en allongeant les jambes.", { toolCalls: [proposeCall("a2", "game/assets/models/player_gear_main.glb", a1.versions[0].note)] }),
    msg(t0 + 9 * MIN, "tool", "Version 1 proposée à l'humain.", { tool: { callId: "a2", name: "proposer_version", isError: false } }),
    msg(t0 + 31 * MIN, "user", "Les jambes sont trop fines, on dirait qu'elles vont casser. Plus massif, style industriel, et on doit voir le vérin."),
    msg(t0 + 52 * MIN, "assistant", "J'épaissis le fût et je rends le vérin visible.", { thinking: "Une seule jambe épaisse sera plus lisible ; j'élargis aussi le patin.", toolCalls: [proposeCall("a3", "game/assets/models/player_gear_main.glb", a1.versions[1].note)] }),
    msg(t0 + 52 * MIN, "tool", "Version 2 proposée à l'humain.", { tool: { callId: "a3", name: "proposer_version", isError: false } }),
    msg(t0 + 80 * MIN, "user", "Mieux ! Mais je préférais la double jambe de la v1. Garde l'épaisseur de la v2 et ajoute des entretoises (capture annotée jointe)."),
    msg(t0 + 118 * MIN, "assistant", "Double jambe + fût épais + entretoises. Je reste sous 2 500 triangles.", { toolCalls: [proposeCall("a4", "game/assets/models/player_gear_main.glb", a1.versions[2].note)] }),
    msg(t0 + 118 * MIN, "tool", "Version 3 proposée à l'humain.", { tool: { callId: "a4", name: "proposer_version", isError: false } }),
  ]);
  conversations.get(9001).usage = { input: 184_000, output: 9_400 };
  const t2 = NOW - 26 * 60 * MIN;
  const a2: Any = {
    id: "A-2", titre: "Nacelle de réacteur latérale", kind: "modele", cible: null,
    description: "Une nacelle de réacteur à fixer sous chaque aile, avec une tuyère orientable.", usage: "Deux nacelles symétriques sur le vaisseau du joueur.",
    statut: "valide", conversationId: 9002, worktree: "/home/usine/worktrees/atelier-A-2", versions: [], ticketId: "T-0022", createdAt: t2, updatedAt: t2 + 6 * 60 * MIN,
  };
  addVersion(s, a2, "player_gear_nose.glb", "nacelle.glb", "Premier jet : carénage cylindrique, tuyère fixe.", t2 + 40 * MIN);
  addVersion(s, a2, "player_wing_pod.glb", "nacelle.glb", "Carénage profilé, tuyère orientable sur un axe, prise d'air avant.", t2 + 2 * 60 * MIN);
  atelierConversation(9002, a2, [
    msg(t2, "user", atelierHead(a2)),
    msg(t2 + 40 * MIN, "assistant", "Premier jet prêt.", { toolCalls: [proposeCall("b1", "game/assets/models/nacelle.glb", a2.versions[0].note)] }),
    msg(t2 + 40 * MIN, "tool", "Version 1 proposée à l'humain.", { tool: { callId: "b1", name: "proposer_version", isError: false } }),
    msg(t2 + 70 * MIN, "user", "Trop simple : profile le carénage et rends la tuyère orientable."),
    msg(t2 + 2 * 60 * MIN, "assistant", "Carénage profilé et tuyère orientable.", { toolCalls: [proposeCall("b2", "game/assets/models/nacelle.glb", a2.versions[1].note)] }),
    msg(t2 + 2 * 60 * MIN, "tool", "Version 2 proposée à l'humain.", { tool: { callId: "b2", name: "proposer_version", isError: false } }),
    msg(t2 + 6 * 60 * MIN, "user", "Validé (v2). Le pilote crée le ticket d'intégration."),
  ]);
  const t3 = NOW - 2 * DAY;
  const a3: Any = {
    id: "A-3", titre: "Texture de roche volcanique", kind: "texture", cible: "game/assets/materials/rock.png",
    description: "Une roche plus sombre, basaltique, pour la planète volcanique.", usage: "Sol de la troisième planète.",
    statut: "abandonne", conversationId: 9003, worktree: "/home/usine/worktrees/atelier-A-3", versions: [], ticketId: null, createdAt: t3, updatedAt: t3 + 3 * 60 * MIN,
  };
  addVersion(s, a3, "rock.png", "rock.png", "Basalte assombri, fissures plus marquées.", t3 + 50 * MIN);
  atelierConversation(9003, a3, [msg(t3, "user", atelierHead(a3)), msg(t3 + 50 * MIN, "assistant", "Version 1 : basalte assombri.")]);
  // A-4 : asset en plusieurs pièces assemblées (coque, propulseurs en miroir, trains), matières réglées.
  const t4 = NOW - 90 * MIN;
  const a4: Any = {
    id: "A-4", titre: "Chasseur spatial (pièces assemblées)", kind: "modele", cible: null,
    description: "Chasseur d'après les 4 vues jointes : coque crème et orange, propulseurs au milieu des ailes, train d'atterrissage à patins.",
    usage: "Vaisseau du joueur.", statut: "en_cours", conversationId: 9004, worktree: "/home/usine/worktrees/atelier-A-4", versions: [], ticketId: null, createdAt: t4, updatedAt: t4,
  };
  const piece = (src: string, p: string, note: string, at: number) => { const n = addVersion(s, a4, src, `${p}.glb`, note, at); a4.versions.at(-1).piece = p; return n; };
  piece("player_ship.glb", "coque", "Coque, ailes et dérives d'après les vues : ventre plat, verrière fondue dans le dos.", t4 + 20 * MIN);
  piece("player_wing_pod.glb", "propulseur", "Propulseur cylindrique avec tuyère émissive, modélisé une fois (posé en miroir).", t4 + 35 * MIN);
  piece("player_gear_main.glb", "train_principal", "Train principal à double jambe et patin.", t4 + 50 * MIN);
  piece("player_gear_nose.glb", "train_avant", "Train avant à jambe unique.", t4 + 58 * MIN);
  s.files.set(".usine/atelier/A-4/textures/metal.png", () => fromMock("metal.png"));
  a4.assemblage = {
    rev: 3, parHumain: false, fichier: null, apercu: null, apercuRev: 0, versions: {},
    placements: [
      { id: "coque-1", piece: "coque", position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] },
      { id: "propulseur-1", piece: "propulseur", position: [3.6, 0.15, 0.2], rotation: [0, 0, 0], echelle: [1, 1, 1] },
      { id: "propulseur-2", piece: "propulseur", position: [-3.6, 0.15, 0.2], rotation: [0, 0, 0], echelle: [-1, 1, 1] },
      { id: "train_principal-1", piece: "train_principal", position: [1.3, -0.6, 0.9], rotation: [0, 0, 0], echelle: [1, 1, 1] },
      { id: "train_principal-2", piece: "train_principal", position: [-1.3, -0.6, 0.9], rotation: [0, 0, 0], echelle: [-1, 1, 1] },
    ],
    materiaux: {
      "coque/hull": { couleur: "#e9e2d4", texture: ".usine/atelier/A-4/textures/metal.png", taille: 2 },
      "propulseur/hull": { couleur: "#e8632b", metal: 0.2, rugosite: 0.55 },
    },
    animations: [
      {
        id: "train_atterrissage",
        nom: "train_atterrissage",
        mode: "bascule",
        duree: 1.2,
        lissage: "smooth",
        description: "Déploiement et rétraction du train d'atterrissage (touche G).",
        pistes: [
          { cible: "train_principal-1", pivot: [1.3, -0.25, 0.9], cles: [{ t: 0, rotation: [-95, 0, 0], visible: false }, { t: 1, rotation: [0, 0, 0] }] },
          { cible: "train_principal-2", pivot: [-1.3, -0.25, 0.9], cles: [{ t: 0, rotation: [-95, 0, 0], visible: false }, { t: 1, rotation: [0, 0, 0] }] },
        ],
      },
      {
        id: "nacelles_orientation",
        nom: "nacelles_orientation",
        mode: "parametre",
        duree: 0.8,
        lissage: "smooth",
        description: "Orientation des nacelles entre vol stationnaire et croisière.",
        pistes: [
          { cible: "propulseur-1", pivot: [3.6, 0.15, 0.2], cles: [{ t: 0, rotation: [0, 0, 0] }, { t: 1, rotation: [90, 0, 0] }] },
          { cible: "propulseur-2", pivot: [-3.6, 0.15, 0.2], cles: [{ t: 0, rotation: [0, 0, 0] }, { t: 1, rotation: [90, 0, 0] }] },
        ],
      },
    ],
    points: [
      { id: "buse_gauche", parent: "propulseur-2", position: [-3.6, 0.15, 1.4], rotation: [0, 0, 0], role: "effet tuyère" },
      { id: "buse_droite", parent: "propulseur-1", position: [3.6, 0.15, 1.4], rotation: [0, 0, 0], role: "effet tuyère" },
    ],
  };
  atelierConversation(9004, a4, [
    msg(t4, "user", atelierHead(a4)),
    msg(t4 + 60 * MIN, "assistant", "Quatre pièces modélisées et assemblées ; le train avant reste à placer sous le nez.", { toolCalls: [{ id: "c1", name: "assembler", args: JSON.stringify({ placements: a4.assemblage.placements.map((p: Any) => ({ piece: p.piece, position: p.position, echelle: p.echelle })) }) }] }),
    msg(t4 + 60 * MIN, "tool", "Assemblage r3 (montré à l'humain dans l'interface).", { tool: { callId: "c1", name: "assembler", isError: false } }),
  ]);
  s.items.push(a1, a2, a3, a4);
  s.next = 5;
  tp.tickets.push(T(22, "Intégrer l'asset d'atelier A-2 : nacelle de réacteur latérale", "brouillon", "asset", "J2", ["atelier"],
    { created: iso(t2 + 6 * 60 * MIN), updated: iso(t2 + 6 * 60 * MIN), files: ["assets_utilisateur/atelier/A-2-nacelle/nacelle.glb"] }));
  seq = Math.max(seq, 23);
}

function atelierById(b: Bundle, id: string) { return atelierStore(b).items.find((a) => a.id === id); }
/** L'agent travaille puis propose une nouvelle version (après `delay`). */
function atelierWork(b: Bundle, a: Any, thinking: string, text: string, delay = 3500) {
  const s = atelierStore(b);
  const conv = conversations.get(a.conversationId);
  conv.busy = true;
  conv.live = { text: "", thinking, tools: [{ name: "godot_asset", args: JSON.stringify({ action: "rendre" }), output: "" }] };
  pushConv(a.conversationId);
  setTimeout(() => {
    if (a.statut !== "en_cours") return;
    const rot = VERSION_ROTATION[a.kind] ?? VERSION_ROTATION.modele;
    const src = rot[a.versions.length % rot.length];
    const name = a.cible ? a.cible.split("/").pop()! : `${a.titre.toLowerCase().normalize("NFD").replace(/[^\w]+/g, "_").replace(/^_|_$/g, "").slice(0, 24)}${extOf(src)}`;
    const note = a.versions.length ? `Version ${a.versions.length + 1} : ${text}` : `Premier jet : ${text}`;
    const n = addVersion(s, a, src, name, note);
    const id = `p${Date.now().toString(36)}`;
    conv.messages.push(msg(Date.now(), "assistant", text, { thinking, toolCalls: [proposeCall(id, `game/assets/${name}`, note)] }));
    conv.messages.push(msg(Date.now(), "tool", `Version ${n} proposée à l'humain.`, { tool: { callId: id, name: "proposer_version", isError: false } }));
    conv.busy = false; conv.live = null;
    conv.usage.input += 22_000; conv.usage.output += 1_300;
    addEvent(null, "atelier", "info", `atelier ${a.id} : version ${n} proposée`, b);
    pushConv(a.conversationId); changed();
  }, delay);
}

/** Mesures (GET /api/metrics). MOCK_MESURES=vides simule une usine qui vient de redémarrer (inférence pas encore mesurée). */
function metricsOf(b: Bundle) {
  const stat = (requests: number, sec: number, input: number, output: number, cacheRead: number, errors = 0) => ({
    requests, ms: sec * 1000, input, output, cacheRead, errors,
    avgMs: requests ? Math.round((sec * 1000) / requests) : null, outputPerSec: sec ? +(output / sec).toFixed(1) : null, cacheRate: input ? +(cacheRead / input).toFixed(3) : null,
  });
  const empty = process.env.MOCK_MESURES === "vides" || b !== tp;
  const byRole: Record<string, Any> = empty ? {} : {
    pilote: stat(412, 3_960, 9_840_000, 212_000, 8_120_000, 2),
    concepteur: stat(96, 1_310, 1_720_000, 88_000, 1_390_000),
    ouvrier: stat(2_840, 31_400, 61_300_000, 1_244_000, 49_800_000, 11),
    relecteur: stat(1_190, 9_870, 18_200_000, 301_000, 15_100_000, 3),
    atelier: stat(64, 1_020, 1_460_000, 61_000, 1_050_000),
  };
  const roles = Object.values(byRole);
  const sum = (k: string) => roles.reduce((a: number, r: Any) => a + r[k], 0);
  const total = empty ? stat(0, 0, 0, 0, 0) : stat(sum("requests"), sum("ms") / 1000, sum("input"), sum("output"), sum("cacheRead"), sum("errors"));
  const days = Array.from({ length: 7 }, (_, i) => new Date(NOW - (6 - i) * DAY).toISOString().slice(0, 10));
  const prod = b === tp;
  const runsByDay = prod ? days.map((day, i) => ({ day, ok: [6, 9, 4, 11, 8, 13, 7][i], ko: [2, 3, 1, 2, 4, 1, 2][i], runMinutes: [210, 340, 150, 420, 380, 470, 260][i] })) : [];
  return {
    since: prod ? NOW - 6 * DAY - 5 * 60 * MIN : NOW - 50 * MIN,
    inference: {
      total, byRole,
      byDay: empty ? [] : days.map((day, i) => ({ day, ...stat([380, 610, 290, 820, 700, 980, 822][i], [3400, 6800, 2500, 9100, 7900, 11800, 6060][i], 1e7, 2.6e5, 8e6) })),
    },
    runs: prod ? {
      total: 83, running: b.factory.running.length, ok: 58, ko: 15, tokens: { input: 74_100_000, output: 1_512_000 },
      wallHours: 151.2, workerHours: 37.5,
      phases: { preparation: { medianMs: 41_000, totalMs: 3_900_000 }, travail: { medianMs: 14.2 * 60_000, totalMs: 95_000_000 }, controles: { medianMs: 3.1 * 60_000, totalMs: 19_000_000 },
        relecture: { medianMs: 4.6 * 60_000, totalMs: 22_000_000 }, integration: { medianMs: 52_000, totalMs: 4_100_000 } },
      byType: {
        code: { ok: 31, ko: 8, medianMinutes: 21.4, firstTryRate: 0.68 }, asset: { ok: 9, ko: 3, medianMinutes: 34.8, firstTryRate: 0.56 },
        shader: { ok: 6, ko: 2, medianMinutes: 26.1, firstTryRate: 0.5 }, integration: { ok: 7, ko: 1, medianMinutes: 12.3, firstTryRate: 0.86 },
        correctif: { ok: 4, ko: 1, medianMinutes: 9.7, firstTryRate: 0.75 }, architecture: { ok: 1, ko: 0, medianMinutes: 48, firstTryRate: 1 },
      },
      byDay: runsByDay,
      gates: {
        gdlint: { runs: 81, fails: 4, medianMs: 2_100 }, import: { runs: 79, fails: 6, medianMs: 18_400 }, tests: { runs: 76, fails: 12, medianMs: 41_000 },
        captures: { runs: 52, fails: 3, medianMs: 64_000 }, perimetre: { runs: 81, fails: 2, medianMs: 300 },
      },
    } : { total: 0, running: 0, ok: 0, ko: 0, tokens: { input: 0, output: 0 }, wallHours: 0, workerHours: 0,
      phases: Object.fromEntries(["preparation", "travail", "controles", "relecture", "integration"].map((p) => [p, { medianMs: null, totalMs: 0 }])), byType: {}, byDay: [], gates: {} },
    tickets: (() => {
      const work = b.tickets.filter((t) => !["epic", "architecture"].includes(t.type));
      return { byStatus: Object.fromEntries([...new Set(work.map((t) => t.status))].map((st) => [st, work.filter((t) => t.status === st).length])), total: work.length };
    })(),
  };
}

app.get("/api/metrics", (_q, res) => void res.json(metricsOf(B())));
app.get("/api/assets", (_q, res) => void res.json({ assets: assetsList(B()), ateliers: [...atelierStore(B()).items].sort((a, b) => b.updatedAt - a.updatedAt) }));
const assetDef = (b: Bundle, path: string) => assetDefs(b).find((d) => d.path === path);
app.get("/api/assets/history", (req, res) => {
  const d = assetDef(B(), String(req.query.path ?? ""));
  if (!d) return fail(res, 400, "Chemin hors des assets");
  res.json({ history: d.history.map(({ file: _f, ...h }) => h) });
});
app.get("/api/assets/file", (req, res) => {
  const d = assetDef(B(), String(req.query.path ?? ""));
  if (!d) return fail(res, 400, "Chemin hors des assets");
  const rev = String(req.query.rev ?? "");
  if (!/^[0-9a-f]{4,40}$/i.test(rev)) return fail(res, 400, "Révision invalide");
  const h = d.history.find((x) => x.hash.startsWith(rev) || rev.startsWith(x.hash));
  if (!h) return fail(res, 400, `fatal: path '${d.path}' does not exist in '${rev}'`);
  const f = h.file();
  res.type(f.type).send(f.data);
});
app.get("/api/ateliers", (_q, res) => void res.json({ ateliers: [...atelierStore(B()).items].sort((a, b) => b.updatedAt - a.updatedAt) }));
app.get("/api/ateliers/:id", (req, res) => {
  const a = atelierById(B(), req.params.id);
  if (!a) return fail(res, 404, `Atelier introuvable : ${req.params.id}`);
  res.json(a);
});
app.post("/api/ateliers", (req, res) => {
  const b = B();
  const s = atelierStore(b);
  const bd = req.body ?? {};
  const titre = typeof bd.titre === "string" ? bd.titre.trim() : "";
  const description = typeof bd.description === "string" ? bd.description.trim() : "";
  if (!titre) return fail(res, 400, "Titre obligatoire");
  if (!description) return fail(res, 400, "Description obligatoire");
  if (bd.cible && !assetDef(b, bd.cible)) return fail(res, 400, `Asset introuvable : ${bd.cible}`);
  const images: string[] = Array.isArray(bd.images) ? bd.images.filter((x: unknown) => typeof x === "string") : [];
  const now = Date.now();
  const kind = (typeof bd.kind === "string" && bd.kind) || (bd.cible ? ASSET_KINDS[extOf(bd.cible)] : "modele");
  const a: Any = {
    id: `A-${s.next++}`, titre, description, kind, cible: bd.cible || null, usage: typeof bd.usage === "string" ? bd.usage.trim() : "",
    statut: "preparation", conversationId: atelierCid++, worktree: "", versions: [], ticketId: null, createdAt: now, updatedAt: now,
  };
  a.worktree = `/home/usine/worktrees/atelier-${a.id}`;
  s.items.push(a);
  atelierConversation(a.conversationId, a, [msg(now, "system", "Tu es l'agent de l'atelier d'assets.")]);
  addEvent(null, "atelier", "info", `atelier ${a.id} ouvert : ${a.titre} (préparation de la copie de travail)`, b);
  changed();
  setTimeout(() => {
    a.statut = "en_cours"; a.updatedAt = Date.now();
    const conv = conversations.get(a.conversationId);
    conv.messages.push(msg(Date.now(), "user", atelierHead(a) + (images.length ? `\n\nImages de référence : ${images.join(", ")}` : "")));
    pushConv(a.conversationId);
    atelierWork(b, a, "Je regarde les références et je pose une première silhouette.", "silhouette générale, proportions d'après la description, sans détails fins.", 4000);
  }, 2500);
  res.status(201).json(a);
});
app.post("/api/ateliers/:id/message", (req, res) => {
  const b = B();
  const a = atelierById(b, req.params.id);
  if (!a) return fail(res, 404, `Atelier introuvable : ${req.params.id}`);
  const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
  const images: string[] = Array.isArray(req.body?.images) ? req.body.images.filter((x: unknown) => typeof x === "string") : [];
  if (!text && !images.length) return fail(res, 400, "Message vide");
  if (a.statut !== "en_cours") return fail(res, 400, `Atelier ${a.id} : ${a.statut === "preparation" ? "encore en préparation" : "fermé"}`);
  const conv = conversations.get(a.conversationId);
  if (conv.busy) return fail(res, 409, "L'agent travaille encore sur la version précédente");
  const scopePrefix = req.body?.cible === "piece" && req.body?.piece ? `[Pièce « ${req.body.piece} »] ` : req.body?.cible === "assemblage" ? "[Assemblage] " : "";
  conv.messages.push(msg(Date.now(), "user", scopePrefix + text + (images.length ? `\n\n${images.map((p) => `![image jointe](/api/files?path=${encodeURIComponent(p)})`).join(" ")}` : "")));
  a.updatedAt = Date.now();
  pushConv(a.conversationId);
  atelierWork(b, a, `L'humain demande : « ${text.slice(0, 80)} ». J'ajuste la source et je rends.`, `j'ai pris en compte « ${text.slice(0, 90)} ».`);
  res.json(a);
});
app.post("/api/ateliers/:id/valider", (req, res) => {
  const b = B();
  const a = atelierById(b, req.params.id);
  if (!a) return fail(res, 404, `Atelier introuvable : ${req.params.id}`);
  if (a.statut !== "en_cours") return fail(res, 400, `Atelier ${a.id} : ${a.statut === "valide" ? "déjà validé" : "fermé"}`);
  if (!a.versions.length) return fail(res, 400, "Aucune version à valider");
  if (typeof req.body?.version !== "number" && a.assemblage?.placements.length) {
    const slug = a.titre.toLowerCase().normalize("NFD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
    const dest = `assets_utilisateur/atelier/${a.id}-${slug}/${slug}.glb`;
    b.uploads.set(dest, fromMock("player_ship.glb"));
    const t = T(++seq, `Intégrer l'asset « ${a.titre} » (atelier ${a.id})`, "brouillon", "asset", null, ["atelier"],
      { created: iso(Date.now()), updated: iso(Date.now()), files: [dest], body: `## Contexte\n\nAssemblage validé dans l'atelier ${a.id} : \`${dest}\` (pièces fusionnées, matières incluses).\n` });
    b.tickets.push(t);
    a.statut = "valide"; a.ticketId = t.id; a.updatedAt = Date.now();
    addEvent(t.id, "atelier", "ok", `atelier ${a.id} validé (assemblage) : ticket ${t.id}`, b);
    computeTickets(b); changed();
    return void res.json(a);
  }
  const n = typeof req.body?.version === "number" ? req.body.version : a.versions.length;
  const v = a.versions.find((x: Any) => x.n === n);
  if (!v) return fail(res, 400, `Version ${n} introuvable`);
  const name = v.fichier.split("/").pop();
  const slug = a.titre.toLowerCase().normalize("NFD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
  const dest = `assets_utilisateur/atelier/${a.id}-${slug}/${name}`;
  const file = atelierStore(b).files.get(v.fichier)!;
  b.uploads.set(dest, file());
  const note = typeof req.body?.note === "string" && req.body.note.trim() ? req.body.note.trim() : null;
  const t = T(++seq, `Intégrer l'asset d'atelier ${a.id} : ${a.titre}`, "brouillon", "asset", null, ["atelier"],
    { created: iso(Date.now()), updated: iso(Date.now()), files: [dest], body: `## Contexte\n\nAsset validé dans l'atelier ${a.id} (version ${n}) : \`${dest}\`.\n\nUsage : ${a.usage || "—"}${note ? `\n\nNote de l'humain : ${note}` : ""}\n` });
  b.tickets.push(t);
  a.statut = "valide"; a.ticketId = t.id; a.updatedAt = Date.now();
  conversations.get(a.conversationId)?.messages.push(msg(Date.now(), "user", `Version ${n} validée par l'humain${note ? ` : ${note}` : ""}. Ticket ${t.id} créé.`));
  pushConv(a.conversationId);
  addEvent(t.id, "atelier", "ok", `atelier ${a.id} : version ${n} validée, commitée dans ${dest} ; ticket ${t.id} créé`, b);
  computeTickets(b); changed();
  res.json(a);
});
app.post("/api/ateliers/:id/abandonner", (req, res) => {
  const b = B();
  const a = atelierById(b, req.params.id);
  if (!a) return fail(res, 404, `Atelier introuvable : ${req.params.id}`);
  if (a.statut === "valide") return fail(res, 400, `Atelier ${a.id} : déjà validé`);
  a.statut = "abandonne"; a.updatedAt = Date.now();
  const conv = conversations.get(a.conversationId);
  if (conv) { conv.busy = false; conv.live = null; pushConv(a.conversationId); }
  addEvent(null, "atelier", "warn", `atelier ${a.id} abandonné`, b);
  changed();
  res.json(a);
});

app.put("/api/ateliers/:id/assemblage", (req, res) => {
  const b = B();
  const a = atelierById(b, req.params.id);
  if (!a) return fail(res, 404, `Atelier introuvable : ${req.params.id}`);
  if (a.statut !== "en_cours") return fail(res, 400, `Atelier ${a.id} : ${a.statut}`);
  const bd = req.body ?? {};
  if (!Array.isArray(bd.placements)) return fail(res, 400, "placements : liste attendue");
  const pieces = new Set(a.versions.map((v: Any) => v.piece ?? "principal"));
  const count = new Map<string, number>();
  const vec = (v: unknown, d: number[]) => (Array.isArray(v) && v.length === 3 && v.every((c) => typeof c === "number" && Number.isFinite(c)) ? v : d);
  const placements = [];
  for (const p of bd.placements as Any[]) {
    if (!pieces.has(p?.piece)) return fail(res, 400, `Pièce inconnue : « ${p?.piece} »`);
    const k = (count.get(p.piece) ?? 0) + 1;
    count.set(p.piece, k);
    placements.push({ id: `${p.piece}-${k}`, piece: p.piece, position: vec(p.position, [0, 0, 0]), rotation: vec(p.rotation, [0, 0, 0]), echelle: vec(p.echelle, [1, 1, 1]) });
  }
  const materiaux: Record<string, Any> = {};
  for (const [k, r] of Object.entries((bd.materiaux ?? {}) as Record<string, Any>)) {
    const x = { ...r };
    // Comme le serveur : une texture envoyée (pièce jointe) est figée dans le dossier de l'atelier.
    if (typeof x.texture === "string" && !x.texture.startsWith(`.usine/atelier/${a.id}/`)) {
      const up = b.uploads.get(x.texture);
      if (!up) return fail(res, 400, `Texture introuvable : ${x.texture}`);
      const dest = `.usine/atelier/${a.id}/textures/${x.texture.split("/").pop()}`;
      atelierStore(b).files.set(dest, () => up);
      x.texture = dest;
    }
    materiaux[k] = x;
  }
  const prev = a.assemblage ?? { rev: 0, apercu: null, apercuRev: 0 };
  a.assemblage = {
    ...prev,
    rev: prev.rev + 1,
    placements,
    versions: bd.versions ?? {},
    materiaux,
    ...(Array.isArray(bd.animations) ? { animations: bd.animations } : {}),
    ...(Array.isArray(bd.points) ? { points: bd.points } : {}),
    fichier: null,
    parHumain: true,
  };
  a.updatedAt = Date.now();
  changed();
  res.json(a);
});
app.post("/api/ateliers/:id/apercu", (req, res) => {
  const a = atelierById(B(), req.params.id);
  if (!a?.assemblage) return fail(res, 404, "Pas d'assemblage");
  // La maquette n'a pas Godot : une planche factice tient lieu de rendu.
  a.assemblage.apercu = `.usine/atelier/${a.id}/assemblage/apercu-r${a.assemblage.rev}.png`;
  a.assemblage.apercuRev = a.assemblage.rev;
  setTimeout(() => res.json(a), 1200);
});
app.post("/api/ateliers/:id/forme", (req, res) => {
  const b = B();
  const a = atelierById(b, req.params.id);
  if (!a) return fail(res, 404, `Atelier introuvable : ${req.params.id}`);
  const { mode = "nouvelle", nom, forme = "box", position = [0, 0, 0], rotation = [0, 0, 0], echelle = [1, 1, 1] } = req.body ?? {};
  if (mode === "nouvelle") {
    const piece = String(nom || forme).toLowerCase().replace(/[^a-z0-9_-]+/g, "_") || "forme";
    const n = a.versions.length + 1;
    const fichier = `.usine/atelier/${a.id}/v${n}/${piece}.glb`;
    const sample = assetDefs(b).find((x) => extOf(x.path) === ".glb");
    if (sample) atelierStore(b).files.set(fichier, () => sample.history[0].file());
    a.versions.push({ n, piece, fichier, source: null, apercu: null, note: `Forme simple (${forme})`, at: Date.now() });
    a.assemblage ??= { rev: 0, placements: [], versions: {}, materiaux: {}, fichier: null, apercu: null, apercuRev: 0, parHumain: true };
    a.assemblage.placements.push({ id: `${piece}-1`, piece, position, rotation, echelle });
    a.assemblage.rev++;
  }
  a.updatedAt = Date.now();
  changed();
  res.json(a);
});
app.post("/api/ateliers/:id/booleen", (req, res) => {
  const a = atelierById(B(), req.params.id);
  if (!a?.assemblage) return fail(res, 404, "Pas d'assemblage");
  const { cibleId, outilId, retirerOutil = true } = req.body ?? {};
  if (retirerOutil && outilId) a.assemblage.placements = a.assemblage.placements.filter((p: Any) => p.id !== outilId);
  a.assemblage.rev++;
  a.updatedAt = Date.now();
  changed();
  res.json(a);
});
app.post("/api/ateliers/:id/simplifier", (req, res) => {
  const a = atelierById(B(), req.params.id);
  if (!a) return fail(res, 404, `Atelier introuvable : ${req.params.id}`);
  const ratio = Math.max(0.05, Math.min(1, Number(req.body?.ratio) || 0.5));
  const v = a.versions.at(-1);
  const before = { triangles: 10784, vertices: 9040, bytes: 285104, materials: 5 };
  const after = { triangles: Math.round(before.triangles * ratio), vertices: Math.round(before.vertices * ratio), bytes: Math.round(before.bytes * ratio), materials: 5 };
  res.json({ before, after, fichier: v?.fichier ?? "", source: v?.fichier ?? "" });
});
app.post("/api/assets/simplifier", (req, res) => {
  const b = B();
  const path = String(req.body?.path ?? "");
  const ratio = Math.max(0.05, Math.min(1, Number(req.body?.ratio) || 0.5));
  const before = { triangles: 10784, vertices: 9040, bytes: 285104, materials: 5 };
  const after = { triangles: Math.round(before.triangles * ratio), vertices: Math.round(before.vertices * ratio), bytes: Math.round(before.bytes * ratio), materials: 5 };
  if (req.body?.preview) return res.json({ before, after, fichier: path });
  addEvent(null, "assets", "ok", `${path.split("/").pop()} simplifié : ${before.triangles} → ${after.triangles} triangles`, b);
  changed();
  res.json({ before, after, path });
});

/** Fichiers servis par /api/files en plus des documents : assets du jeu et versions d'atelier. */
function assetFile(b: Bundle, p: string): Blob_ | null {
  const v = atelierStore(b).files.get(p);
  if (v) return v();
  const d = assetDef(b, p);
  return d && FILE_TYPES[extOf(p)] ? d.history[0].file() : null;
}

/* ----- Snapshots (maquette) ----- */
const mockSnapshots = [
  {
    tag: "snap/20261217-101500-fin-m1-stable",
    name: "Fin M1 stable",
    note: "Vol atmosphérique + terrain validés sans régression.",
    commit: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    shortCommit: "a1b2c3d",
    commitSubject: "T-0042 : Validation jalon M1",
    createdAt: Date.now() - 4 * 3600_000,
    isCurrent: false,
    commitsAhead: 6,
    commitsBehind: 0,
    auto: false,
  },
];
let mockHead = "9f8e7d6c5b4a3210fedcba9876543210abcdef12";

app.get("/api/snapshots", (_req, res) => {
  res.json({ head: mockHead, branch: "main", dirty: [], snapshots: mockSnapshots });
});
app.post("/api/snapshots", (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const note = String(req.body?.note ?? "").trim();
  if (!name) return fail(res, 400, "Nom du snapshot obligatoire");
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "snap";
  const item = {
    tag: `snap/${Date.now()}-${slug}`,
    name,
    note,
    commit: mockHead,
    shortCommit: mockHead.slice(0, 7),
    commitSubject: "État courant (maquette)",
    createdAt: Date.now(),
    isCurrent: true,
    commitsAhead: 0,
    commitsBehind: 0,
    auto: false,
  };
  for (const s of mockSnapshots) s.isCurrent = s.commit === mockHead;
  mockSnapshots.unshift(item);
  addEvent(null, "snapshot", "ok", `snapshot créé : ${item.name} (${item.tag})`, B());
  changed();
  res.status(201).json(item);
});
app.post("/api/snapshots/rollback", (req, res) => {
  const tag = String(req.body?.tag ?? "").trim();
  const target = mockSnapshots.find((s) => s.tag === tag);
  if (!target) return fail(res, 404, `Snapshot introuvable : ${tag}`);
  mockHead = target.commit;
  for (const s of mockSnapshots) {
    s.isCurrent = s.commit === mockHead;
    if (s.isCurrent) { s.commitsAhead = 0; s.commitsBehind = 0; }
  }
  const b = B();
  b.factory.paused = true;
  addEvent(null, "snapshot", "warn", `rollback vers « ${target.name} » (${tag}) — usine mise en pause`, b);
  changed();
  res.json({ rolledBackTo: target, backup: null, tickets: b.tickets.length });
});
app.delete("/api/snapshots", (req, res) => {
  const tag = String(req.query.tag ?? "").trim();
  const i = mockSnapshots.findIndex((s) => s.tag === tag);
  if (i < 0) return fail(res, 404, `Snapshot introuvable : ${tag}`);
  mockSnapshots.splice(i, 1);
  changed();
  res.json({ ok: true });
});

/* ----- Assistance IA externe (maquette) ----- */

app.get("/api/assist/guide", (req, res) => {
  const b = B();
  const base = `${req.protocol || "http"}://${req.get("host") || `127.0.0.1:${PORT}`}`;
  res.type("text/markdown; charset=utf-8").send(
    `# Guide d'assistance IA externe — ${b.name}\n\n- URL : \`${base}\`\n- Phase : \`${b.phase}\`\n- CLI : \`tools/assist.sh\`\n`,
  );
});

app.get("/api/assist/context", (_req, res) => {
  const b = B();
  res.json({
    project: { slug: b.slug, name: b.name, description: b.description, dir: `/tmp/${b.slug}`, phase: b.phase, branch: "main", head: mockHead, dirtyFiles: [] },
    factory: { paused: b.factory.paused, parallel: b.factory.parallel, activeRuns: b.runs.filter((r) => r.status === "running").length, modelOk: true },
    currentMilestone: b.milestones[0]?.id ?? null,
    blocked: b.tickets.filter((t) => t.status === "bloque").map((t) => ({ id: t.id, title: t.title, type: t.type, priority: t.priority, milestone: t.milestone, files: t.files, attempts: t.attempts, assignee: t.assignee, lastRun: null })),
    external: b.tickets.filter((t) => typeof t.assignee === "string" && t.assignee.startsWith("externe")),
    inProgress: [],
    readyCount: b.tickets.filter((t) => t.status === "pret").length,
    recentFailures: [],
    recentEvents: b.timeline.slice(-10),
    perf: [],
    types: ["architecture", "contrat", "code", "integration", "shader", "asset", "correctif", "epic", "test_humain"],
    reserved: ["usine.yaml", "tools/", "tickets/", "docs/", "game/project.godot", "game/addons/", "game/src/core/", "game/src/debug/debug_hook.gd"],
    reservedOverrideTypes: ["architecture", "contrat", "integration"],
  });
});

/* ----- Fichiers ----- */

function fakeImage(p: string) {
  const hue = [...p].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
<defs><radialGradient id="p" cx="40%" cy="35%"><stop offset="0" stop-color="hsl(${hue},55%,62%)"/><stop offset="1" stop-color="hsl(${hue},60%,18%)"/></radialGradient>
<radialGradient id="a" cx="50%" cy="50%"><stop offset=".78" stop-color="rgba(120,170,255,0)"/><stop offset=".86" stop-color="rgba(120,170,255,.55)"/><stop offset="1" stop-color="rgba(120,170,255,0)"/></radialGradient></defs>
<rect width="640" height="400" fill="#05070d"/><circle cx="330" cy="215" r="190" fill="url(#a)"/><circle cx="330" cy="215" r="160" fill="url(#p)"/>
<text x="14" y="388" fill="#8a93a3" font-family="monospace" font-size="13">${p.replace(/[<&>"]/g, "")}</text></svg>`;
}

app.get("/api/files", (req, res) => {
  const b = B();
  const p = String(req.query.path || "").replace(/^\/+/, "");
  const up = b.uploads.get(p);
  if (up) return void res.type(up.type).send(up.data);
  const af = assetFile(b, p);
  if (af) return void res.type(af.type).send(af.data);
  const text = b.files.get(p);
  if (text !== undefined) return void res.type("text/markdown; charset=utf-8").send(text);
  if (p.endsWith(".log")) return void res.type("text/plain").send(`[maquette] journal ${p}\nGodot Engine v4.4.1.stable\n24 tests, 24 réussis\n`);
  if (/\.(png|jpe?g|webp)$/i.test(p)) return void res.type("image/svg+xml").send(fakeImage(p));
  fail(res, 404, "Fichier introuvable");
});
app.get("/vendor/marked.esm.js", (_q, res) => res.type("text/javascript").sendFile(MARKED));
app.use(express.static(WEB));
app.use("/api", (_q, res) => fail(res, 404, "Route inconnue"));

app.listen(PORT, "127.0.0.1", () => console.log(`Maquette de l'usine : http://127.0.0.1:${PORT} (projet ouvert : ${activeSlug ?? "aucun"})`));
