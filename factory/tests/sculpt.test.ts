// Tests de sculpture CSG (formes simples, transformation figée + miroir, ajout/soustraction booléenne) et simplification gltfpack.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { bakeGlbTransform, glbMaterials, glbStats, invMat4, mul, quatXYZ, readGlb, trs } from "../src/gltf.ts";
import { buildPrimitiveGlb, csgGlb, simplifyGlbFile } from "../src/sculpt.ts";

const mockShip = join(import.meta.dirname, "../scripts/mock-assets/player_ship.glb");

function boxOf(buf: Buffer): { min: number[]; max: number[] } {
  const { json } = readGlb(buf);
  const acc = json.accessors[json.meshes[0].primitives[0].attributes.POSITION];
  return { min: acc.min, max: acc.max };
}

test("buildPrimitiveGlb : 6 formes simples en repère glTF Y-haut", async () => {
  const box = await buildPrimitiveGlb({ forme: "box", params: { lx: 2, ly: 4, lz: 6 }, couleur: "#ff4020", materiau: "bloc" });
  const b = boxOf(box);
  assert.deepEqual(b.min.map((x) => Math.round(x * 100) / 100), [-1, -2, -3]);
  assert.deepEqual(b.max.map((x) => Math.round(x * 100) / 100), [1, 2, 3]);
  assert.deepEqual(glbMaterials(box), ["bloc"]);

  for (const [forme, params] of [
    ["cyl", { r: 0.5, h: 2, segs: 16 }],
    ["sphere", { r: 1, segs: 16 }],
    ["cone", { r0: 0.8, r1: 0.2, h: 2, segs: 16 }],
    ["torus", { R: 1.0, r: 0.3, segs: 16 }],
    ["pipe", { ro: 0.7, ri: 0.4, h: 2 }],
  ] as const) {
    const glb = await buildPrimitiveGlb({ forme, params });
    const st = glbStats(glb);
    assert.ok(st.triangles > 0, `${forme} doit avoir des triangles`);
    assert.equal(st.materials, 1);
  }
});

test("invMat4 et bakeGlbTransform : translation, rotation et miroir (inversion winding)", async () => {
  const base = await buildPrimitiveGlb({ forme: "box", params: { lx: 2, ly: 2, lz: 2 }, materiau: "corps" });
  const m = trs([3, 1, -2], quatXYZ([0, 90, 0]), [-1, 1, 1]);
  const inv = invMat4(m);
  const id = mul(inv, m);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      assert.ok(Math.abs(id[c * 4 + r]! - (c === r ? 1 : 0)) < 1e-6);
    }
  }
  const baked = bakeGlbTransform(base, m);
  const { json } = readGlb(baked);
  assert.equal(json.nodes[0].translation, undefined);
  assert.equal(json.nodes[0].scale, undefined);
  const b = boxOf(baked);
  assert.deepEqual(b.min.map((x) => Math.round(x * 100) / 100), [2, 0, -3]);
  assert.deepEqual(b.max.map((x) => Math.round(x * 100) / 100), [4, 2, -1]);
  // Le maillage miroir reste utilisable dans sculta pour un booléen.
  const cutTool = await buildPrimitiveGlb({ forme: "cyl", params: { r: 0.4, h: 3, segs: 12 } });
  const bakedTool = bakeGlbTransform(cutTool, trs([3, 1, -2], [0, 0, 0, 1], [1, 1, 1]));
  const res = await csgGlb(baked, bakedTool, "cut");
  assert.ok(glbStats(res).triangles > glbStats(baked).triangles);
});

test("csgGlb : ajout et soustraction préservent les matériaux", async () => {
  const a = await buildPrimitiveGlb({ forme: "box", params: { lx: 2, ly: 2, lz: 2 }, materiau: "coque" });
  const bRaw = await buildPrimitiveGlb({ forme: "cyl", params: { r: 0.5, h: 3, segs: 16 }, materiau: "tuyere" });
  const b = bakeGlbTransform(bRaw, trs([0.8, 0, 0], [0, 0, 0, 1], [1, 1, 1]));

  const added = await csgGlb(a, b, "add");
  assert.ok(glbStats(added).triangles > 12);
  assert.deepEqual(glbMaterials(added), ["coque", "tuyere"]);

  const cut = await csgGlb(a, b, "cut");
  assert.ok(glbStats(cut).triangles > 12);
  assert.ok(glbMaterials(cut).includes("coque"));
});

test("simplifyGlbFile : réduit le nombre de triangles et la taille sur disque", async () => {
  const dir = mkdtempSync(join(tmpdir(), "usine-simp-"));
  try {
    const out = join(dir, "ship-50.glb");
    const gltfpackBin = join(import.meta.dirname, "../../.bin/gltfpack");
    const { before, after } = await simplifyGlbFile(mockShip, out, { ratio: 0.5, agressif: true, gltfpackBin });
    assert.ok(before.triangles > 5000);
    assert.ok(after.triangles < before.triangles * 0.65);
    assert.ok(after.bytes < before.bytes);
    assert.equal(after.materials, before.materials);
    assert.ok(readFileSync(out).length === after.bytes);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
