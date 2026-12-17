// Phase de conception : l'agent concepteur interroge l'humain (formulaires de questions, demandes d'assets), écrit le
// document de conception section par section et définit les jalons. Le code vérifie que tout est complet avant de
// soumettre la conception à l'humain ; après son approbation, l'usine passe à l'architecture puis à la production.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { defineDoc, defineTool } from "@earendil-works/pi-durable";
import { arr, bool, obj, oneOf, opt, str } from "@earendil-works/pi-schema";
import { type MilestoneDef, type Manifest, withMilestones } from "./manifest.ts";

export type Phase = "conception" | "validation_conception" | "architecture" | "production";

export const SECTIONS = [
  { id: "pitch", titre: "Pitch et intention", aide: "Le jeu en 3 phrases, le joueur visé, l'émotion recherchée, ce qui le rend unique, les références." },
  { id: "gameplay", titre: "Gameplay", aide: "Boucle de jeu (30 s, 5 min, 1 h), contrôles exacts (touches, souris, manette), caméra, règles, progression, victoire et défaite, difficulté." },
  { id: "monde", titre: "Monde et décor", aide: "Lieux, échelle en mètres, géographie, ambiance, cycle jour/nuit, météo, ce que le joueur voit en premier." },
  { id: "personnages", titre: "Personnages, ennemis, objets", aide: "Joueur, ennemis, PNJ, objets : rôle, capacités chiffrées, comportement (IA), apparence." },
  { id: "direction_artistique", titre: "Direction artistique", aide: "Style (low-poly, réaliste, stylisé…), palette, éclairage, effets, références visuelles fournies." },
  { id: "assets", titre: "Assets", aide: "Liste complète : modèles 3D, textures/matériaux, effets, sons, musiques, interface, polices. Pour chacun : source (fourni par l'humain, généré par l'usine, procédural)." },
  { id: "interface", titre: "Interface", aide: "ATH (informations, position), menus, écrans (titre, pause, fin), messages au joueur." },
  { id: "audio", titre: "Audio", aide: "Effets sonores, musiques, ambiances : quand, quel style, généré ou fourni." },
  { id: "technique", titre: "Choix techniques", aide: "3D/2D, échelle, physique (Jolt), terrain (Voxel Tools, Terrain3D, maillages), navigation (Recast), IA (LimboAI), effets (Effekseer), performances visées, plateforme." },
  { id: "perimetre", titre: "Périmètre et risques", aide: "Ce qui est dans la première version (MVP), ce qui est exclu, les risques et comment les réduire." },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];

export type Question = {
  id: string; question: string; type: "choix" | "choix_multiple" | "texte" | "nombre" | "oui_non";
  options: string[] | null; recommande: string | null; aide: string | null;
};
export type AssetRequest = {
  id: string; categorie: string; description: string; usage: string; obligatoire: boolean;
  decision: "fichier" | "generer" | "inutile" | null; fichiers: string[]; note: string | null;
};

export type ProjectState = {
  phase: Phase;
  conceptionConversationId: number | null;
  questions: { intro: string; items: Question[]; askedAt: number } | null;
  assets: AssetRequest[];
  submittedAt: number | null;
  approvedAt: number | null;
  rejections: string[];
  architectureTicket: string | null;
  rounds: number;               // formulaires de questions posés (l'entretien doit être réel)
  /** Cycle de conception : 1 = création du jeu ; 2, 3… = suites (« continuer le jeu ») lancées depuis la production. */
  cycle?: number;
  /** Début du cycle courant et jalons figés (commencés ou validés : le concepteur ne peut plus les changer). */
  cycleStartedAt?: number | null;
  lockedMilestones?: string[];
  /** Jalons existants au début du cycle (un cycle de suite doit en ajouter ou en reprendre au moins un). */
  cycleMilestones?: string[];
  /** Historique des cycles de suite : l'intention donnée par l'humain. */
  cycles?: { n: number; intent: string; startedAt: number; approvedAt: number | null; architectureTicket?: string | null }[];
  /** Cycle d'origine de chaque jalon (absent = cycle 1). */
  milestoneCycles?: Record<string, number>;
};

const checkpointWhen = (_v: unknown, _o: readonly unknown[], info: { deltasSinceBase?: number }) => (info.deltasSinceBase ?? 0) >= 20;

export const initialProject = (): ProjectState => ({
  phase: "conception", conceptionConversationId: null, questions: null, assets: [], submittedAt: null, approvedAt: null,
  rejections: [], architectureTicket: null, rounds: 0,
});

