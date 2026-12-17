// Fiche de test de fin de jalon : exhaustive par construction. Le code liste tout ce que l'humain doit vérifier
// (critères de sortie, chaque ticket livré visible en jeu, critères des jalons déjà validés) ; le pilote écrit les
// scénarios à jouer et l'outil refuse une fiche qui laisse un élément sans scénario.
import type { MilestoneDef } from "./manifest.ts";
import type { Ticket } from "./tickets.ts";

/** Types de ticket sans effet visible en jeu : pas de point dédié dans la fiche. */
const INVISIBLE = ["architecture", "contrat", "epic", "test_humain"];

export interface Scenario { couvre: string[]; etapes: string; attendu: string }
export interface MilestoneSheet { scenarios: Scenario[]; at: string }

export interface SheetItem { id: string; text: string }

/** Ce qu'un scénario doit couvrir : les critères de sortie (C1…) et les tickets livrés visibles (T-xxxx). */
export function sheetItems(ms: MilestoneDef, tickets: Ticket[]): { criteres: SheetItem[]; livres: SheetItem[] } {
  const criteres = (ms.sortie ?? []).map((c, i) => ({ id: `C${i + 1}`, text: c.replace(/\s+/g, " ").trim() }));
  const livres = tickets
    .filter((t) => t.milestone === ms.id && t.status === "termine" && !INVISIBLE.includes(t.type))
    .sort((a, b) => a.id.localeCompare(b.id, "fr", { numeric: true }))
    .map((t) => ({ id: t.id, text: `${t.title} (${t.type})` }));
  return { criteres, livres };
}

/** Éléments qu'aucun scénario ne couvre. */
export function uncovered(items: SheetItem[], scenarios: Scenario[] | undefined): SheetItem[] {
  const seen = new Set((scenarios ?? []).flatMap((s) => s.couvre.map((c) => c.trim().toUpperCase())));
  return items.filter((i) => !seen.has(i.id.toUpperCase()));
}

/** Vérifie les scénarios proposés par le pilote ; renvoie les problèmes (vide : fiche acceptée). */
export function sheetProblems(items: SheetItem[], scenarios: Scenario[]): string[] {
  const problems: string[] = [];
  const known = new Set(items.map((i) => i.id.toUpperCase()));
  scenarios.forEach((s, i) => {
    if (!s.couvre?.length) problems.push(`S${i + 1} : « couvre » vide`);
    for (const c of s.couvre ?? []) if (!known.has(c.trim().toUpperCase())) problems.push(`S${i + 1} : « ${c} » n'est pas un élément de la fiche`);
    if ((s.etapes ?? "").trim().length < 15) problems.push(`S${i + 1} : étapes trop vagues (touches, endroit, ordre des gestes)`);
    if ((s.attendu ?? "").trim().length < 10) problems.push(`S${i + 1} : résultat attendu trop vague (ce qu'on voit, valeurs de l'ATH)`);
  });
  const missing = uncovered(items, scenarios);
  if (missing.length) problems.push(`Sans scénario : ${missing.map((m) => `${m.id} (${m.text.slice(0, 80)})`).join(" ; ")}`);
  return problems;
}

const line = (s: string) => s.replace(/\s*\n\s*/g, " ").trim();

/**
 * Corps du ticket de test du jalon. Les titres de section sont ceux que lit la feuille de test de l'interface
 * (« essayer », « critères », « vérifier ») : chaque ligne de liste y devient un point à juger.
 */
