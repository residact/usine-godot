// Opérations git de l'usine : un worktree et une branche t/<ID> par ticket, diff, périmètre, intégration sur main.
// L'usine est seule à écrire sur la branche principale pendant qu'elle tourne (hors tickets/, qu'elle commite elle-même).
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import type { Manifest } from "./manifest.ts";
import { covered, run } from "./util.ts";
import { expandVars } from "./manifest.ts";

export class Git {
  constructor(private readonly m: Manifest) {}

  private async git(args: string, cwd = this.m.root, timeoutMs = 120_000) {
    // Identité propre à l'usine : ses commits sont reconnaissables et ne dépendent pas de la configuration de la machine.
    const r = await run(`git -c user.name=Usine -c user.email=usine@localhost -c commit.gpgsign=false ${args}`, { cwd, timeoutMs });
    return r;
  }

  private async ok(args: string, cwd = this.m.root) {
    const r = await this.git(args, cwd);
    if (r.code !== 0) throw new Error(`git ${args} : ${r.out.trim().slice(-800)}`);
    return r.out.trim();
  }

  head(cwd = this.m.root) {
    return this.ok("rev-parse HEAD", cwd);
  }

  branch() {
    return this.ok("rev-parse --abbrev-ref HEAD");
  }

  worktreeDir(ticketId: string) {
    return join(this.m.factory.worktrees, ticketId);
  }

  /** Fichiers modifiés de la branche principale, hors tickets/ (que l'usine gère). */
  async dirtyOutsideTickets(): Promise<string[]> {
    const ticketsRel = relative(this.m.root, this.m.tickets.dir);
    const r = await this.git("status --porcelain=v1 --untracked-files=all");
    if (r.code !== 0) throw new Error(`git status : ${r.out.trim()}`);
    // Format « XY chemin » : ne pas rogner la sortie, l'espace de tête fait partie du statut.
    return r.out
      .split("\n")
      .filter((l) => l.length > 3)
      .map((l) => l.slice(3).replace(/^"(.*)"$/, "$1"))
      .filter((f) => !f.startsWith(`${ticketsRel}/`) && !f.startsWith(".usine/"));
  }

  /** Commite tickets/ s'il a changé (les tickets voyagent avec le code). */
  async commitTickets(message: string) {
    if (!this.m.factory.commitTickets) return;
    const rel = this.m.tickets.dir.slice(this.m.root.length + 1);
    await this.git(`add -A -- ${rel}`);
    const staged = await this.git(`diff --cached --quiet -- ${rel}`);
    if (staged.code !== 0) await this.git(`commit -q --no-verify -m ${JSON.stringify(message)} -- ${rel}`);
  }

  /** Commite des chemins de la branche principale (documents de conception, assets fournis…). */
  async commitPaths(paths: string[], message: string) {
    const list = paths.filter((p) => existsSync(join(this.m.root, p))).map((p) => JSON.stringify(p)).join(" ");
    if (!list) return;
    await this.git(`add -A -- ${list}`);
    const staged = await this.git(`diff --cached --quiet -- ${list}`);
    if (staged.code !== 0) await this.ok(`commit -q --no-verify -m ${JSON.stringify(message)} -- ${list}`);
  }

  /**
   * Crée (ou retrouve) le worktree du ticket. `fresh` repart de la base : ancien worktree et branche supprimés.
   * Sinon (tentative suivante), garde le travail déjà fait sur la branche.
   */
  async prepareWorktree(ticketId: string, base: string, fresh: boolean): Promise<string> {
    const dir = this.worktreeDir(ticketId);
    const branch = `t/${ticketId}`;
    if (fresh || !existsSync(dir)) {
      await this.git(`worktree remove --force ${JSON.stringify(dir)}`);
      await this.git("worktree prune");
      if (fresh) await this.git(`branch -D ${branch}`);
      const exists = (await this.git(`rev-parse --verify --quiet ${branch}`)).code === 0;
      await this.ok(exists ? `worktree add -q ${JSON.stringify(dir)} ${branch}` : `worktree add -q -b ${branch} ${JSON.stringify(dir)} ${base}`);
      for (const cmd of this.m.workspace.prepare) {
        const r = await run(expandVars(cmd, this.m, dir), { cwd: dir, timeoutMs: 600_000 });
        if (r.code !== 0) throw new Error(`préparation du worktree : ${cmd} → ${r.out.trim().slice(-400)}`);
      }
      await this.excludePrepared();
    }
    return dir;
  }