export const ProjectDoc = defineDoc<ProjectState>({
  kind: "usine.projet",
  version: 1,
  scope: "session",
  checkpointWhen,
  initial: () => initialProject(),
});

export interface ConceptionHost {
  m: Manifest;
  state(): ProjectState;
  save(mut: (s: ProjectState) => void): Promise<void>;
  event(kind: string, level: "info" | "ok" | "warn" | "error", message: string): void;
}

const text = (t: string) => ({ output: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ output: [{ type: "text" as const, text: t }], isError: true });

export const conceptionDir = (m: Manifest) => join(m.root, "docs", "conception");
const sectionFile = (m: Manifest, id: string) => {
  const i = SECTIONS.findIndex((s) => s.id === id);
  return join(conceptionDir(m), `${String(i + 1).padStart(2, "0")}-${id.replace(/_/g, "-")}.md`);
};

export function sectionStatus(m: Manifest) {
  return SECTIONS.map((s) => {
    const f = sectionFile(m, s.id);
    const content = existsSync(f) ? readFileSync(f, "utf8") : "";
    return { id: s.id, titre: s.titre, path: relative(m.root, f), chars: content.length, done: content.trim().length >= 300 };
  });
}

/** Ce qui manque pour soumettre la conception (vide = prête). Le code décide, pas l'agent. */
export function conceptionProblems(m: Manifest, s: ProjectState): string[] {
  if ((s.cycle ?? 1) > 1) return continuationProblems(m, s);
  const p: string[] = [];
  for (const sec of sectionStatus(m)) if (!sec.done) p.push(`section « ${sec.titre} » ${sec.chars ? "trop courte (300 caractères minimum)" : "pas écrite"} (ecrire_section ${sec.id})`);
  const ms = m.tickets.milestones;
  if (ms.length < 2) p.push("jalons : au moins 2 (definir_jalons), le premier jouable le plus tôt possible");
  for (const x of ms) if (!x.sortie?.length) p.push(`jalon ${x.id} : critères de sortie manquants`);
  for (const a of s.assets) if (a.obligatoire && !a.decision) p.push(`asset « ${a.id} » : l'humain n'a pas encore répondu`);
  if (s.questions) p.push("des questions attendent encore la réponse de l'humain");
  if ((s.rounds ?? 0) < 2) p.push("entretien trop court : au moins 2 formulaires de questions (poser_questions) ; l'humain en sait plus que les documents");
  if (!s.assets.length)
    p.push("aucune demande d'assets : appelle demander_assets (modèles, textures, sons, images de référence du style…), même si l'usine peut tout générer : l'humain a peut-être des fichiers");
  for (const sec of sectionStatus(m)) {
    if (!sec.chars) continue;
    const c = readFileSync(join(m.root, sec.path), "utf8");
    if (/\b(TODO|TBD|à définir|à compléter)\b/i.test(c)) p.push(`section « ${sec.titre} » contient encore « à définir » : tranche ou demande à l'humain`);
  }
  return p;
}

/** Cycle de suite : le jeu existe ; il faut un vrai entretien, une conception mise à jour et du travail à faire. */
function continuationProblems(m: Manifest, s: ProjectState): string[] {
  const p: string[] = [];
  for (const sec of sectionStatus(m)) if (!sec.done) p.push(`section « ${sec.titre} » ${sec.chars ? "trop courte (300 caractères minimum)" : "pas écrite"} (ecrire_section ${sec.id})`);
  if ((s.rounds ?? 0) < 1) p.push("entretien : au moins 1 formulaire de questions (poser_questions) sur la suite du jeu");
  if (s.questions) p.push("des questions attendent encore la réponse de l'humain");
  for (const a of s.assets) if (a.obligatoire && !a.decision) p.push(`asset « ${a.id} » : l'humain n'a pas encore répondu`);
  const locked = new Set(s.lockedMilestones ?? []);
  const open = m.tickets.milestones.filter((x) => !locked.has(x.id));
  if (!open.length) p.push("aucun jalon à réaliser : ajoute au moins un nouveau jalon pour la suite (definir_jalons)");
  for (const x of open) if (!x.sortie?.length) p.push(`jalon ${x.id} : critères de sortie manquants`);
  const since = s.cycleStartedAt ?? 0;
  const touched = sectionStatus(m).filter((sec) => sec.chars && statSync(join(m.root, sec.path)).mtimeMs > since);
  const before = new Set(s.cycleMilestones ?? []);
  if (!touched.length && !m.tickets.milestones.some((x) => !before.has(x.id)))
    p.push("rien n'a changé depuis le début du cycle : mets à jour les sections concernées (ecrire_section) et les jalons");
  for (const sec of sectionStatus(m)) {
    if (!sec.chars) continue;
    const c = readFileSync(join(m.root, sec.path), "utf8");
    if (/\b(TODO|TBD|à définir|à compléter)\b/i.test(c)) p.push(`section « ${sec.titre} » contient encore « à définir » : tranche ou demande à l'humain`);
  }
  return p;
}

