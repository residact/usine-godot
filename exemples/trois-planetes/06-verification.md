# 06 — Vérification

Trois niveaux : la vérification automatique (chaque ticket), les scénarios avec captures (chaque changement visible),
le test humain (chaque fin de jalon). Le lancement par l'usine est décrit dans `docs/usine/`.

---

## 1. Vérification automatique : `tools/check.sh` (porte de chaque ticket)

Elle doit passer à 100 %. Elle est lancée par l'ouvrier, puis par l'usine dans le worktree du ticket, puis sur `main` après fusion.

| Étape | Ce qui échoue |
|---|---|
| 1. Import headless du projet (`godot --headless --import`) | Erreur d'import, ressource cassée, `.glb` illisible |
| 2. Analyse de tous les scripts | Erreur de parse ou de type, avertissement du § 3.1 de `02-stack-godot.md` |
| 3. GUT : `tests/unit/` puis `tests/integration/` | Un test rouge, un test qui dépasse son délai |
| 4. gdlint | Règle de style violée, fichier > 300 lignes (sauf `cfg.gd`) |
| 5. Détection d'API Godot 3 | Un motif du tableau du § 4 de `02-stack-godot.md` |

Toujours lancer avec un délai : `timeout 300 tools/check.sh`.

### 1.1 Couverture attendue (état final : environ 70 fichiers de tests)

