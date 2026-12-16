# DECISIONS — journal

Une entrée par décision : date, décision, raison, alternative écartée. On ajoute en bas. On ne réécrit pas une entrée :
on écrit une nouvelle entrée qui la remplace (« remplace D-NN »).
Y noter aussi : chaque retour de l'humain, chaque ticket réécrit par le pilote après 3 échecs, chaque écart aux specs.

---

## D-01 — 2026-12-16 — Godot 4.8, Forward+, bureau Linux, GDScript typé

- **Décision** : Godot 4.8-stable, rendu Forward+ (Vulkan), application de bureau Linux. GDScript typé statiquement,
  avertissements traités comme erreurs. Pas de C#.
- **Raison** : outils 3D intégrés (physique, navigation, import glTF, LOD), écosystème d'addons (voxels, IA, effets).
  GDScript typé + avertissements en erreur = le moteur attrape les erreurs d'un petit modèle avant l'exécution.
- **Écarté** : rester sur Three.js/navigateur (tout l'outillage 3D à écrire à la main) ; C# (chaîne .NET plus lourde,
  moins d'exemples Godot 4 pour un petit modèle).

## D-02 — 2026-12-16 — Jolt, 60 ticks/s, interpolation physique, sim pure

- **Décision** : `physics_engine = "Jolt Physics"`, 60 ticks/s, `physics_interpolation = true`. Vol, gravité, rentrée restent
  des classes `RefCounted` pures dans `src/sim/`. Le vaisseau est un `RigidBody3D` en `custom_integrator = true` : la sim calcule
  la vitesse, Jolt intègre la position et gère les contacts.
- **Raison** : garder les 748 tests de comportement de l'original (sim testable sans scène) ; l'interpolation de Godot remplace
  l'interpolation maison (décor qui tremblait).
- **Écarté** : physique entièrement Jolt (forces) — le ressenti réglé par l'humain serait perdu ; `CharacterBody3D` — pas de réponse
  physique aux chocs.

## D-03 — 2026-12-16 — Planètes en Voxel Tools

- **Décision** : `VoxelLodTerrain` + `VoxelMesherTransvoxel` + `VoxelGeneratorGraph` construit en code (SDF sphère + relief).
  La fonction de relief reste une classe pure testée (stats de biomes sur 20 000 points) pour la sim et le placement.
  Les tickets quadtree, workers et chunks de S1 disparaissent.
- **Raison** : LOD, threads, transitions sans trou et collisions fournis. Les tickets les plus risqués de S1 (jupes, pool) sont supprimés.
- **Écarté** : réécrire la cube-sphère en GDScript (lent, risqué) ; Terrain3D (heightmap plate, ne fait pas de sphère).

## D-04 — 2026-12-16 — Terrain3D pour le banc d'essai seulement

- **Décision** : Terrain3D sert à `src/testbed/` : terrain plat pour régler et tester vol, atterrissage, IA, effets, et pour des captures reproductibles.
- **Raison** : itérer hors planète, sans attendre la génération voxel. Terrain3D ne fait pas de sphère.
- **Écarté** : un simple `PlaneMesh` (pas de relief pour tester l'assistance de garde au sol).

## D-05 — 2026-12-16 — IA avec LimboAI

- **Décision** : LimboAI 1.9. `LimboHSM` pour les comportements (chasseur, récolteur, convoi, tourelle), `BehaviorTree` construits en
  code, tâches GDScript `extends BTAction`/`BTCondition` dans `src/ai/`. Pas de `.tres` d'arbre écrit à la main.
  La logique chiffrée (interception, menace, choix de gisement) reste pure et testée.
- **Raison** : états et séquences lisibles, débogueur visuel ; les calculs restent testables sans scène.
- **Écarté** : machines à états maison en `match` (l'original) — fonctionne, mais perd l'outillage ; `.tres` à la main — un petit
  modèle casse le format.

## D-06 — 2026-12-16 — Navigation Recast via NavigationServer3D

- **Décision** : `NavigationRegion3D` + navmesh cuit au runtime sur les plateaux aplanis des bases, pour les drones et les futures
  unités au sol.
- **Raison** : Recast est intégré à Godot ; les plateaux sont plats (aplanissement de la base).
- **Écarté** : navmesh sur toute la sphère (inutile, coûteux).

## D-07 — 2026-12-16 — Effets Effekseer

- **Décision** : Effekseer for Godot 4 (`EffekseerEmitter3D`), effets d'exemple CC-0 dans `game/assets/effects/effekseer/`.
  À défaut : `GPUParticles3D`. Un modèle ne peut pas éditer un `.efkefc` : on choisit, met à l'échelle, colore.
  Les traits de laser restent un `MultiMeshInstance3D` + shader (200 projectiles).
- **Raison** : effets riches sans écrire de shader d'explosion.
- **Écarté** : shaders d'effets maison (l'original : 4 shaders, tests lourds) pour les impacts et explosions.

## D-08 — 2026-12-16 — Matériaux Material Maker

- **Décision** : Material Maker 1.8 (`.bin/material_maker/`) pour roche, herbe, neige, sable, métal → PNG dans
  `game/assets/materials/`. L'export en ligne de commande est à vérifier au premier ticket (J3-08) ; s'il échoue, l'humain exporte.
- **Raison** : textures procédurales raccordables, sources `.ptex` versionnées.
- **Écarté** : textures téléchargées (licences, cohérence) ; tout procédural en shader (plus de calcul par fragment).

## D-09 — 2026-12-16 — Modèles : sculta → gltfpack → import Godot

- **Décision** : pipeline sculta inchangé (`.sculta` → `.glb`), puis gltfpack (`.bin/gltfpack`), puis import Godot (LOD générés par
  Godot). Sortie dans `game/assets/models/`. Modèles écrits directement dans le repère Godot : avant = −Z (donc nez = +Y sculta).
- **Raison** : les 26 fiches de S5 restent valables ; tourner les modèles au chargement causait une erreur par modèle.
- **Écarté** : Blender en script (pas de boucle preview pour l'agent).

## D-10 — 2026-12-16 — Shaders Godot, pas de logdepthbuf

- **Décision** : langage de shader Godot (`spatial`, `sky`, `canvas_item`), fichiers `.gdshader` dans `src/**/shaders/`.
  Profondeur inversée de Godot, near 0,5 / far 60000.
- **Raison** : la profondeur inversée suffit de 0,5 m à 60 km.
- **Écarté** : profondeur logarithmique écrite à la main (inutile, casse les ombres).

## D-11 — 2026-12-16 — Interface Control, audio procédural, sauvegarde JSON

- **Décision** : ATH en nœuds `Control` (+ shaders `canvas_item` pour l'holographique), thème dans `src/ui/`. Audio par
  `AudioStreamGenerator`. Sauvegarde JSON dans `user://save.json`, validée et versionnée (version 1).
- **Raison** : équivalents directs du DOM, de WebAudio et du stockage local.
- **Écarté** : ATH en 3D dans la scène (l'humain avait refusé l'inclinaison 3D) ; `ConfigFile` (format moins strict à valider).

## D-12 — 2026-12-16 — godot-mcp pour les scènes

- **Décision** : les agents ont godot-mcp (lancer, lire le debug, créer des scènes et des nœuds). Les `.tscn` sont créées par
  godot-mcp ou construites en code. Jamais de `.tscn` complexe écrite à la main.
- **Raison** : le format `.tscn` (identifiants, sous-ressources) est fragile pour un petit modèle.
- **Écarté** : `.tscn` écrites à la main.

## D-13 — 2026-12-16 — Tests GUT, `tools/check.sh`, scénarios DebugHook

- **Décision** : GUT 9.7 (`tests/unit/` pour la sim, `tests/integration/` pour les nœuds). Porte de chaque ticket :
  `tools/check.sh` (import headless, analyse, GUT, gdlint, détection d'API Godot 3). Captures : scénarios JSON joués par l'autoload
  `DebugHook`, sous Xvfb + Vulkan logiciel.
- **Raison** : même méthode que l'original (tests + captures), outils natifs Godot.
- **Écarté** : gdUnit4 (moins répandu dans les exemples) ; captures dans l'éditeur (non reproductibles).

## D-14 — 2026-12-16 — Arborescence du jeu

- **Décision** : `game/project.godot`, scène `res://src/main.tscn`, `src/core/` (`cfg.gd` = `Cfg`, `events.gd` = `Events`, `ids.gd`),
  `sim/`, `world/`, `entities/`, `ai/`, `fx/`, `ui/`, `audio/`, `debug/`, `testbed/`, `tests/`, `scenarios/`,
  `assets/{models,materials,effects,textures}`, `addons/` (interdit aux agents). Détail : `03-architecture-godot.md`.
- **Raison** : couches de l'original conservées ; `render/` éclaté en `world/` et `fx/`.
- **Écarté** : arborescence par scène (mélange logique pure et nœuds).

## D-15 — 2026-12-16 — Flottants simples, unités, clavier physique

- **Décision** : précision flottante simple (système < 25 km). Mètres, secondes, radians. Actions de l'InputMap sur touches
  physiques (AZERTY = QWERTY).
- **Raison** : l'original n'avait pas d'origine flottante jusqu'à 20 km ; `physical_keycode` = `KeyboardEvent.code`.
- **Écarté** : compilation de Godot en double précision (pas de binaire officiel, addons à recompiler).

## D-16 — 2026-12-16 — Rôles : pilote, ouvriers, relecteurs, code de l'usine

- **Décision** : le pilote (Qwen) découpe en tickets, écrit les tickets `contrat`, relit les fins de jalon (vision sur captures) ;
  les ouvriers (Qwen) codent un ticket chacun dans un worktree ; des relecteurs spécialisés (Qwen) relisent ; le code de l'usine
  fait worktrees, vérifications, contrôle de périmètre, fusion. Les contrats passent AVANT les tickets qui en dépendent.
  J0 fait par l'architecte. Détail : `docs/usine/`.
- **Raison** : méthode qui a réussi 88 tickets sur l'original ; l'intégration, faite avant par un grand modèle, devient des tickets
  `integration` très détaillés.
- **Écarté** : un seul agent qui fait tout (contexte saturé, pas de parallélisme).

---

## Décisions tranchées à la rédaction de ces documents

## D-17 — 2026-12-16 — Noms de classes sans collision

- **Décision** : classes pures de `sim/` suffixées `Sim` (`FlightSim`, `GravitySim`…). `Environment` de S2 → `FlightEnv` ;
  `input` → `ShipInput` ; `sky` → `SkySim`. Liste des noms interdits : `02-stack-godot.md` § 3.2.
- **Raison** : `Environment`, `Input`, `Engine`… existent dans Godot ; une classe globale `Ship` ou `Flight` à côté de `Cfg.Ship` prêterait à confusion.
- **Écarté** : garder les noms de l'original.

## D-18 — 2026-12-16 — Le contact sol/eau reste décidé par la sim

- **Décision** : `LandingSim` + relief pur décident posé/rebond/crash/eau. Jolt gère bâtiments, astéroïdes, et le maillage voxel en
  filet de sécurité. `LandingSim` reçoit la hauteur et la normale du sol de l'appelant (relief pur sur une planète, Terrain3D au banc d'essai).
- **Raison** : seuils chiffrés (6 m/s, 25°, 10 m/s) testables sans scène ; le maillage voxel approche le relief à ~0,5 m.
- **Écarté** : contact par les collisions Jolt (non testable unitairement, seuils dépendants du maillage).

## D-19 — 2026-12-16 — Ennemis, missiles, projectiles sans corps Jolt

- **Décision** : ils sont simulés par la sim (sphères, relief pur) et posés sur des `Node3D`. Seuls le joueur (`RigidBody3D`) et les
  obstacles (`StaticBody3D`) sont dans Jolt.
- **Raison** : comportement identique à l'original ; les collisions Jolt n'existent qu'autour du `VoxelViewer`.
- **Écarté** : un `RigidBody3D` par ennemi (coût, IA loin du joueur sans collisions de terrain).

## D-20 — 2026-12-16 — Océan en sphère séparée

- **Décision** : une sphère de rayon 1000 m par planète, shader `ocean.gdshader` ; profondeur de l'eau lue dans la texture de profondeur.
- **Raison** : l'original dessinait l'océan sur la géométrie des chunks (`aHeight`), qui n'existe plus avec Voxel Tools.
- **Écarté** : océan dans le maillage voxel (pas de transparence séparée).

## D-21 — 2026-12-16 — Bruit FastNoiseLite, stats de biomes à re-régler

- **Décision** : `FastNoiseLite` (simplex, sans fractale) remplace `simplex-noise` dans `ReliefRawSim` ; le même objet sert au graphe
  voxel (`NODE_NOISE_3D`). Les paramètres de `Cfg.Terrain` sont re-réglés jusqu'aux stats cibles (38/32/13/9/8 %, ±5).
- **Raison** : relief pur et relief voxel doivent donner la même hauteur (écart ≤ 0,5 m).
- **Écarté** : réimplémenter `simplex-noise` en GDScript (le graphe voxel ne pourrait pas l'utiliser).

## D-22 — 2026-12-16 — Seuils de durée ×10

- **Décision** : les seuils de durée des tests écrits pour JavaScript (ex. 100 000 `heightAt` < 400 ms) sont multipliés par 10 en GDScript.
  La valeur mesurée est notée ici au premier passage.
- **Raison** : GDScript est plus lent qu'un JavaScript compilé à la volée.
- **Écarté** : supprimer les tests de performance (perte de la garantie anti-régression).
