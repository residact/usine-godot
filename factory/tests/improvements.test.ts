// Tests unitaires des améliorations anti-régression et optimisation : Semaphore, needsPerfReview, searchUsagesInDir, worktreeFingerprint, manifest.
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Git } from "../src/git.ts";
import { loadManifest, type Manifest } from "../src/manifest.ts";
import { needsPerfReview, searchUsagesInDir, Semaphore, sleep } from "../src/util.ts";

function sh(cmd: string, cwd: string) {
  execSync(cmd, { cwd, stdio: "pipe" });
}

test("Semaphore : respecte la concurrence maximale, libère après erreur et met à jour la limite", async () => {
  const sem = new Semaphore(2);
  let active = 0;
  let peak = 0;
  const order: number[] = [];

  await Promise.all([
    ...[1, 2, 3, 4].map((i) =>
      sem.run(async () => {
        active++;
        peak = Math.max(peak, active);
        order.push(i);
        await sleep(25);
        active--;
      }),
    ),
    sem
      .run(async () => {
        active++;
        peak = Math.max(peak, active);
        try {
          throw new Error("boom");
        } finally {
          active--;
        }
      })
      .catch(() => {}),
  ]);

  assert.equal(peak, 2);
  assert.equal(active, 0);
  assert.deepEqual(order, [1, 2, 3, 4]);

  sem.setLimit(3);
  let peak3 = 0;
  await Promise.all(
    [1, 2, 3].map((_) =>
      sem.run(async () => {
        active++;
        peak3 = Math.max(peak3, active);
        await sleep(20);
        active--;
      }),
    ),
  );
  assert.equal(peak3, 3);
});

test("needsPerfReview : détecte _process, shaders, MultiMesh et ignore les constantes", () => {
  assert.equal(needsPerfReview("+++ b/game/src/a.gd\n+func _physics_process(delta: float) -> void:\n"), true);
  assert.equal(needsPerfReview("+++ b/game/shaders/sky.gdshader\n+shader_type sky;\n"), true);
  assert.equal(needsPerfReview("+++ b/game/src/b.gd\n+var mm := MultiMeshInstance3D.new()\n"), true);
  assert.equal(needsPerfReview("+++ b/game/src/c.gd\n+for body in bodies:\n"), true);
  assert.equal(needsPerfReview("+++ b/game/src/cfg.gd\n+const SPEED: float = 12.0\n"), false);
});

test("searchUsagesInDir : sépare tests et code et ignore .godot/.cache", () => {
  const root = mkdtempSync(join(tmpdir(), "usine-usage-"));
  try {
    mkdirSync(join(root, "game/src/sim"), { recursive: true });
    mkdirSync(join(root, "game/tests/unit"), { recursive: true });
    mkdirSync(join(root, "game/.godot"), { recursive: true });
    writeFileSync(join(root, "game/src/sim/cfg.gd"), "const REVEAL_END: float = 2800.0\n");
    writeFileSync(join(root, "game/tests/unit/test_proxy.gd"), "func test_x():\n\tassert_eq(Cfg.REVEAL_END, 2800.0)\n");
    writeFileSync(join(root, "game/.godot/cache.txt"), "REVEAL_END\n");

    const res = searchUsagesInDir(root, "REVEAL_END");
    assert.equal(res.tests.length, 1);
    assert.match(res.tests[0]!, /^game\/tests\/unit\/test_proxy\.gd:2:/);
    assert.equal(res.code.length, 1);
    assert.match(res.code[0]!, /^game\/src\/sim\/cfg\.gd:1:/);
    assert.equal(res.truncated, false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Git.worktreeFingerprint : stable, sensible aux changements, ignore .cache/", async () => {
  const root = mkdtempSync(join(tmpdir(), "usine-fp-"));
  try {
    sh("git init -b main", root);
    sh("git config user.name Test && git config user.email test@localhost", root);
    mkdirSync(join(root, "game/src"), { recursive: true });
    mkdirSync(join(root, ".cache/check"), { recursive: true });
    writeFileSync(join(root, "game/src/a.gd"), "var x := 1\n");
    sh("git add -A && git commit -m 'init'", root);

    const git = new Git({
      root,
      tickets: { dir: join(root, "tickets") },
      factory: { worktrees: join(root, ".usine/wt") },
      workspace: { prepare: [], reserved: [], reservedOverrideTypes: [] },
    } as unknown as Manifest);

    const fp1 = await git.worktreeFingerprint(root);
    writeFileSync(join(root, ".cache/check/test.log"), "noise\n");
    const fp2 = await git.worktreeFingerprint(root);
    assert.equal(fp1, fp2);

    writeFileSync(join(root, "game/src/a.gd"), "var x := 2\n");
    const fp3 = await git.worktreeFingerprint(root);
    assert.notEqual(fp3, fp1);

    writeFileSync(join(root, "game/src/b.gd"), "var y := 3\n");
    const fp4 = await git.worktreeFingerprint(root);
    assert.notEqual(fp4, fp3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("loadManifest : lit max_llm_concurrency, auto_snapshot_every et budgets sur template/usine.yaml", () => {
  const m = loadManifest(join(import.meta.dirname, "../../template/usine.yaml"));
  assert.equal(m.factory.maxLlmConcurrency, 3);
  assert.equal(m.factory.autoSnapshotEvery, 5);
  assert.equal(m.budgets.assets.maxTriangles, 25_000);
  assert.equal(m.budgets.assets.maxGlbKb, 1024);
  assert.equal(m.budgets.perf.maxPhysicsMs, 16.6);
  assert.equal(m.budgets.perf.maxOrphans, 0);
  const testsRev = m.agents.relecteurs.find((r) => r.id === "tests");
  assert.ok(testsRev?.types?.includes("integration"));
});
