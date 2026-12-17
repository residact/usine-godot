// Ébauche automatique (src/ebauche.ts) : découpe d'une silhouette synthétique en pièces, scripts sculta valides.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ebauche } from "../src/ebauche.ts";
import { bulleSculta, bulleSurSculta, exprPiece, type Contours } from "../src/silhouettes.ts";

const sculta = join(import.meta.dirname, "../node_modules/.bin/sculta");

/** Contours d'un masque défini par un prédicat : un rectangle par suite pleine de chaque rangée. */
function masque(plein: (a: number, b: number) => boolean, a0: number, a1: number, b0: number, b1: number, s = 0.02): number[][][] {
  const out: number[][][] = [];
  for (let b = b0; b < b1; b += s) {
    let st: number | null = null;
    for (let a = a0; a <= a1 + s; a += s) {
      const on = a <= a1 && plein(a + s / 2, b + s / 2);
      if (on && st === null) st = a;
      if (!on && st !== null) { out.push([[st, b], [a, b], [a, b + s], [st, b + s]]); st = null; }
    }
  }
  return out;
}

// Chasseur : fuselage (|x| ≤ 1, 10 m), aile (x 1..5, y −2.5..0.5, 0.2 m d'épaisseur), nacelles rondes (x ±3, R 0.6),
// dérive fine au-dessus de l'arrière.
const pod = (x: number, z: number) => Math.hypot(Math.abs(x) - 3, z) <= 0.6;
const c: Contours = {
  xy: masque((x, y) => (Math.abs(x) <= 1 && Math.abs(y) <= 5) || (Math.abs(x) <= 5 && y >= -2.5 && y <= 0.5), -6, 6, -6, 6),
  yz: masque((y, z) => (Math.abs(y) <= 5 && Math.abs(z) <= 1) || (y >= -4 && y <= -2 && z >= 0 && z <= 2.2), -6, 6, -3, 3),
  xz: masque((x, z) => (Math.abs(x) <= 1 && Math.abs(z) <= 1) || (Math.abs(x) <= 5 && Math.abs(z) <= 0.1) || pod(x, z) || (Math.abs(x) <= 0.1 && z >= 0 && z <= 2.2), -6, 6, -3, 3),
};

test("ebauche : coque, nacelles rondes, aile et dérive retrouvées", () => {
  const e = ebauche(c);
  const by = new Map(e.pieces.map((p) => [p.piece, p]));
  const coque = by.get("coque");
  assert.ok(coque, e.rapport.join("\n"));
  assert.ok(Math.abs(coque.zone.x[1] - 1) < 0.15, `demi-largeur de coque ${coque.zone.x[1]}`);
  const nacelle = by.get("nacelle");
  assert.ok(nacelle && nacelle.type === "revolution" && nacelle.miroir, e.rapport.join("\n"));
  assert.ok(Math.abs((nacelle.zone.x[0] + nacelle.zone.x[1]) / 2 - 3) < 0.15, `axe de nacelle ${nacelle.zone.x}`);
  assert.ok(Math.abs((nacelle.zone.x[1] - nacelle.zone.x[0]) / 2 - 0.6) < 0.12, `rayon de nacelle ${nacelle.zone.x}`);
  const aile = by.get("aile");
  assert.ok(aile && aile.miroir && aile.zone.z[1] - aile.zone.z[0] <= 0.4, e.rapport.join("\n"));
  assert.ok(by.get("derive"), e.rapport.join("\n"));
});

test("ebauche et bulle : chaque script se construit en un solide étanche", () => {
  const dir = mkdtempSync(join(tmpdir(), "ebauche-"));
  const e = ebauche(c);
  const src = e.pieces.map((p) => p.source).join("") +
    bulleSculta({ nom: "verriere", materiau: "verre", couleur: [0.5, 0.4, 0.2], zone: { x: [-0.6, 0.6], y: [0, 3], z: [0.9, 1.6] } }) +
    bulleSurSculta(exprPiece(e.pieces.find((p) => p.piece === "coque")!.source, "coque")!, { nom: "vitre", materiau: "verre", couleur: [0.5, 0.4, 0.2], zone: { x: [-0.6, 0.6], y: [1, 3], z: [0.5, 1.5] } });
  writeFileSync(join(dir, "e.sculta"), src);
  const out = execFileSync(sculta, ["eval", "--scene", "--out", join(dir, "e.glb"), join(dir, "e.sculta")], { encoding: "utf8" });
  for (const p of [...e.pieces.map((p) => p.piece), "verriere", "vitre"]) assert.match(out, new RegExp(`- ${p}: .*WT=ok`), `${p} :\n${out}`);
});
