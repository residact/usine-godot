// Tests de l'API et des outils d'assistance IA externe (externe:<agent>, worktree, claim, complete, release, CLI).
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Factory } from "../src/factory.ts";
import { loadManifest } from "../src/manifest.ts";
import { isExternalAssignee, normalizeExternalAssignee, TicketStore } from "../src/tickets.ts";

function sh(cmd: string, cwd: string) {
  return execSync(cmd, { cwd, stdio: "pipe" }).toString("utf8");
}

function makeTempProject() {
  const root = mkdtempSync(join(tmpdir(), "usine-assist-"));
  sh("git init -b main", root);
  sh("git config user.name Test && git config user.email test@localhost", root);
  mkdirSync(join(root, "game/src"), { recursive: true });
  mkdirSync(join(root, "game/tests/unit"), { recursive: true });
  mkdirSync(join(root, "tickets"), { recursive: true });
  mkdirSync(join(root, ".usine"), { recursive: true });
  writeFileSync(join(root, ".gitignore"), ".usine/\n.cache/\n");
  writeFileSync(join(root, "game/src/player.gd"), "extends Node\nvar speed := 1.0\n");
  writeFileSync(join(root, "game/tests/unit/test_player.gd"), "extends GutTest\nfunc test_ok() -> void:\n\tpass_test('ok')\n");
  writeFileSync(
    join(root, "usine.yaml"),
    [
      "version: 1",
      "project:",
      "  name: \"Jeu Test\"",
      "  description: \"Test assist\"",
      "  language: fr",
      "models:",
      "  endpoint: http://127.0.0.1:9999/v1",
      "  context_window: 32768",
      "  max_tokens: 4096",
      "  roles:",
      "    pilote: { model: m, thinking: low }",
      "    concepteur: { model: m, thinking: low }",
      "    ouvrier: { model: m, thinking: low }",
      "    relecteur: { model: m, thinking: low }",
      "factory:",
      `  worktrees: ${join(root, ".usine/worktrees")}`,
      "  data: .usine",
      "tickets:",
      "  dir: tickets",
      "  prefix: T",
      "  types:",
      "    - { id: code, label: Code, description: code }",
      "    - { id: correctif, label: Correctif, description: correctif }",
      "    - { id: test_humain, label: Test humain, description: test }",
      "  milestones:",
      "    - { id: M1, title: Jalon 1, objectif: Test, sortie: [] }",
      "workspace:",
      "  prepare: []",
      "  reserved: [usine.yaml, tickets/]",
      "  reserved_override_types: [correctif]",
      "gates:",
      "  - id: check",
      "    label: Check factice",
      "    run: \"true\"",
      "    timeout_s: 30",
      "agents:",
      "  pilote: { prompt: prompts/pilote.md, tools: [] }",
      "  concepteur: { prompt: prompts/concepteur.md, tools: [] }",
      "  ouvrier: { prompt: prompts/ouvrier.md, tools: [] }",
      "  specialites: {}",
      "  relecteurs: []",
      "",
    ].join("\n"),
  );
  sh("git add -A && git commit -m 'init'", root);
  return root;
}

function makeTestFactory(root: string): Factory {
  const m = loadManifest(join(root, "usine.yaml"));
  const store = new TicketStore(m);
  const f = new Factory(m, store);
  const internal = f as unknown as {
    harness: { commit: (fn: (tx: unknown) => Promise<void>) => Promise<void> };
    settings: { paused: boolean; parallel: number | null; pilotConversationId: number | null; controlConversationId: number | null };
    project: { phase: string; cycle: number; lockedMilestones: string[] };
    model: { url: string; ok: boolean; models: string[]; error: string | null };
  };
  internal.harness = { commit: async () => {} };
  internal.settings = { paused: true, parallel: 2, pilotConversationId: null, controlConversationId: null };
  internal.project = { phase: "production", cycle: 1, lockedMilestones: [] };
  internal.model = { url: "", ok: false, models: [], error: null };
  return f;
}

test("isExternalAssignee & normalizeExternalAssignee", () => {
  assert.equal(normalizeExternalAssignee("Claude Code"), "externe:claude-code");
  assert.equal(normalizeExternalAssignee("pi.dev"), "externe:pi.dev");
  assert.equal(normalizeExternalAssignee("  "), "externe");
  assert.equal(isExternalAssignee("externe"), true);
  assert.equal(isExternalAssignee("externe:gemini-cli"), true);
  assert.equal(isExternalAssignee("ouvrier"), false);
  assert.equal(isExternalAssignee("pilote"), false);
  assert.equal(isExternalAssignee(null), false);
});

