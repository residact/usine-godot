// Assemblage de .glb (src/gltf.ts) sur les modèles factices de l'interface (scripts/mock-assets).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  assembleGlb, boxUv, evalEasing, evalTrackAt, glbMaterials, hexToLinear, projectUv, quatXYZ, readGlb, rotateVecByQuat, transformUv, type Vec3,
} from "../src/gltf.ts";

const dir = join(import.meta.dirname, "../scripts/mock-assets");
const ship = readFileSync(join(dir, "player_ship.glb"));
const pod = readFileSync(join(dir, "player_wing_pod.glb"));
const tex = join(dir, "metal.png");

test("assemble : un nœud par placement, matériaux par pièce, réglages et texture écrits", () => {
  const out = assembleGlb(
    [
      { nom: "coque-1", piece: "coque", glb: ship, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] },
      { nom: "nacelle-1", piece: "nacelle", glb: pod, position: [3, 0, 0], rotation: [0, 90, 0], echelle: [1, 1, 1] },
      { nom: "nacelle-2", piece: "nacelle", glb: pod, position: [-3, 0, 0], rotation: [0, 0, 0], echelle: [-1, 1, 1] },
    ],
    (piece, m) => (piece === "coque" && m === "hull" ? { texture: tex, taille: 2, metal: 0.3 } : piece === "nacelle" && m === "hull" ? { couleur: "#ff8040" } : undefined),
    (p) => readFileSync(p),
  );
  const { json, bin } = readGlb(out);
  const roots = json.scenes[0].nodes.map((i: number) => json.nodes[i]);
  assert.deepEqual(roots.map((n: { name: string }) => n.name), ["coque-1", "nacelle-1", "nacelle-2"]);
  assert.deepEqual(roots[2].scale, [-1, 1, 1]);
  // Matériaux : ceux de la coque + ceux de la nacelle une seule fois (partagés par ses deux placements).
  assert.equal(json.materials.length, glbMaterials(ship).length + glbMaterials(pod).length);
  const hull = json.materials.find((m: { name: string }) => m.name === "coque/hull");
  assert.equal(hull.pbrMetallicRoughness.metallicFactor, 0.3);
  assert.deepEqual(hull.pbrMetallicRoughness.baseColorFactor.slice(0, 3), [1, 1, 1]);
  assert.equal(json.images.length, 1);
  assert.equal(json.images[0].mimeType, "image/png");
  const podHull = json.materials.find((m: { name: string }) => m.name === "nacelle/hull");
  assert.deepEqual(podHull.pbrMetallicRoughness.baseColorFactor.slice(0, 3), hexToLinear("#ff8040"));
  // Les primitives texturées ont des UV, les autres non.
  const hullIdx = json.materials.indexOf(hull);
  for (const mesh of json.meshes) for (const p of mesh.primitives) assert.equal(p.attributes.TEXCOORD_0 !== undefined, p.material === hullIdx);
  // Tous les bufferViews tiennent dans le binaire.
  for (const bv of json.bufferViews) assert.ok(bv.byteOffset + bv.byteLength <= bin.length);
});

test("boxUv : projection selon la normale dominante, en mètres", () => {
  const pos = new Float32Array([1, 2, 3, 1, 2, 3, 1, 2, 3]);
  const nrm = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  assert.deepEqual([...boxUv(pos, nrm, 2)], [1.5, -1, 0.5, 1.5, 0.5, -1]);
});

test("quatXYZ et couleurs", () => {
  const q = quatXYZ([0, 90, 0]);
  assert.ok(Math.abs(q[1] - Math.SQRT1_2) < 1e-9 && Math.abs(q[3] - Math.SQRT1_2) < 1e-9);
  assert.deepEqual(hexToLinear("#ffffff"), [1, 1, 1]);
  assert.throws(() => hexToLinear("rouge"));
});

