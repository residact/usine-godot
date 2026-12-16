// Outil en ligne de commande pour les tickets, avec la MÊME validation que l'usine (utile à l'architecte et aux humains).
//   npx tsx scripts/ticket.ts create <fichier.json>   crée un ticket (format JSON ci-dessous) ; refusé si pas prêt
//   npx tsx scripts/ticket.ts check [ID…]               vérifie que les tickets « pret » le sont vraiment
//   npx tsx scripts/ticket.ts list                      liste courte
// JSON : { "titre", "type", "jalon"?, "priorite"?, "labels"?, "dependances"?, "fichiers", "parent"?, "reflexion"?,
//          "captures"?, "statut"? ("pret" par défaut), "contexte", "contrats", "comportement": [], "contraintes": [],
//          "criteres": [], "tests": [], "pieces_jointes": [] }   — les mêmes champs que l'outil creer_ticket du pilote.
// Un fichier peut aussi contenir une LISTE de tickets ; "dependances" accepte alors "#3" = 3e ticket de la liste.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadManifest } from "../src/manifest.ts";
import { TicketStore } from "../src/tickets.ts";
import { readinessProblems, renderBody } from "../src/tools.ts";

type In = {
  titre: string; type: string; jalon?: string; priorite?: 1 | 2 | 3; labels?: string[]; dependances?: string[]; fichiers: string[];
  parent?: string; reflexion?: "low" | "medium" | "high"; captures?: string[]; statut?: "brouillon" | "pret";
  contexte: string; contrats: string; comportement: string[]; contraintes: string[]; criteres: string[]; tests: string[]; pieces_jointes: string[];
};

// Le dépôt du jeu : --projet=<dossier> ou le dossier courant (celui qui contient usine.yaml).
const dirArg = process.argv.find((a) => a.startsWith("--projet="))?.slice(9);
const manifestFile = join(resolve(dirArg ?? process.cwd()), "usine.yaml");
if (!existsSync(manifestFile)) {
  console.error(`usine.yaml introuvable : ${manifestFile} (lance depuis le dossier du jeu, ou --projet=<dossier>)`);
  process.exit(2);
}
const m = loadManifest(manifestFile);
const store = new TicketStore(m);
const [cmd, ...rest] = process.argv.slice(2).filter((a) => !a.startsWith("--projet="));

if (cmd === "create") {
  const raw = JSON.parse(readFileSync(rest[0], "utf8")) as In | In[];
  const list = Array.isArray(raw) ? raw : [raw];
  const created: string[] = [];
  let failed = 0;
  for (const a of list) {
    const depends = (a.dependances ?? []).map((d) => (d.startsWith("#") ? created[Number(d.slice(1)) - 1] ?? d : d.toUpperCase()));
    const files = a.fichiers.map((f) => f.replace(/^\.\//, ""));
    const body = renderBody(a);
    const status = a.statut ?? "pret";
    const problems = status === "pret" ? readinessProblems(m, { type: a.type, files, body, depends }, store) : [];
    if (problems.length) {
      console.error(`✘ « ${a.titre} » :\n  - ${problems.join("\n  - ")}`);
      failed++;
      created.push(`?${a.titre}`);
      continue;
    }
    const t = store.create(
      {
        title: a.titre, type: a.type, priority: a.priorite ?? 2, milestone: a.jalon ?? null, labels: a.labels ?? [], depends, files,
        parent: a.parent ?? null, thinking: a.reflexion ?? null, captures: a.captures ?? [], body, status, assignee: "ouvrier",
      },
      "architecte",
    );
    created.push(t.id);
    console.log(`✔ ${t.id} (${status}) ${t.title}  →  ${t.path}`);
  }
  process.exit(failed ? 1 : 0);
} else if (cmd === "check") {
  let bad = 0;
  for (const t of store.list().filter((x) => x.status === "pret" && (!rest.length || rest.includes(x.id)))) {
    const p = readinessProblems(m, t, store);
    if (p.length) {
      bad++;
      console.log(`✘ ${t.id} ${t.title}\n  - ${p.join("\n  - ")}`);
    }
  }
  console.log(bad ? `${bad} ticket(s) à corriger` : "tous les tickets « pret » sont valides");
  process.exit(bad ? 1 : 0);
} else if (cmd === "list") {
  for (const t of store.list()) console.log(`${t.id} [${t.status}] ${t.milestone ?? "-"} ${t.type} — ${t.title}${t.depends.length ? ` (dép. ${t.depends.join(", ")})` : ""}`);
} else {
  console.log("usage : ticket.ts create <fichier.json> | check [ID…] | list");
  process.exit(2);
}
