// Les agents : un registre d'extensions commun, puis pour chaque rôle la liste EXACTE de ses outils (tirée de
// usine.yaml) et ses consignes (fichier de prompt). Une conversation pi-durable par agent ; un ouvrier ou un relecteur
// a une conversation neuve à chaque tentative (contexte court = petit modèle plus fiable).
import { readFileSync } from "node:fs";
import { type CompactionSettings, configure, createRegistry, defineExtension, type Extension, GenerationTask, hook, section, type Registry, type ToolRegistration, type Tx } from "@earendil-works/pi-durable";
import { createFitImagesExtension } from "@earendil-works/pi-durable/images/fit";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import { createBashTool, createCodingTools } from "@earendil-works/pi-durable/tools";
import { PROVIDER } from "./llm.ts";
import { conceptionTools, type ConceptionHost } from "./conception.ts";
import { atelierTools } from "./atelier.ts";
import { type Manifest, resolveAsset, type ReviewerDef, type Role, roleMaxTokens, type Thinking } from "./manifest.ts";
import { Skills } from "./skills.ts";
import { godotTools } from "./toolpacks/godot.ts";
import { McpBridge } from "./toolpacks/mcp.ts";
import { guardExtension, pilotTools, shellReadTool, type ToolHost, verdictTool, workerTools } from "./tools.ts";

/** Ce qui précise un agent au-delà de son rôle : le relecteur, ou le type du ticket (spécialité de l'ouvrier). */
export interface AgentSpec { reviewer?: ReviewerDef; type?: string; /** Agent de l'atelier d'assets (conversation avec l'humain). */ atelier?: boolean }

export interface AgentKit {
  registry: Registry;
  extensions: Extension[];
  skills: Skills;
  toolsFor(role: Role, spec?: AgentSpec): ToolRegistration[];
  instructions(role: Role, spec?: AgentSpec): string;
  /** Compaction du pilote : plus tôt et en gardant plus de contexte récent (un petit modèle se perd dans un très long contexte). */
  pilotCompaction(): CompactionSettings;
  configureNew(tx: Tx, cid: number, o: { role: Role; spec?: AgentSpec; cwd: string; thinking?: Thinking | null; title: string }): Promise<void>;
  apiSize: number;
  close(): Promise<void>;
}

const BASH_LIMIT_S = 300;

