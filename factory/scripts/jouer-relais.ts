// Relais temporaire pour le bouton « Jouer » quand l'usine tourne avec une version sans /api/game/play.
// Usage : node scripts/jouer-relais.ts --projet=<dossier du jeu> [--port=4801]
import { createServer } from "node:http";
import { resolve } from "node:path";
import { playGame } from "../src/play.ts";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const root = resolve(arg("projet") ?? process.cwd());
const port = Number(arg("port") ?? 4801);

createServer((req, res) => {
  const origin = req.headers.origin ?? "";
  if (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return void res.writeHead(204).end();
  if (req.method !== "POST" || req.url !== "/play") return void res.writeHead(404).end();
  const r = playGame(root);
  res.writeHead(r.ok ? 202 : r.status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(r.ok ? { pid: r.pid, log: r.log } : { error: r.error }));
}).listen(port, "127.0.0.1", () => console.log(`relais Jouer sur 127.0.0.1:${port} → ${root}`));