test("transformUv : même placement que three.js (Matrix3.setUvTransform, centre 0)", async () => {
  // three.js de l'interface (sans types : c'est la référence de l'aperçu).
  const { Matrix3, Vector2 } = await import(String(new URL("../web/vendor/three/build/three.module.js", import.meta.url)));
  const uv = new Float32Array([0.3, -1.2, 2.5, 0.7]);
  const r = { taille: 0.8, decalage: [0.25, 0.6] as [number, number], angle: 30 };
  const out = transformUv(uv, r);
  const m = new Matrix3().setUvTransform(0.25, 0.6, 1 / 0.8, 1 / 0.8, (30 * Math.PI) / 180, 0, 0);
  for (let i = 0; i < 2; i++) {
    const v = new Vector2(uv[2 * i], uv[2 * i + 1]).applyMatrix3(m);
    assert.ok(Math.abs(v.x - out[2 * i]!) < 1e-5 && Math.abs(v.y - out[2 * i + 1]!) < 1e-5);
  }
});

test("projection : chaque face prend la vue vers laquelle elle est tournée, miroirs et rotations compris", () => {
  const vues = { cote_gauche: [0, 0, 1, 0.25], dessus: [0, 0.25, 1, 0.25], face: [0, 0.5, 1, 0.25] };
  const box = { min: [-1, -1, -1] as Vec3, max: [1, 1, 1] as Vec3 };
  // Un sommet au coin (x+, y+, z−) avec trois normales : −X, +Y, −Z (repère identité).
  const pos = new Float32Array([1, 1, -1, 1, 1, -1, 1, 1, -1]);
  const nrm = new Float32Array([-1, 0, 0, 0, 1, 0, 0, 0, -1]);
  const id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const uv = projectUv(pos, nrm, id, box, vues);
  // côté gauche : u = z (0 à l'avant), v = 1 − y ; dessus : u = x, v = z ; face : u = 1 − x, v = 1 − y.
  assert.deepEqual([...uv].map((x) => Math.round(x * 1000) / 1000), [0, 0, 1, 0.25, 0, 0.5]);
  // Miroir X (échelle −1) puis rotation de +90° autour de Y. Sommet (−1, 0, 0) de normale (−1, 0, 0) :
  // miroir → (1, 0, 0) normale +X ; rotation (X → −Z) → (0, 0, −1) normale −Z : vue de face, au centre.
  // Avec une vue arrière disponible, une normale mal transformée (+Z) tomberait dans l'arrière.
  const [x, y, z, w] = quatXYZ([0, 90, 0]);
  const r = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
  const m = [-r[0], -r[1], -r[2], 0, r[3], r[4], r[5], 0, r[6], r[7], r[8], 0, 0, 0, 0, 1];
  const one = projectUv(new Float32Array([-1, 0, 0]), new Float32Array([-1, 0, 0]), m, box, { ...vues, arriere: [0, 0.75, 1, 0.25] });
  assert.ok(Math.abs(one[0] - 0.5) < 1e-6 && Math.abs(one[1] - 0.625) < 1e-6, `centre de la vue de face attendu, uv=${[...one]}`);
});

