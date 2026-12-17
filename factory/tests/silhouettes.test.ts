// Pièces lisses tirées des contours (src/silhouettes.ts) et projection avec occlusion (web/projection.js).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { loftSculta, profils, revolutionSculta, type Contours } from "../src/silhouettes.ts";
import { depthMaps, projectVertices } from "../web/projection.js";

// Un objet de 4 m de long : dessus 2 m de large (x ±1), côté 1 m de haut (z 0..1), plus un « train » détaché sous lui.
const c: Contours = {
  xy: [[[-1, -2], [1, -2], [1, 2], [-1, 2]]],
  yz: [[[-2, 0], [2, 0], [2, 1], [-2, 1]], [[-0.2, -0.8], [0.2, -0.8], [0.2, -0.3], [-0.2, -0.3]]],
};
const sculta = join(import.meta.dirname, "../node_modules/.bin/sculta");

test("profils : l'étendue principale de chaque vue, sans le morceau détaché", () => {
  const rows = profils(c, { x: [-3, 3], y: [-1.5, 1.5], z: [-2, 2] }, 6, 0);
  assert.equal(rows.length, 7);
  for (const r of rows) {
    assert.ok(Math.abs(r.x0 + 1) < 1e-9 && Math.abs(r.x1 - 1) < 1e-9);
    assert.ok(Math.abs(r.z0) < 1e-9 && Math.abs(r.z1 - 1) < 1e-9, `z ${r.z0}..${r.z1} (le train en dessous est ignoré)`);
  }
});

test("loft et révolution : scripts sculta étanches aux bonnes dimensions", () => {
  const dir = mkdtempSync(join(tmpdir(), "silh-"));
  const src = loftSculta(c, { nom: "coque", materiau: "coque", couleur: [0.8, 0.8, 0.8], zone: { x: [-3, 3], y: [-2, 2], z: [-0.01, 2] }, symetrique: true, exposant: 2 }) +
    revolutionSculta(c, { nom: "tube", materiau: "metal", couleur: [0.3, 0.3, 0.3], zone: { x: [0, 1], y: [-1, 1], z: [0, 1] }, rayon: "dessus" });
  writeFileSync(join(dir, "t.sculta"), src);
  const out = JSON.parse(execFileSync(sculta, ["eval", "--scene", "--json", join(dir, "t.sculta")], { encoding: "utf8" }));
  const coque = out.parts.coque, tube = out.parts.tube;
  assert.ok(coque.watertight && tube.watertight);
  // Coque : 2 m de large, 1 m de haut, ~4 m de long (stations jusqu'aux bouts).
  assert.ok(Math.abs(coque.size[0] - 2) < 0.05 && Math.abs(coque.size[2] - 1) < 0.05 && coque.size[1] > 3.8, JSON.stringify(coque.size));
  // Tube : rayon 0.5 (demi-largeur de dessus dans x 0..1), centré en x 0.5, axe selon Y.
  assert.ok(Math.abs(tube.size[0] - 1) < 0.05 && Math.abs(tube.size[2] - 1) < 0.05 && Math.abs((tube.bbox_min[0] + tube.bbox_max[0]) / 2 - 0.5) < 0.02, JSON.stringify(tube));
});

test("projection : un sommet caché dans une vue prend la suivante", () => {
  // Deux carrés face à la caméra de gauche (−X) : un devant (x = −1), un derrière (x = 1), même place à l'image.
  const quad = (x: number) => [x, 0, 0, x, 1, 0, x, 0, 1, x, 1, 0, x, 1, 1, x, 0, 1];
  const tris = [...quad(-1), ...quad(1)];
  const box = { min: [-1, 0, 0], max: [1, 1, 1] };
  const maps = depthMaps(tris, box);
  const vues = { cote_gauche: [0, 0, 1, 0.5], dessus: [0, 0.5, 1, 0.5] };
  // Sommet du carré de derrière, normale un peu vers le haut : caché à gauche → vue de dessus.
  const n = [-0.8, 0.6, 0];
  const back = projectVertices(new Float32Array([1, 0.5, 0.5]), new Float32Array(n), box, vues, maps);
  const front = projectVertices(new Float32Array([-1, 0.5, 0.5]), new Float32Array(n), box, vues, maps);
  assert.ok(front[1]! < 0.5, "le carré de devant est vu de gauche");
  assert.ok(back[1]! >= 0.5, "le carré de derrière, caché, prend la vue de dessus");
});