  /** Indexe tout et liste les fichiers modifiés depuis la base (fichiers liés par la préparation exclus). */
  /** Chemins créés par workspace.prepare ({wt}/x) : jamais du travail. Ajoutés à info/exclude, commun à tous les worktrees. */
  preparedPaths(): string[] {
    const out = new Set<string>();
    for (const cmd of this.m.workspace.prepare) for (const m of cmd.matchAll(/\{wt\}\/([^\s;&|"']+)/g)) out.add(m[1].replace(/\/$/, ""));
    return [...out];
  }

  private async excludePrepared() {
    const common = (await this.ok("rev-parse --git-common-dir")).trim();
    const file = resolve(this.m.root, common, "info", "exclude");
    mkdirSync(dirname(file), { recursive: true });
    const have = existsSync(file) ? readFileSync(file, "utf8") : "";
    const missing = this.preparedPaths().filter((p) => !have.split("\n").includes(`/${p}`));
    if (missing.length) appendFileSync(file, `${have.endsWith("\n") || !have ? "" : "\n"}# usine : workspace.prepare\n${missing.map((p) => `/${p}`).join("\n")}\n`);
  }

  async changedFiles(dir: string, base: string): Promise<string[]> {
    await this.ok("add -A", dir);
    const out = await this.ok(`diff --cached --name-only ${base}`, dir);
    return out.split("\n").filter(Boolean);
  }

  async diff(dir: string, base: string): Promise<string> {
    await this.ok("add -A", dir);
    const r = await this.git(`diff --cached --stat --patch ${base}`, dir);
    return r.out;
  }

  /** Diff d'une branche déjà commitée (pour l'interface, même après suppression du worktree). */
  async branchDiff(branch: string, base: string): Promise<string> {
    const r = await this.git(`diff --stat --patch ${base} ${branch}`);
    if (r.code === 0) return r.out;
    // Branche supprimée après fusion : on retrouve le commit de fusion « T-0012 : … ».
    const id = branch.replace(/^t\//, "");
    const h = (await this.git(`log --merges -1 --format=%H --grep=${JSON.stringify(`^${id} :`)}`)).out.trim();
    if (h) {
      const m = await this.git(`diff --stat --patch ${h}^1 ${h}`);
      if (m.code === 0) return m.out;
    }
    return `(diff indisponible : ${r.out.trim()})`;
  }

  async commitWork(dir: string, message: string) {
    await this.ok("add -A", dir);
    const staged = await this.git("diff --cached --quiet", dir);
    if (staged.code !== 0) await this.ok(`commit -q --no-verify -m ${JSON.stringify(message)}`, dir);
  }

  /** Fichiers hors périmètre : non autorisés par le ticket, ou réservés (sauf dérogation explicite). */
  outOfScope(changed: string[], allowed: string[], ticketType: string): string[] {
    const override = this.m.workspace.reservedOverrideTypes.includes(ticketType);
    return changed.filter((f) => {
      if (!covered(f, allowed)) return true;
      if (ticketType === "architecture") return false; // l'architecture pose les fondations, réservés compris
      if (!covered(f, this.m.workspace.reserved)) return false;
      // Un fichier réservé n'est permis qu'à un type autorisé ET s'il est cité explicitement (pas via un dossier).
      return !(override && allowed.includes(f));
    });
  }

  /**
   * Intègre la branche du ticket : on fusionne d'abord main DANS la branche (dans le worktree) pour vérifier le
   * résultat exact, puis main avance par une fusion sans fast-forward qui ne peut plus entrer en conflit.
   */
  async mergeMainInto(dir: string): Promise<{ ok: boolean; conflict: string }> {
    const main = await this.branch();
    const r = await this.git(`merge --no-edit -q ${main}`, dir);
    if (r.code === 0) return { ok: true, conflict: "" };
    const files = (await this.git("diff --name-only --diff-filter=U", dir)).out.trim();
    // Conflits seulement sur des fichiers générés par Godot (.uid, .import) : la version de la branche principale fait foi.
    const list = files.split("\n").filter(Boolean);
    if (list.length && list.every((f) => f.endsWith(".uid") || f.endsWith(".import"))) {
      const q = list.map((f) => JSON.stringify(f)).join(" ");
      if ((await this.git(`checkout --theirs -- ${q}`, dir)).code === 0 && (await this.git(`add -- ${q}`, dir)).code === 0) {
        const c = await this.git(`commit -q --no-verify --no-edit`, dir);
        if (c.code === 0) return { ok: true, conflict: "" };
      }
    }
    await this.git("merge --abort", dir);
    return { ok: false, conflict: files || r.out.trim().slice(-600) };
  }

  async integrate(ticketId: string, title: string) {
    await this.ok(`merge --no-ff -q -m ${JSON.stringify(`${ticketId} : ${title}`)} t/${ticketId}`);
  }

  async removeWorktree(ticketId: string, deleteBranch: boolean) {
    await this.git(`worktree remove --force ${JSON.stringify(this.worktreeDir(ticketId))}`);
    await this.git("worktree prune");
    if (deleteBranch) await this.git(`branch -D t/${ticketId}`);
  }
}
