// Tests des snapshots git (tags snap/*) et du rollback (code + tickets + préservation .usine/).
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Git } from "../src/git.ts";
import type { Manifest } from "../src/manifest.ts";

function fakeManifest(root: string): Manifest {
  return {
    root,
    tickets: { dir: join(root, "tickets"), prefix: "T", types: [], milestones: [] },
    factory: { worktrees: join(root, ".usine/worktrees"), commitTickets: true },
    workspace: { prepare: [], reserved: [], reservedOverrideTypes: [] },
  } as unknown as Manifest;
}

function sh(cmd: string, cwd: string) {
  execSync(cmd, { cwd, stdio: "pipe" });
}

test("snapshots : création, listage, rollback (code + tickets, .usine préservé) et suppression", async () => {
  const root = mkdtempSync(join(tmpdir(), "usine-snap-"));
  try {
    sh("git init -b main", root);
    sh("git config user.name Test && git config user.email test@localhost", root);
    mkdirSync(join(root, "game"), { recursive: true });
    mkdirSync(join(root, "tickets"), { recursive: true });
    mkdirSync(join(root, ".usine"), { recursive: true });
    writeFileSync(join(root, ".gitignore"), ".usine/\n");
    writeFileSync(join(root, "game/main.gd"), "var version := 1\n");
    writeFileSync(join(root, "tickets/T-0001.md"), "---\nid: T-0001\nstatus: termine\n---\n");
    writeFileSync(join(root, ".usine/usine.sqlite"), "keep-me");
    sh("git add -A && git commit -m 'init'", root);

    const git = new Git(fakeManifest(root));
    const s1 = await git.createSnapshot("Fin M1 stable", "Tout fonctionne");
    assert.ok(s1.tag.startsWith("snap/"));
    assert.equal(s1.name, "Fin M1 stable");
    assert.equal(s1.note, "Tout fonctionne");
    assert.equal(s1.isCurrent, true);
    assert.equal(s1.commitsAhead, 0);
    assert.equal(s1.commitsBehind, 0);

    // Simule une régression + nouveau ticket non commité.
    writeFileSync(join(root, "game/main.gd"), "var version := 2 # casse\n");
    writeFileSync(join(root, "tickets/T-0001.md"), "---\nid: T-0001\nstatus: bloque\n---\n");
    sh("git add -A && git commit -m 'regression'", root);
    writeFileSync(join(root, "tickets/T-0002.md"), "---\nid: T-0002\nstatus: pret\n---\n");

    const before = await git.listSnapshots();
    assert.equal(before.length, 1);
    assert.equal(before[0].isCurrent, false);
    assert.equal(before[0].commitsAhead, 1);
    assert.equal(before[0].commitsBehind, 0);

    // Sauvegarde auto puis rollback vers s1.
    await git.commitTickets("tickets : avant rollback");
    const backup = await git.createSnapshot("Avant rollback", "", true);
    assert.equal(backup.auto, true);

    await git.rollbackToSnapshot(s1.tag);
    assert.equal(readFileSync(join(root, "game/main.gd"), "utf8"), "var version := 1\n");
    assert.match(readFileSync(join(root, "tickets/T-0001.md"), "utf8"), /status: termine/);
    assert.equal(existsSync(join(root, "tickets/T-0002.md")), false);
    assert.equal(readFileSync(join(root, ".usine/usine.sqlite"), "utf8"), "keep-me");

    // Après rollback : s1 est courant, backup est en avant (commitsBehind > 0).
    const after = await git.listSnapshots();
    const a1 = after.find((s) => s.tag === s1.tag)!;
    const ab = after.find((s) => s.tag === backup.tag)!;
    assert.equal(a1.isCurrent, true);
    assert.equal(ab.isCurrent, false);
    assert.ok(ab.commitsBehind >= 1);
    assert.equal(ab.commitsAhead, 0);

    // Suppression de tag : refuse un tag hors snap/, accepte un tag snap/.
    await assert.rejects(() => git.deleteSnapshot("v1.0.0"), /invalide/);
    await git.deleteSnapshot(backup.tag);
    const final = await git.listSnapshots();
    assert.equal(final.length, 1);
    assert.equal(final[0].tag, s1.tag);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