| Domaine | Fichiers `tests/unit/test_*.gd` (sim pure) | `tests/integration/test_*.gd` (nœuds) |
|---|---|---|
| Socle | math_sim, ship_input, save_game, events (signaux déclarés) | assets (préchargement, modèle absent = erreur) |
| Monde | relief_raw_sim (stats de biomes, déterminisme), relief_sim (normale, aplanissement), base_site_sim, sky_sim, sun_path_sim, asteroids_sim | planet_generator (concordance), planet (nœuds créés), asteroid_field, sun |
| Vol | flight_sim (assistance on/off, freinage, turbo, deux physiques), assist_sim, gravity_sim (fronde), landing_sim, reentry_sim, gas_giant_sim | player (step, signaux), chase_camera, landing_gear, wing_pods, engine_fx |
| Combat | combat_sim (dont repère du tireur), aim_sim, lock_on_sim, missile_sim | laser_bolts (compte d'instances), effekseer_pool (recyclage), loot, turret, player_missiles |
| IA, économie | ai_flight_sim, fighter_ai_sim, harvester_ai_sim, convoy_ai_sim, turret_ai_sim, raid_sim, enemy_economy_sim, economy_sim, mining_sim, base_defense_sim | fighter_hsm, harvester_hsm, turret_hsm (transitions en mode MANUAL), repair_drone |
| Interface | hud_format, message_queue, marker_math, minimap_project, scanner_math, victory_format | hud (structure libellé + valeur), messages, base_menu (onglets), minimap |

### 1.2 Règles pour les tests (GUT 9.7)

1. Un fichier de test : `extends GutTest`, fonctions `test_<cas>()`. Nom du fichier : `test_<module>.gd`.
2. Flottants : `assert_almost_eq(obtenu, attendu, tolérance)`. Jamais `assert_eq` sur un `float` calculé.
3. **Valeurs** : comparer à une clé `Cfg`, pas à un littéral recopié. Sinon le moindre réglage casse les tests.
4. **Exemples chiffrés du ticket** : chaque exemple du ticket devient un test.
5. **Tests de régression** pour chaque bug connu : interception dans le repère du tireur, valeur par défaut d'un paramètre
   optionnel, fronde, freinage qui ne recule pas, fronts montants lus avant le vidage, libellés de l'ATH.
6. Nœuds : `add_child_autofree(noeud)`. Pas de GPU : on teste la structure, les valeurs, les signaux (`watch_signals`,
   `assert_signal_emitted`), pas le rendu.
7. LimboAI : `hsm.update_mode = LimboHSM.MANUAL`, puis `hsm.update(dt)` dans le test. Vérifier `get_active_state()`.
8. Aucune allocation par frame : un test appelle deux fois la fonction et vérifie que l'objet renvoyé est le même (`is_same`).
9. Délai : un test ne dépasse pas 10 s. Les seuils de durée des specs (JavaScript) sont multipliés par 10.
10. **Interdits** : assertion triviale, test affaibli, `pending()` pour cacher un échec, test supprimé.

---

## 2. Scénarios et captures

**Outil** : l'autoload `DebugHook` (`src/debug/debug_hook.gd`) joue un fichier `scenarios/<nom>.json`.
Le jeu tourne sous Xvfb avec Vulkan logiciel (lavapipe), en 1280 × 720. L'usine lance le scénario et récupère les PNG.

Format (rappel) : `{"scene": "res://…" (facultatif, sinon main.tscn), "steps": [ … ]}`. Étapes :
`wait_frames`, `wait_seconds`, `call` (+ `args`), `expect` (+ `args`, `equals`), `press` (action, `seconds`), `screenshot` (nom).
Code de sortie : 0 = OK ; 1 = étape fausse, commande inconnue, ou erreur ; 2 = délai dépassé.

**Règles** :
1. Toute erreur (`push_error`, erreur de script) pendant un scénario est un échec.
2. Le pilote **regarde chaque capture** (vision) avant de valider. Il décrit en une phrase ce qu'il voit et le compare au critère.
3. Après une téléportation : `wait_seconds` 15 puis `expect terrain_ready = true`, AVANT la capture.
4. Les arguments JSON sont des flottants. Planète : 0 = A (Terra), 1 = B (Kharon), 2 = C (Mineria).
5. Nom de capture : `<jalon>-<point>` (ex. `j1-space-8km`).

### 2.1 Points de capture standard (`scenarios/std_*.json`)

| Fichier | Étapes (après `wait_seconds` 3 au démarrage) | Vérifie |
|---|---|---|
| `std_space.json` | `call teleport [0, 8000, 20, 0, -90]` · `wait_seconds 15` · `expect terrain_ready true` · `screenshot std-space` | Planète entière, halo, aucun trou |
| `std_approach.json` | `call teleport [0, 1000, 20, 0, -50]` · attente · `screenshot std-approach` | Relief, LOD sans saut |
| `std_low.json` | `call teleport [0, 50, 20, 0, 0]` · attente · `screenshot std-low` | Détail du sol, biomes |
| `std_sea.json` | `call teleport [0, 2, 0, 0, 0]` · attente · `screenshot std-sea` | Écume, reflets, Fresnel |
| `std_sunset.json` | `call teleport [0, 50, 20, 0, 0]` · `call set_sun_phase [0.25]` · attente · `screenshot std-sunset` | Ciel orangé, ombres longues |

Exemple complet (`scenarios/std_space.json`) :

```json
{"steps": [{"wait_seconds": 3},
  {"call": "teleport", "args": [0, 8000, 20, 0, -90]},
  {"wait_seconds": 15}, {"expect": "terrain_ready", "equals": true},
  {"expect": "player_alive", "equals": true}, {"screenshot": "std-space"}]}
```

### 2.2 Scénarios de jalon (à écrire par le ticket `integration` du jalon)

| Fichier | Étapes clés | Attendu |
|---|---|---|
| `j2_crash_60.json` | `teleport [0, 200, 20, 0, -60]`, `press flight_assist` (assistance coupée), `set_speed [60]`, `wait_seconds 8` | `player_alive` = false ; capture : débris, explosion, message de destruction |
| `j2_land_soft.json` | `goto_player_base`, `press lift_up 0.5`, attente, laisser redescendre | `player_landed` = true, `player_hp` = max |
| `j2_takeoff_z.json` | Sur le pad, `press thrust_forward 4` | `player_hp` inchangé, `player_landed` = false |
| `j3_dive_1400.json` | `teleport [0, 1500, 20, 0, -30]`, `set_speed [1400]` | Message « COQUE EN FUSION », puis `player_alive` = false |
| `j3_graze_1000.json` | `teleport [0, 1400, 20, 0, -10]`, `set_speed [1000]` | `heat` < 1, plasma visible, `player_alive` = true |
| `j3_air_turbo.json` | `teleport [0, 100, 20, 0, 0]`, `call hold ["boost", 10]`, `press thrust_forward 10` | `player_speed` ≤ 82 ; message « turbo indisponible » |
| `j5_mine.json` | `goto_deposit [0, 20]`, `press interact 5` | `cargo_total` > 0 ; capture du rayon extracteur |
| `j6_loot.json` | `drop_loot [300]`, `wait_seconds 10` | `credits` ou `cargo_total` augmente |
| `j6_fire.json` | `face_nearest_enemy`, `force_fire [3]` | Captures : traits rouges, impacts, explosion Effekseer |
| `j11_convoy.json` | `spawn_convoy`, `goto_convoy [600]`, `wait_seconds 10` | `convoy` renvoie un état ; escortes qui engagent |
| `j12_gas_giant.json` | `goto_gas_giant [6000]`, puis `[300]`, puis `[-1200]`, une capture à chaque | Bandes, brume, voile intérieur, pression qui monte |
| `j12_deep_sky.json` | `teleport [0, 8000, 20, 0, 0]`, `set_sun_phase [0.75]`, `look_dir` vers le trou noir | Nébuleuse, trou noir, vide d'étoiles |
| `testbed_*.json` | `"scene": "res://src/testbed/testbed.tscn"` | Vol, atterrissage, IA, effets sur terrain plat |

### 2.3 Limites connues

- Vulkan logiciel est **très lent** : FPS et durées ne sont pas représentatifs. Pour une durée : lire l'état (`expect`).
- La souris n'est pas capturée sous Xvfb : passer par `press`, `look_dir` et les commandes de debug.
- Le terrain voxel se génère en tâche de fond : toujours `terrain_ready` avant une capture.
- `DebugHook` n'a pas d'étape « attendre jusqu'à ». Mettre une attente large (15 s), puis `expect`.
- `press` bloque le scénario pendant l'appui. Pour tenir deux actions en même temps : `call hold` puis `press`.

---

## 3. Simulation hors jeu (réglages)

Pour la physique et l'équilibrage, le pilote écrit un script jetable hors du dépôt (dans le dossier de travail de l'usine)
qui enchaîne les classes pures (`FlightEnv` → `AssistSim` → `FlightSim` → `AssistSim` → `ReentrySim`) sur une grille de cas.
Lancement : `godot --headless --path game --script <script.gd>` (`extends SceneTree`, `quit()` à la fin).
Exemple réel : rentrée sur une grille vitesse (300 à 1600 m/s) × angle (5° à 80°) × assistance (oui/non) ; mesurer la charge
maximale, le temps avant la première alerte, l'issue (survie, sol, désintégration).

