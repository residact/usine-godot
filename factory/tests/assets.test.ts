// Tests de l'inventaire des assets (utilisation dans le jeu + hiérarchie assemblage → pièces/textures).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { listAssets } from "../src/assets.ts";
import type { Manifest } from "../src/manifest.ts";

test("listAssets : détecte usedInGame et hiérarchie assemblage.json", () => {
  const root = mkdtempSync(join(tmpdir(), "usine-assets-"));
  try {
    mkdirSync(join(root, "game/src"), { recursive: true });
    mkdirSync(join(root, "game/assets/models"), { recursive: true });
    mkdirSync(join(root, "game/assets/textures"), { recursive: true });
    mkdirSync(join(root, "assets_utilisateur/atelier/A-8-vehicule/pieces"), { recursive: true });
    mkdirSync(join(root, "assets_utilisateur/atelier/A-8-vehicule/textures"), { recursive: true });

    // Un modèle référencé par chemin, un autre par nom sans extension, un troisième inutilisé.
    writeFileSync(join(root, "game/src/main.gd"), 'const M := preload("res://assets/models/hero.glb")\nvar alt := "prop_used"\n');
    writeFileSync(join(root, "game/assets/models/hero.glb"), "glb-hero");
    writeFileSync(join(root, "game/assets/models/prop_used.glb"), "glb-prop");
    writeFileSync(join(root, "game/assets/textures/unused.png"), "png-unused");

    // Assemblage validé sous assets_utilisateur/atelier/A-8-vehicule/
    const adir = join(root, "assets_utilisateur/atelier/A-8-vehicule");
    writeFileSync(join(adir, "vehicule.glb"), "glb-asm");
    writeFileSync(join(adir, "vehicule.png"), "png-render");
    writeFileSync(join(adir, "pieces/coque.glb"), "glb-coque");
    writeFileSync(join(adir, "pieces/roue.glb"), "glb-roue");
    writeFileSync(join(adir, "textures/metal.png"), "png-metal");
    writeFileSync(
      join(adir, "assemblage.json"),
      JSON.stringify({
        titre: "Véhicule",
        atelier: "A-8",
        fichier: "vehicule.glb",
        pieces: { coque: { version: 1, fichier: "pieces/coque.glb" }, roue: { version: 2, fichier: "pieces/roue.glb" } },
      }),
    );

    const entries = listAssets({ root } as Manifest, "T");
    const byPath = new Map(entries.map((e) => [e.path, e]));

    assert.equal(byPath.get("game/assets/models/hero.glb")?.usedInGame, true);
    assert.deepEqual(byPath.get("game/assets/models/hero.glb")?.usedBy, ["game/src/main.gd"]);
    assert.equal(byPath.get("game/assets/models/prop_used.glb")?.usedInGame, true);
    assert.equal(byPath.get("game/assets/textures/unused.png")?.usedInGame, false);

    const rootAsm = byPath.get("assets_utilisateur/atelier/A-8-vehicule/vehicule.glb");
    assert.equal(rootAsm?.assembly?.role, "root");
    assert.equal(rootAsm?.assembly?.piecesCount, 2);
    assert.equal(rootAsm?.assembly?.atelier, "A-8");
    assert.equal(byPath.get("assets_utilisateur/atelier/A-8-vehicule/pieces/coque.glb")?.assembly?.role, "piece");
    assert.equal(
      byPath.get("assets_utilisateur/atelier/A-8-vehicule/pieces/coque.glb")?.assembly?.root,
      "assets_utilisateur/atelier/A-8-vehicule/vehicule.glb",
    );
    assert.equal(byPath.get("assets_utilisateur/atelier/A-8-vehicule/textures/metal.png")?.assembly?.role, "texture");
    assert.equal(byPath.get("assets_utilisateur/atelier/A-8-vehicule/vehicule.png")?.assembly?.role, "preview");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