test("assembleGlb : animations glTF 2.0 (pivot, boucle 360°, ping_pong) et points d'attache", () => {
  const out = assembleGlb(
    [
      { nom: "base-1", piece: "base", glb: ship, position: [0, 0, 0], rotation: [0, 0, 0], echelle: [1, 1, 1] },
      { nom: "volet-1", piece: "volet", glb: pod, position: [2, -0.5, 0.4], rotation: [0, 0, 0], echelle: [1, 1, 1] },
    ],
    () => undefined,
    (p) => readFileSync(p),
    undefined,
    undefined,
    {
      animations: [
        {
          id: "ouvrir",
          nom: "ouvrir_volet",
          mode: "bascule",
          duree: 1.0,
          lissage: "smooth",
          pistes: [
            {
              cible: "volet-1",
              pivot: [2, 0, 0.4],
              cles: [
                { t: 0, rotation: [-90, 0, 0], visible: false },
                { t: 1, rotation: [0, 0, 0] },
              ],
            },
          ],
        },
        {
          id: "rotor",
          nom: "rotation_continue",
          mode: "boucle",
          duree: 2.0,
          lissage: "linear",
          pistes: [
            {
              cible: "volet-1",
              pivot: [2, -0.5, 0.4],
              cles: [
                { t: 0, rotation: [0, 0, 0] },
                { t: 1, rotation: [0, 360, 0] },
              ],
            },
          ],
        },
        {
          id: "osc",
          nom: "oscillation",
          mode: "ping_pong",
          duree: 1.5,
          lissage: "smooth",
          pistes: [
            {
              cible: "volet-1",
              pivot: [2, 0, 0.4],
              cles: [
                { t: 0, rotation: [0, 0, -10] },
                { t: 1, rotation: [0, 0, 10] },
              ],
            },
          ],
        },
      ],
      points: [
        { id: "socket_enfant", parent: "volet-1", position: [2, -0.5, 1.2], rotation: [0, 0, 0], role: "effet" },
        { id: "socket_racine", position: [0, 1, -2], role: "caméra" },
      ],
    },
  );

  const { json, bin } = readGlb(out);
  for (const bv of json.bufferViews) assert.ok(bv.byteOffset + bv.byteLength <= bin.length);

  // Nœuds : base-1 direct, volet-1 enveloppé dans un pivot, socket_enfant rattaché à volet-1, socket_racine à la scène.
  const voletPivotIdx = json.nodes.findIndex((n: { name: string }) => n.name === "volet-1");
  assert.ok(voletPivotIdx >= 0);
  const voletPivot = json.nodes[voletPivotIdx];
  assert.deepEqual(voletPivot.translation, [2, 0, 0.4]);
  const childNames = (voletPivot.children ?? []).map((i: number) => json.nodes[i].name);
  assert.ok(childNames.includes("volet-1_mesh"));
  assert.ok(childNames.includes("socket_enfant"));
  const inner = json.nodes[voletPivot.children[0]];
  // T(pivot) + T(pos - pivot) = T(pos) au repos :
  assert.ok(Math.abs((voletPivot.translation[1] + inner.translation[1]) - (-0.5)) < 1e-6);

  const socketChild = json.nodes.find((n: { name: string }) => n.name === "socket_enfant");
  assert.ok(Math.abs(socketChild.translation[1] - (-0.5)) < 1e-6);
  assert.ok(Math.abs(socketChild.translation[2] - 0.8) < 1e-6);
  assert.ok(json.scenes[0].nodes.some((i: number) => json.nodes[i].name === "socket_racine"));

  // Animations glTF 2.0 valides : 3 clips, bufferView sans target sur les buffers d'anim, min/max sur le temps.
  assert.equal(json.animations.length, 3);
  assert.deepEqual(json.animations.map((a: { name: string }) => a.name), ["ouvrir_volet", "rotation_continue", "oscillation"]);
  for (const anim of json.animations) {
    assert.equal(anim.channels.length, 3);
    for (const ch of anim.channels) assert.equal(ch.target.node, voletPivotIdx);
    const timeAcc = json.accessors[anim.samplers[0].input];
    assert.equal(timeAcc.type, "SCALAR");
    assert.equal(timeAcc.min[0], 0);
    assert.ok(timeAcc.max[0] > 0);
    assert.equal(json.bufferViews[timeAcc.bufferView].target, undefined);
  }
  const oscTimeAcc = json.accessors[json.animations[2].samplers[0].input];
  assert.equal(oscTimeAcc.max[0], 3.0);

  // Vérification de evalEasing, evalTrackAt et rotateVecByQuat.
  assert.equal(evalEasing(0.5, "linear"), 0.5);
  assert.equal(evalEasing(0.5, "smooth"), 0.5);
  const mid = evalTrackAt({ cible: "x", cles: [{ t: 0, rotation: [0, 0, 0] }, { t: 1, rotation: [0, 180, 0] }] }, 0.5, "linear");
  assert.ok(Math.abs(mid.rotation[1] - 90) < 1e-6);
  const rotated = rotateVecByQuat([1, 0, 0], quatXYZ([0, 90, 0]));
  assert.ok(Math.abs(rotated[2] - (-1)) < 1e-6);
});