---

## 4. Relecture de fin de jalon par le pilote (vision)

1. `tools/check.sh` vert sur `main`.
2. Tous les scénarios `std_*` et ceux du jalon passent (code 0).
3. Pour chaque capture : une phrase « je vois … ». Comparer au critère de sortie du jalon (`04-plan-jalons.md`).
4. Défaut visible → ticket de correction précis (capture jointe, ce qui est attendu, valeur Cfg concernée).
5. Puis message à l'humain : 5 lignes de résumé et la liste du § 5.

---

## 5. Test humain de fin de jalon

| Jalon | À essayer |
|---|---|
| J1 | Descendre de 8 km au sol : trous ou sauts de LOD ? La souris est-elle naturelle ? Le décor tremble-t-il à pleine vitesse ? Le banc d'essai répond-il ? |
| J2 | Décoller avec Z, survoler, se poser sur le pad, s'écraser exprès, toucher l'eau |
| J3 | Entrée dans l'atmosphère de jour, coucher de soleil, vue de l'espace, entrée trop rapide |
| J4 | Voyager entre les trois planètes, se poser sur sa base, réapparaître |
| J5 | Un cycle complet : miner 10 unités, vendre, acheter une amélioration |
| J6 | Tirer, lisibilité des lasers de loin, explosions |
| J7–J9 | Intercepter un récolteur, survivre à un raid de menace 2, puis de menace 4 avec des défenses |
| J10 | Partie de 30 minutes, quitter, relancer (sauvegarde) |
| J11–J12 | Fronde autour de Terra, minage d'astéroïde, abattre un convoi, plonger dans la géante |

---

## 6. Budget de performance (sur un vrai GPU, jamais sous Xvfb)

Mesure par `stats()` (commande de debug), qui lit `Performance.get_monitor(...)` et `VoxelLodTerrain.get_statistics()`.

| Mesure | Cible | Moniteur |
|---|---|---|
| FPS | 60 sur un PC correct | `Performance.TIME_FPS` |
| Draw calls | < 300 | `Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME` |
| Primitives | noté à chaque jalon (pas de cible fixée par l'original) | `Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME` |
| Objets | stable sur 10 s de vol (aucune création par image) | `Performance.OBJECT_COUNT` |
| Allocations | aucune dans `_physics_process`, `_process`, `step_*` | Relecture + test `is_same` |
| Projectiles simultanés | 200 à 60 FPS | Scénario `force_fire` + `stats()` |
| Terrain | aucun trou à 150–1000 m/s | Capture + `VoxelLodTerrain.get_statistics()` |
| Démarrage | un seul écran de chargement : modèles préchargés, terrain prêt autour du pad | `terrain_ready` |

Si les draw calls dépassent 300 : augmenter `Cfg.Lod.MESH_BLOCK_SIZE`, réduire `Cfg.Lod.LOD_DISTANCE` (clés ajoutées par J1-01), couper les ombres
des petits objets. Chaque réglage = ticket `contrat` + mesure avant/après dans `DECISIONS.md`.
