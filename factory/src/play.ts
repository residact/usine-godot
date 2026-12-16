// Lance le jeu du projet (tools/jouer.sh) dans une fenêtre, détaché de l'usine.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync } from "node:fs";
import { join } from "node:path";

const running = new Map<string, number>();

function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export type PlayResult = { ok: true; pid: number; log: string } | { ok: false; status: number; error: string };

/** Lance `<root>/tools/jouer.sh` ; refuse si le jeu tourne déjà ou s'il n'y a pas d'écran. */
export function playGame(root: string, env: NodeJS.ProcessEnv = process.env): PlayResult {
  const script = join(root, "tools", "jouer.sh");
  if (!existsSync(script)) return { ok: false, status: 404, error: "tools/jouer.sh absent de ce projet" };
  if (!env.DISPLAY && !env.WAYLAND_DISPLAY) return { ok: false, status: 409, error: "Pas d'écran (DISPLAY/WAYLAND_DISPLAY) pour l'usine : lance tools/jouer.sh à la main." };
  const prev = running.get(root);
  if (prev && alive(prev)) return { ok: false, status: 409, error: `Le jeu tourne déjà (pid ${prev})` };
  const logs = join(root, ".usine", "logs");
  mkdirSync(logs, { recursive: true });
  const log = join(logs, "jouer.log");
  const fd = openSync(log, "w");
  const child = spawn("bash", [script], { cwd: root, env, detached: true, stdio: ["ignore", fd, fd] });
  child.unref();
  child.on("exit", () => running.delete(root));
  if (!child.pid) return { ok: false, status: 500, error: "Lancement impossible" };
  running.set(root, child.pid);
  return { ok: true, pid: child.pid, log };
}