export function conceptionTools(host: ConceptionHost) {
  const { m } = host;
  const sectionIds = SECTIONS.map((s) => s.id) as unknown as [SectionId, ...SectionId[]];

  const poser = defineTool({
    name: "poser_questions",
    description:
      "Pose 1 à 8 questions à l'humain sous forme de formulaire (choix, choix multiples, texte, nombre, oui/non). Ton tour s'arrête : ses réponses te reviendront dans un message. Propose des options concrètes et une recommandation. Ne demande JAMAIS de fichier ici (le formulaire ne permet pas d'en envoyer) : pour tout modèle, image, son, utilise demander_assets.",
    parameters: obj({
      intro: str({ description: "Une phrase : de quoi parlent ces questions." }),
      questions: arr(
        obj({
          id: str({ description: "Identifiant court, ex. camera" }),
          question: str(),
          type: oneOf(["choix", "choix_multiple", "texte", "nombre", "oui_non"] as const),
          options: opt(arr(str(), { description: "Pour choix / choix_multiple : 2 à 6 options concrètes." })),
          recommande: opt(str({ description: "L'option que tu recommandes, et pourquoi en quelques mots." })),
          aide: opt(str({ description: "Une phrase d'explication si la question est technique." })),
        }),
        { minItems: 1, maxItems: 8 },
      ),
    }),
    execute: async (a) => {
      const bad = a.questions.filter((q) => (q.type === "choix" || q.type === "choix_multiple") && (!q.options || q.options.length < 2));
      if (bad.length) return fail(`Questions à choix sans options : ${bad.map((q) => q.id).join(", ")}. Donne 2 à 6 options.`);
      const files = a.questions.filter((q) => /\b(envoie|envoyer|envoyez|joindre|joins|fichiers?|upload|glisse)\b/i.test(`${q.question} ${(q.options ?? []).join(" ")}`));
      if (files.length)
        return fail(`Le formulaire ne permet pas d'envoyer de fichier (${files.map((q) => q.id).join(", ")}). Pour un modèle, une image, un son : demander_assets.`);
      await host.save((s) => {
        s.questions = {
          intro: a.intro,
          items: a.questions.map((q) => ({ id: q.id, question: q.question, type: q.type, options: q.options ?? null, recommande: q.recommande ?? null, aide: q.aide ?? null })),
          askedAt: Date.now(),
        };
        s.rounds = (s.rounds ?? 0) + 1;
      });
      host.event("question", "warn", `concepteur : ${a.questions.length} question(s) pour l'humain — ${a.intro}`);
      return { ...text("Questions affichées à l'humain. Attends ses réponses."), control: { terminate: true } };
    },
  });

  const demanderAssets = defineTool({
    name: "demander_assets",
    description:
      "Demande à l'humain des assets (modèles 3D, textures, sons, musiques, images de référence…). Pour chacun il choisit : envoyer un fichier, le faire générer par l'usine, ou s'en passer. Ne termine pas ton tour : continue (sections, questions) ; ses réponses arriveront dans un message.",
    parameters: obj({
      assets: arr(
        obj({
          id: str({ description: "Identifiant court, ex. vaisseau_joueur" }),
          categorie: oneOf(["modele_3d", "texture", "materiau", "effet", "son", "musique", "image_reference", "interface", "police", "autre"] as const),
          description: str({ description: "Ce que c'est, à quoi ça ressemble, contraintes (taille, polygones, durée…)." }),
          usage: str({ description: "Où il sert dans le jeu." }),
          obligatoire: bool({ description: "Vrai si le jeu ne peut pas s'en passer (une réponse est alors exigée)." }),
        }),
        { minItems: 1, maxItems: 20 },
      ),
    }),
    execute: async (a) => {
      await host.save((s) => {
        for (const x of a.assets) {
          const prev = s.assets.find((y) => y.id === x.id);
          if (prev) Object.assign(prev, { ...x, decision: prev.decision, fichiers: prev.fichiers, note: prev.note });
          else s.assets.push({ ...x, decision: null, fichiers: [], note: null });
        }
      });
      host.event("assets", "warn", `concepteur : ${a.assets.length} asset(s) demandé(s) à l'humain`);
      // Pas de fin de tour : l'agent peut continuer (écrire, poser des questions) ; les réponses arriveront par message.
      return text("Demande d'assets affichée à l'humain (avec envoi de fichiers). Ses réponses t'arriveront dans un message ; continue en attendant.");
    },
  });

  const ecrire = defineTool({
    name: "ecrire_section",
    description:
      "Écrit (ou réécrit entièrement) une section du document de conception, en Markdown. Sois concret et chiffré : un ouvrier devra coder à partir de ça. Ce que l'humain a dit fait foi ; ce que tu as décidé seul, marque-le « (proposition) ».",
    parameters: obj({ section: oneOf(sectionIds), contenu: str({ description: "Markdown, sans le titre de la section (ajouté par l'usine)." }) }),
    execute: async (a) => {
      const sec = SECTIONS.find((s) => s.id === a.section)!;
      mkdirSync(conceptionDir(m), { recursive: true });
      writeFileSync(sectionFile(m, sec.id), `# ${sec.titre}\n\n${a.contenu.trim()}\n`);
      const left = sectionStatus(m).filter((x) => !x.done).map((x) => x.id);
      host.event("conception", "info", `concepteur : section « ${sec.titre} » écrite`);
      return text(`Section « ${sec.titre} » enregistrée (${a.contenu.length} caractères).${left.length ? ` Restent : ${left.join(", ")}.` : " Toutes les sections sont écrites."}`);
    },
  });

  const jalons = defineTool({
    name: "definir_jalons",
    description:
      "Définit les jalons du projet, dans l'ordre (remplace la liste). Le premier doit donner quelque chose de jouable vite (ex. se déplacer dans un décor minimal). Chaque jalon : objectif en une phrase et critères de sortie vérifiables (par un test, une capture ou l'humain). " +
      "Pendant une suite du jeu, les jalons déjà commencés ou validés sont figés : l'usine les garde tels quels en tête de liste, donne seulement les jalons à venir (nouveaux ou à reprendre), avec de nouveaux identifiants pour les nouveaux.",
    parameters: obj({
      jalons: arr(
        obj({
          id: str({ description: "M1, M2, …" }),
          titre: str(),
          objectif: str(),
          sortie: arr(str(), { minItems: 1, description: "Critères de sortie vérifiables, chiffrés." }),
        }),
        { minItems: 1, maxItems: 20 },
      ),
    }),
    execute: async (a) => {
      const ids = a.jalons.map((j) => j.id);
      if (new Set(ids).size !== ids.length) return fail("Identifiants de jalons en double.");
      if (ids.some((id) => !/^[A-Za-z][\w-]{0,7}$/.test(id))) return fail("Identifiants de jalons : courts, ex. M1, M2.");
      const locked = new Set(host.state().lockedMilestones ?? []);
      const kept = m.tickets.milestones.filter((x) => locked.has(x.id));
      const given = a.jalons.filter((j) => !locked.has(j.id));
      const ignored = a.jalons.filter((j) => locked.has(j.id)).map((j) => j.id);
      const ms: MilestoneDef[] = [...kept, ...given.map((j) => ({ id: j.id, title: j.titre, objectif: j.objectif, sortie: j.sortie }))];
      if (new Set(ms.map((x) => x.id)).size !== ms.length) return fail("Identifiants de jalons en double.");
      // Chaque jalon garde son cycle d'origine ; un nouveau jalon appartient au cycle en cours.
      const cycle = host.state().cycle ?? 1;
      await host.save((s) => {
        const map = { ...(s.milestoneCycles ?? {}) };
        for (const x of ms) map[x.id] ??= cycle;
        for (const id of Object.keys(map)) if (!ms.some((x) => x.id === id)) delete map[id];
        s.milestoneCycles = map;
      });
      writeFileSync(m.file, withMilestones(m.file, ms));
      m.tickets.milestones = ms;
      mkdirSync(conceptionDir(m), { recursive: true });
      writeFileSync(
        join(conceptionDir(m), "11-jalons.md"),
        `# Jalons\n\n${ms.map((x) => `## ${x.id} — ${x.title}\n\n${x.objectif}\n\nSortie :\n${(x.sortie ?? []).map((c) => `- ${c}`).join("\n")}\n`).join("\n")}`,
      );
      host.event("conception", "info", `concepteur : ${ms.length} jalons définis`);
      return text(
        `${ms.length} jalons enregistrés dans usine.yaml et docs/conception/11-jalons.md.` +
          (kept.length ? ` Figés (déjà commencés ou validés, gardés tels quels) : ${kept.map((x) => x.id).join(", ")}.` : "") +
          (ignored.length ? ` Ignorés car figés : ${ignored.join(", ")}.` : ""),
      );
    },
  });

  const etat = defineTool({
    name: "etat_conception",
    description: "Où en est la conception : sections écrites, jalons, assets et leurs réponses, ce qui manque encore pour la soumettre.",
    parameters: obj({}),
    execute: async () => {
      const s = host.state();
      const secs = sectionStatus(m).map((x) => `- ${x.done ? "✔" : "✘"} ${x.id} (${x.titre}) — ${x.chars} car.`).join("\n");
      const assets = s.assets.map((a) => `- ${a.id} [${a.categorie}] : ${a.decision ?? "sans réponse"}${a.fichiers.length ? ` → ${a.fichiers.join(", ")}` : ""}${a.note ? ` (« ${a.note} »)` : ""}`).join("\n") || "(aucun)";
      const refs = existsSync(join(m.root, "docs", "reference")) ? readdirSync(join(m.root, "docs", "reference")).filter((f) => !f.startsWith(".")) : [];
      const problems = conceptionProblems(m, s);
      return text(
        `Phase : ${s.phase}\n\nSections :\n${secs}\n\nJalons : ${m.tickets.milestones.map((x) => `${x.id} ${x.title}`).join(" · ") || "(aucun)"}\n\nAssets :\n${assets}\n\n` +
          `Documents de référence (docs/reference/) : ${refs.join(", ") || "aucun"}\n\n` +
          (problems.length ? `Manque pour soumettre :\n- ${problems.join("\n- ")}` : "Tout est prêt : tu peux appeler soumettre_conception."),
      );
    },
  });

  const soumettre = defineTool({
    name: "soumettre_conception",
    description: "Soumet la conception à l'humain pour approbation. Refusé par l'usine s'il manque quelque chose (la liste te revient). Ton tour s'arrête.",
    parameters: obj({ resume: str({ description: "Le jeu en 5 lignes, et les décisions que tu as prises seul (à valider par l'humain)." }) }),
    execute: async (a) => {
      const problems = conceptionProblems(m, host.state());
      if (problems.length) return fail(`Conception pas encore complète :\n- ${problems.join("\n- ")}`);
      writeFileSync(join(conceptionDir(m), "00-resume.md"), `# Résumé\n\n${a.resume.trim()}\n`);
      await host.save((s) => {
        s.phase = "validation_conception";
        s.submittedAt = Date.now();
      });
      host.event("conception", "ok", "conception soumise : en attente d'approbation humaine");
      return { ...text("Conception soumise à l'humain. Attends sa décision."), control: { terminate: true } };
    },
  });

  return [poser, demanderAssets, ecrire, jalons, etat, soumettre];
}