export async function createAgentKit(m: Manifest, host: ToolHost, chost: ConceptionHost): Promise<AgentKit> {
  const images = await createNodePiImages({ worker: false });
  const coding = createCodingTools({ images });
  const fit = createFitImagesExtension(images);
  const garde = guardExtension();

  const byName = new Map<string, ToolRegistration>();
  for (const t of (coding.tools ?? []) as ToolRegistration[]) byName.set(t.name, t);
  // bash sans délai par défaut : un Godot qui ne quitte pas (script en erreur avant quit()) bloquerait l'agent pour toujours.
  // Toute commande est enveloppée dans « timeout » (300 s, le modèle peut demander moins avec le paramètre timeout).
  const bash = createBashTool({
    prepare: (ex) => {
      const quoted = `'${ex.command.replace(/'/g, "'\\''")}'`;
      ex.command = `timeout -k 10 ${BASH_LIMIT_S} bash -c ${quoted}; c=$?; [ $c -eq 124 ] && echo "[usine] commande arrêtée après ${BASH_LIMIT_S} s (un programme qui ne quitte pas ?)"; exit $c`;
    },
  }) as unknown as ToolRegistration;
  byName.set("bash", bash);
  const codingTools = ((coding.tools ?? []) as ToolRegistration[]).filter((t) => t.name !== "bash");
  const { runCheck, rapport } = workerTools(host);
  const skills = new Skills(m);
  const conception = conceptionTools(chost);
  const own: ToolRegistration[] = [
    runCheck, rapport, verdictTool(host), shellReadTool(), ...pilotTools(host), skills.tool(), ...conception,
    ...atelierTools({
      proposeVersion: (cid, a, cwd) => {
        if (!host.proposeVersion) throw new Error("atelier indisponible");
        return host.proposeVersion(cid, a, cwd);
      },
      assembleAtelier: (cid, a, cwd) => {
        if (!host.assembleAtelier) throw new Error("atelier indisponible");
        return host.assembleAtelier(cid, a, cwd);
      },
      measureReferences: (cid, a, cwd) => {
        if (!host.measureReferences) throw new Error("atelier indisponible");
        return host.measureReferences(cid, a, cwd);
      },
      compareReference: (cid, a, cwd) => {
        if (!host.compareReference) throw new Error("atelier indisponible");
        return host.compareReference(cid, a, cwd);
      },
      generatePiece: (cid, a, cwd) => {
        if (!host.generatePiece) throw new Error("atelier indisponible");
        return host.generatePiece(cid, a, cwd);
      },
      ebaucher: (cid, a, cwd) => {
        if (!host.ebaucher) throw new Error("atelier indisponible");
        return host.ebaucher(cid, a, cwd);
      },
    }),
  ] as unknown as ToolRegistration[];
  let apiSize = 0;
  if (m.toolpacks.godot) {
    const g = godotTools(m);
    apiSize = g.api.size;
    own.push(...(g.tools as unknown as ToolRegistration[]));
  }
  const mcp = new McpBridge(m);
  own.push(...(await mcp.tools((msg) => host.event(null, "mcp", "warn", msg))));
  for (const t of own) byName.set(t.name, t);

  const outils = defineExtension({ name: "usine-outils", tools: [...own, bash] });
  // Section recalculée avant chaque requête et réécrite en entier après une compaction : le pilote ne peut pas « oublier »
  // son rôle ni l'état de l'usine, quel que soit le résumé de sa conversation.
  const tableau = defineExtension({
    name: "usine-tableau",
    sections: [section("tableau_de_bord", (input) => host.pilotBoard?.(input.conversationId as unknown as number))],
  });
  // Mesure du temps d'inférence : du départ de la requête au modèle jusqu'à sa réponse finale (par tâche de génération).
  const started = new Map<string, number>();
  const mesures = defineExtension({
    name: "usine-mesures",
    hooks: [
      hook(GenerationTask, {
        beforeProviderRequest: (req, api) => {
          if (!started.has(String(api.taskId))) started.set(String(api.taskId), Date.now());
          // Plafond de réponse du rôle de la conversation (pilote, concepteur, ouvrier, relecteur).
          const max = host.maxTokensFor?.(api.conversationId as unknown as number);
          const body = req.payload as Record<string, unknown> | null;
          if (!max || req.model.api !== "openai-completions" || !body || typeof body !== "object") return undefined;
          const field = "max_completion_tokens" in body ? "max_completion_tokens" : "max_tokens";
          return { payload: { ...body, [field]: max } };
        },
        afterResponse: (msg, api) => {
          const key = String(api.taskId);
          const t0 = started.get(key);
          started.delete(key);
          if (t0 === undefined) return;
          const u = (msg as { usage?: { input?: number; output?: number; cacheRead?: number } }).usage;
          const error = (msg as { stopReason?: string }).stopReason === "error" || (msg as { stopReason?: string }).stopReason === "aborted";
          host.recordInference?.(api.conversationId as unknown as number, Date.now() - t0, u, error);
        },
      }),
    ],
  });
  const extensions = [{ ...coding, tools: codingTools }, fit, garde, outils, tableau, mesures] as Extension[];
  const registry = createRegistry();
  for (const e of extensions) registry.install(e);

  const PILOT_TICKET_TOOLS = ["lister_tickets", "lire_ticket", "creer_ticket", "modifier_ticket", "commenter_ticket", "demander_humain", "rediger_fiche_test", "chercher_usages"];
  /** Traduit les noms de usine.yaml en outils réels. */
  const expand = (names: string[]): ToolRegistration[] => {
    const out = new Set<string>();
    for (const n of names) {
      if (n === "view_capture") out.add("read");
      else if (n === "bash_lecture") out.add("shell_lecture");
      else if (n === "tickets") for (const t of PILOT_TICKET_TOOLS) out.add(t);
      else if (n === "conception") for (const t of conception) out.add(t.name);
      else if (n.startsWith("mcp_") && !byName.has(n)) for (const k of byName.keys()) { if (k.startsWith(`${n}_`)) out.add(k); }
      else if (byName.has(n)) out.add(n);
      else host.event(null, "config", "warn", `outil inconnu dans usine.yaml : ${n}`);
    }
    return [...out].map((n) => byName.get(n)!).filter(Boolean);
  };

  const toolsFor = (role: Role, spec: AgentSpec = {}) => {
    if (role === "concepteur") return expand(m.agents.concepteur.tools);
    if (role === "pilote") return expand(m.agents.pilote.tools);
    if (spec.atelier)
      return expand([...m.agents.ouvrier.tools.filter((t) => t !== "rapport" && t !== "run_check"), ...(m.agents.specialites.asset?.tools ?? ["godot_asset"]), "proposer_version", "assembler", "mesurer_references", "generer_piece", "ebaucher", "comparer_reference"]);
    if (role === "ouvrier") return expand([...m.agents.ouvrier.tools, ...(spec.type ? (m.agents.specialites[spec.type]?.tools ?? []) : [])]);
    return expand(["read", "bash_lecture", "verdict", ...(spec.reviewer?.tools ?? [])]);
  };

  const prompt = (path: string) => {
    const file = resolveAsset(m, path);
    if (!file) throw new Error(`prompt introuvable : ${path}`);
    return readFileSync(file, "utf8").trim();
  };
  const instructions = (role: Role, spec: AgentSpec = {}) => {
    const vars = (s: string) =>
      s
        .replaceAll("{projet}", m.project.name)
        .replaceAll("{description}", m.project.description)
        .replaceAll("{references}", m.project.references.map((r) => `- ${r}`).join("\n"))
        .replaceAll("{brief}", m.project.brief.map((r) => `- ${r}`).join("\n"))
        .replaceAll("{types}", m.tickets.types.map((t) => `- ${t.id} : ${t.description}`).join("\n"))
        .replaceAll("{jalons}", m.tickets.milestones.map((x) => `- ${x.id} : ${x.title}${x.objectif ? ` — ${x.objectif}` : ""}`).join("\n") || "(pas encore définis)")
        .replaceAll("{reserves}", m.workspace.reserved.map((r) => `- ${r}`).join("\n"))
        .replaceAll("{skills}", skills.catalog() || "(aucun)");
    if (role === "concepteur") return vars(prompt(m.agents.concepteur.prompt));
    if (role === "pilote") return vars(prompt(m.agents.pilote.prompt));
    if (spec.atelier) {
      const sp = m.agents.specialites.asset;
      return vars(sp?.prompt ? `${prompt("prompts/atelier.md")}\n\n${prompt(sp.prompt)}` : prompt("prompts/atelier.md"));
    }
    if (role === "ouvrier") {
      const sp = spec.type ? m.agents.specialites[spec.type] : undefined;
      return vars(sp?.prompt ? `${prompt(m.agents.ouvrier.prompt)}\n\n${prompt(sp.prompt)}` : prompt(m.agents.ouvrier.prompt));
    }
    return vars(`${prompt("prompts/relecteur-commun.md")}\n\n${prompt(spec.reviewer!.prompt)}`);
  };

  // Seuil : la moitié de la fenêtre (au plus 128 k jetons de contexte, ou le réglage du personnel), et toujours de quoi
  // écrire une réponse complète. Recalculé à chaque appel : le personnel peut changer la fenêtre ou le seuil.
  const pilotCompaction = (): CompactionSettings => {
    const win = m.models.contextWindow;
    const limit = Math.min(m.models.pilotCompactAt ?? 131_072, Math.floor(win * 0.85));
    return {
      enabled: true,
      reserveTokens: Math.max(win - limit, roleMaxTokens(m, "pilote") + 8192),
      keepRecentTokens: Math.min(40_000, Math.floor(limit / 3)),
      backgroundTokens: Math.min(24_576, Math.floor(limit / 5)),
    };
  };

  return {
    registry,
    extensions,
    pilotCompaction,
    skills,
    toolsFor,
    instructions,
    apiSize,
    async configureNew(tx, cid, o) {
      const rm = m.models.roles[o.role];
      const sp = o.role === "ouvrier" && o.spec?.type ? m.agents.specialites[o.spec.type] : undefined;
      await configure(tx, cid as never, {
        model: { provider: PROVIDER, modelId: rm.model },
        thinkingLevel: o.thinking ?? sp?.thinking ?? rm.thinking,
        extensions,
        tools: toolsFor(o.role, o.spec),
        instructions: instructions(o.role, o.spec),
        cwd: o.cwd,
        ...(o.role === "pilote" ? { compaction: pilotCompaction() } : {}),
      });
    },
    close: () => mcp.close(),
  };
}