test("assist : création worker vs self, claim, vérif check, fusion dans main et release", async () => {
  const root = makeTempProject();
  try {
    const f = makeTestFactory(root);

    // 1. Un ticket délégué à un ouvrier exige les champs prêts (readinessProblems).
    await assert.rejects(
      () => f.assistCreateTicket({ title: "Fix sans fichiers", assignTo: "worker", agent: "gemini" }),
      /refusé pour délégation/i,
    );

    // 2. Ticket complet délégué à un ouvrier : passe en « pret » avec assignee « ouvrier ».
    const workerRes = await f.assistCreateTicket({
      title: "Fix simple dans player.gd",
      type: "correctif",
      assignTo: "worker",
      agent: "gemini",
      milestone: "M1",
      files: ["game/src/player.gd", "game/tests/unit/test_player.gd"],
      contexte: "Corriger la vitesse de base.",
      comportement: ["speed vaut 2.0"],
      criteres: ["tools/check.sh passe"],
      tests: ["test_ok"],
    });
    assert.equal(workerRes.ticket.status, "pret");
    assert.equal(workerRes.ticket.assignee, "ouvrier");
    assert.equal(workerRes.worktree, null);

    // 3. Ticket difficile pris en charge par l'IA externe : en_cours, assignee externe:<nom>, worktree prêt.
    const selfRes = await f.assistCreateTicket({
      title: "Refonte physique complexe",
      type: "correctif",
      assignTo: "self",
      agent: "Claude Code",
      milestone: "M1",
      files: ["game/src/player.gd"],
    });
    assert.equal(selfRes.ticket.status, "en_cours");
    assert.equal(selfRes.ticket.assignee, "externe:claude-code");
    assert.ok(selfRes.ticket.labels.includes("assist-ia"));
    assert.ok(selfRes.worktree && existsSync(selfRes.worktree));

    // Le ticket externe est visible dans assistContext() sous `external`.
    const ctxView = await f.assistContext();
    assert.equal(ctxView.external.length, 1);
    assert.equal(ctxView.external[0].id, selfRes.ticket.id);
    assert.match(f.assistGuide("http://127.0.0.1:4800"), /\/api\/assist\/context/);

    // L'IA travaille dans le worktree et clôt atomiquement via assistCompleteTicket.
    writeFileSync(join(selfRes.worktree!, "game/src/player.gd"), "extends Node\nvar speed := 3.5\n");
    const doneRes = await f.assistCompleteTicket(selfRes.ticket.id, {
      agent: "Claude Code",
      summary: "Vitesse corrigée à 3.5",
      notifyPilot: false,
    });
    assert.equal(doneRes.ok, true);
    assert.equal(doneRes.ticket.status, "termine");
    assert.equal(doneRes.ticket.assignee, null);
    assert.equal(existsSync(selfRes.worktree!), false);
    assert.match(readFileSync(join(root, "game/src/player.gd"), "utf8"), /speed := 3\.5/);

    // 4. Claim puis release vers ouvrier.
    const claimed = await f.assistClaimTicket(workerRes.ticket.id, { agent: "pi.dev" });
    assert.equal(claimed.ticket.status, "en_cours");
    assert.equal(claimed.ticket.assignee, "externe:pi.dev");
    assert.ok(claimed.worktree && existsSync(claimed.worktree));

    const released = await f.assistReleaseTicket(workerRes.ticket.id, {
      agent: "pi.dev",
      to: "worker",
      reason: "Spécification validée, délégation ouvrier",
    });
    assert.equal(released.ticket.status, "pret");
    assert.equal(released.ticket.assignee, "ouvrier");
    assert.equal(existsSync(claimed.worktree!), false);

    // 5. Persistance YAML : relire depuis le disque retrouve bien les assignees externes.
    const reloaded = new TicketStore(loadManifest(join(root, "usine.yaml")));
    assert.equal(reloaded.require(selfRes.ticket.id).status, "termine");
    assert.equal(reloaded.require(workerRes.ticket.id).assignee, "ouvrier");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("action pilote : remonte un ticket bloqué au pilote avec le contexte et la note", async () => {
  const root = makeTempProject();
  try {
    const f = makeTestFactory(root);
    const created = await f.assistCreateTicket({
      title: "Contrat bloqué sur player.gd",
      type: "correctif",
      assignTo: "draft",
      milestone: "M1",
      files: ["game/src/player.gd"],
    });
    f.tickets.update(created.ticket.id, { status: "bloque", assignee: "humain" }, "usine", "contradiction");

    const sent: Array<{ requestId: string; content: unknown }> = [];
    (f as unknown as { tellPilot: (id: string, c: unknown) => Promise<void> }).tellPilot = async (requestId, content) => {
      sent.push({ requestId, content });
    };

    await f.action(created.ticket.id, "pilote", "élargir aux tests impacted");
    const t = f.tickets.require(created.ticket.id);
    assert.equal(t.status, "bloque");
    assert.equal(t.assignee, "pilote");
    assert.equal(sent.length, 1);
    assert.match(sent[0].requestId, new RegExp(`^escalade-humain:${created.ticket.id}:`));
    assert.match(String(sent[0].content), /Contrat bloqué sur player\.gd/);
    assert.match(String(sent[0].content), /élargir aux tests impacted/);
    assert.match(f.assistGuide("http://127.0.0.1:4800"), /usine-debloquer/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