/** Message envoyé au concepteur quand l'humain répond au formulaire. */
export function answersMessage(q: NonNullable<ProjectState["questions"]>, answers: Record<string, unknown>): string {
  const lines = q.items.map((it) => {
    const v = answers[it.id];
    const shown = Array.isArray(v) ? v.join(", ") : v === undefined || v === "" ? "(pas de réponse : décide toi-même et note-le « (proposition) »)" : String(v);
    return `- ${it.question}\n  → ${shown}`;
  });
  const extra = typeof answers._remarque === "string" && answers._remarque.trim() ? `\n\nRemarque libre de l'humain : ${answers._remarque.trim()}` : "";
  return `Réponses de l'humain (${q.intro}) :\n${lines.join("\n")}${extra}\n\nIntègre-les (ecrire_section), puis continue l'entretien ou passe à la suite.`;
}

/** Message envoyé au concepteur quand l'humain a traité la demande d'assets. */
export function assetsMessage(assets: AssetRequest[]): string {
  const lines = assets.map((a) => {
    const d = a.decision === "fichier" ? `fichier(s) fourni(s) : ${a.fichiers.join(", ")}` : a.decision === "generer" ? "à générer par l'usine" : a.decision === "inutile" ? "pas besoin" : "sans réponse";
    return `- ${a.id} (${a.categorie}) : ${d}${a.note ? ` — « ${a.note} »` : ""}`;
  });
  return `Réponses de l'humain sur les assets :\n${lines.join("\n")}\n\nRegarde les fichiers fournis (read, images comprises), mets à jour la section assets (source de chacun), puis continue.`;
}
