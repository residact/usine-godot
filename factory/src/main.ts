// Point d'entrée : `tools/usine.sh` (ou `npm start` depuis factory/).
// Ouvre le hub des projets (registre .usine/projets.json), rouvre le dernier projet actif, sert l'API et la web UI.
//   --port=4800       port de la web UI (ou USINE_PORT)
//   --paused          les projets ouverts démarrent en pause
//   --projet=<slug>   ouvre ce projet au démarrage (sinon le dernier ouvert)
//   --ajouter=<dir>   enregistre un dépôt de jeu existant (contenant usine.yaml) puis l'ouvre
import { join } from "node:path";
import { Hub } from "./hub.ts";
import { USINE_ROOT } from "./manifest.ts";
import { createServer } from "./server.ts";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");

async function main() {
  // Les agents trouvent godot, gltfpack, sculta, uv, gdlint… sous leur nom (le garde-fou impose --headless à godot).
  process.env.PATH = `${join(USINE_ROOT, ".bin")}:${join(USINE_ROOT, ".venv", "bin")}:${join(USINE_ROOT, "factory", "node_modules", ".bin")}:${process.env.PATH ?? ""}`;
  process.env.USINE_SCULTA ??= join(USINE_ROOT, "factory", "node_modules", ".bin", "sculta");
  const port = Number(arg("port") ?? process.env.USINE_PORT ?? 4800);
  const hub = new Hub({ paused: process.argv.includes("--paused") });

  const added = arg("ajouter");
  const wanted = added ? hub.register(added).slug : (arg("projet") ?? hub.lastActive());
  if (wanted) {
    try {
      await hub.open(wanted);
    } catch (e) {
      console.error(`Projet « ${wanted} » non ouvert : ${(e as Error).message}`);
    }
  }

  const api = createServer(hub);
  const server = await api.listen(port);
  const f = hub.current;
  console.log(`\nUsine : http://127.0.0.1:${port}`);
  if (f) {
    console.log(`Projet ouvert : « ${f.m.project.name} » (${f.m.root}), phase ${f.phase}`);
    console.log(`Modèle : ${f.model.ok ? `ok (${f.model.models.join(", ")})` : `INDISPONIBLE — ${f.model.error}`}`);
    console.log(f.paused ? "Usine en pause : « Reprendre » dans l'interface.\n" : "Usine en marche.\n");
  } else console.log("Aucun projet ouvert : crée ton premier jeu dans l'interface.\n");

  let closing = false;
  const shutdown = async (sig: string) => {
    if (closing) return process.exit(1);
    closing = true;
    console.log(`\n${sig} : arrêt propre (les runs reprendront au prochain démarrage)…`);
    const force = setTimeout(() => process.exit(1), 15_000);
    api.close();
    server.closeAllConnections?.();
    server.close();
    await hub.close().catch((e) => console.error(e));
    clearTimeout(force);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((e) => {
  console.error(`\nErreur : ${(e as Error).message}`);
  process.exit(1);
});