export function renderSheet(
  ms: MilestoneDef,
  tickets: Ticket[],
  validated: MilestoneDef[],
  sheet: MilestoneSheet | undefined,
  gateTicket?: string,
): string {
  const { criteres, livres } = sheetItems(ms, tickets);
  const all = [...criteres, ...livres];
  const missing = uncovered(all, sheet?.scenarios);
  const out: string[] = [`## Fiche de test du jalon ${ms.id}`];
  if (!sheet) out.push("", "_Fiche en préparation : le pilote rédige les scénarios à jouer. La validation est possible dès qu'elle est complète._");
  else if (missing.length) out.push("", `_Fiche à compléter : ${missing.map((m) => m.id).join(", ")} sans scénario (le pilote la met à jour)._`);
  else out.push("", `_Fiche complète : ${sheet.scenarios.length} scénarios couvrent ${criteres.length} critères et ${livres.length} tickets livrés. Donne un verdict à chaque point._`);

  if (sheet?.scenarios.length) {
    out.push("", "### Scénarios à essayer");
    sheet.scenarios.forEach((s, i) => out.push(`- [ ] S${i + 1} [${s.couvre.join(", ")}] ${line(s.etapes)} → attendu : ${line(s.attendu)}`));
  }
  out.push("", "### Critères de sortie");
  out.push(...(criteres.length ? criteres.map((c) => `- [ ] ${c.id} · ${c.text}`) : ["_Aucun critère chiffré : voir docs/conception/11-jalons.md_"]));
  if (livres.length) {
    out.push("", "### Fonctionnalités livrées à vérifier");
    out.push(...livres.map((t) => `- [ ] ${t.id} · ${t.text}`));
  }
  // Les autres validations humaines du jalon sont jugées ici et validées avec lui.
  const humains = pendingHumanChecks(ms.id, tickets, gateTicket);
  if (humains.length) {
    out.push("", "### Validations humaines du jalon à vérifier (validées avec le jalon)");
    for (const h of humains) {
      const pts = checkPoints(h.body);
      out.push(...(pts.length ? pts.map((x) => `- [ ] ${h.id} · ${x}`) : [`- [ ] ${h.id} · ${h.title}`]));
    }
  }
  const reg = validated.flatMap((v) => (v.sortie ?? []).map((c, i) => `- [ ] ${v.id}/C${i + 1} · ${line(c)}`));
  if (reg.length) out.push("", "### Non-régression : vérifier les jalons déjà validés", ...reg);
  out.push("", "## Objectif", ms.objectif ?? ms.title);
  return out.join("\n") + "\n";
}

/** Remplace la fiche d'un ticket en gardant les retours humains et le journal. */
export function replaceSheet(body: string, sheet: string): string {
  const j = body.search(/^## Journal\s*$/m);
  const head = j >= 0 ? body.slice(0, j) : body;
  const tail = j >= 0 ? body.slice(j) : "## Journal\n";
  const retours = [...head.matchAll(/^## Retour humain du [^\n]*\n[\s\S]*?(?=^## |$(?![\s\S]))/gm)].map((m) => m[0].trimEnd());
  return [sheet.trimEnd(), ...retours, tail.trimEnd()].join("\n\n") + "\n";
}

/** Tickets en attente de l'humain dans ce jalon, hors ticket de test du jalon lui-même. */
export function pendingHumanChecks(msId: string, tickets: Ticket[], gateTicket?: string): Ticket[] {
  return tickets
    .filter((t) => t.milestone === msId && t.status === "test_humain" && t.id !== gateTicket)
    .sort((a, b) => a.id.localeCompare(b.id, "fr", { numeric: true }));
}

/** Points à essayer d'un ticket : les listes de ses sections « à tester », « à essayer », « vérifier », « critères ». */
function checkPoints(body: string): string[] {
  const out: string[] = [];
  let on = false;
  for (const l of body.split("\n")) {
    const h = /^#{2,3}\s+(.+)/.exec(l);
    if (h) { on = /tester|essayer|v[ée]rifi|crit[eè]res|sortie|question/i.test(h[1]) && !/journal/i.test(h[1]); continue; }
    const m = on && /^\s*(?:\d+[.)]|[-*+])\s+(?:\[[ xX]\]\s+)?(.+?)\s*$/.exec(l);
    if (m && !/journal/i.test(m[1]) && !/:\s*$/.test(m[1])) out.push(line(m[1].replace(/\*\*/g, "")));
  }
  return out.slice(0, 20);
}
