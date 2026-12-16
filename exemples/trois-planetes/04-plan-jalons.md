# 04 — Plan : jalons J0 → J14 (Godot)

Lecture : chaque jalon = objectif, tickets, critères de sortie chiffrés, test humain.
Format des tickets, lancement, revue, fusion : `docs/usine/`. Chemins relatifs à `game/`.

## Règles du plan

1. Identifiant ici : `J<n>-<nn>`. Le pilote renumérote en `T-NNNN` à la création et garde la référence (ex. « J1-05 / V-04 »).
2. `src/core/cfg.gd` existe déjà avec les valeurs des specs : un ticket `contrat` n'y ajoute que les clés manquantes.
   Types : `contrat` (signatures, stubs, clés Cfg nouvelles, signaux), `code` (sim pure ou nœud), `shader`, `asset` (sculta, Material Maker,
   Effekseer), `integration` (module racine, ordre des appels, scénarios). Un ticket `contrat` passe toujours en premier.
3. Tout ticket `code` sur `src/sim/` crée ou complète `tests/unit/test_<module>.gd`. Tout ticket nœud ajoute un test dans
   `tests/integration/` quand c'est testable sans GPU. Ces fichiers de test ne sont pas répétés dans les tableaux.
4. Deux tickets qui touchent le même fichier ne tournent jamais en même temps. « → » dans Dép. = séquentiel.
5. Le détail (valeurs, formules, critères) est dans la section de spec citée. Le pilote le recopie dans le ticket.
6. Les modèles 3D (S5) se glissent dans n'importe quel lot, si les cotes des pièces mobiles sont déjà dans `Cfg`.

### Tickets des specs supprimés ou fusionnés (ne pas les créer)

| Spec | Tickets | Remplacés par |
|---|---|---|
| S1 | S1-02 (géométrie cube-sphère), S1-11 (quadtree), S1-16 (chunkMesh), S1-17 (worker), S1-18 (pool), S1-22 (PlanetRenderer) | Voxel Tools : J1-09, J1-10 |
| S1 | S1-07 (scène WebGL) | J1-12 (`world_env.gd`) |
| S2 | V-02 (boucle à pas fixe), interpolation du rendu dans V-23 | Ticks physiques + `physics_interpolation` (réglage) |
| S3 | C-18, C-19 (impacts, explosions en shaders) | Effekseer : J6-06, J6-07 |
| Tous | Tests « chunks logdepthbuf présents » | Supprimés (profondeur inversée de Godot) |

**Volume estimé** : environ 95 tickets d'ouvriers, dont 12 `contrat` et 16 `integration`.

---

## J0 — Mise en place ✅ FAIT (architecte)

Fait : `tools/setup.sh` et `tools/versions.env` (versions du `02-stack-godot.md` § 1), Godot 4.8 et addons installés,
`game/project.godot` (Jolt, Forward+), autoload `DebugHook`, faisabilité Voxel Tools (sphère de 1000 m rendue sous Xvfb),
usine (`factory/`), `tools/check.sh`, pipeline sculta → gltfpack → `.glb`. Rien à refaire.

---

## J1 — Une planète, le vol, le banc d'essai

**Objectif** : voler autour de Terra de 8 km jusqu'à 50 m, sans trou ni saut de LOD. Banc d'essai plat opérationnel.

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J1-01 | Contrats : clés `VoxelLodTerrain` ajoutées à `Cfg.Lod`, InputMap construite depuis `Cfg.Keys`, `Ids`, types de vol, signaux joueur, InputMap | contrat | `src/core/cfg.gd`, `ids.gd`, `events.gd`, `types/*.gd`, `project.godot` | — |
| J1-02 | MathSim (V-01) | code | `src/sim/math_sim.gd` | J1-01 |
| J1-03 | ShipInput : actions, fronts, manche virtuel (V-03, S2 § 1) | code | `src/core/ship_input.gd` | J1-01 |
| J1-04 | ReliefRawSim : FastNoiseLite, fBm, crêtes, stats biomes (S1-01, S1 § 3) | code | `src/sim/relief_raw_sim.gd` | J1-01 |
| J1-05 | FlightSim : paramètres, densité de l'air, vitesse max (V-04) | code | `src/sim/flight_sim.gd` | J1-02 |
| J1-06 | FlightSim : boost, rotation, posé (V-05) | code | `src/sim/flight_sim.gd` | J1-05 → |
| J1-07 | FlightSim : translation, freinage intelligent, deux physiques (V-06) | code | `src/sim/flight_sim.gd` | J1-06 → |
| J1-08 | Assets : liste des modèles, préchargement (S5 § 1.1) | code | `src/core/assets.gd` | J1-01 |
| J1-09 | PlanetGenerator : `VoxelGeneratorGraph` en code = SDF sphère + relief de J1-04 ; test de concordance | code | `src/world/planet_generator.gd` | J1-04 |
| J1-10 | Planet : `VoxelLodTerrain` (Transvoxel, `lod_count`, `lod_distance`, collisions), océan provisoire | code | `src/world/planet.gd` | J1-09 |
| J1-11 | Shader du terrain v1 : biome par hauteur/pente/latitude, palette en uniforms (S1 § 4, 9.3 points 1, 7, 8) | shader | `src/world/shaders/terrain.gdshader`, `src/world/planet_materials.gd` | J1-01 |
| J1-12 | WorldEnvironment, soleil fixe, étoiles (S1 § 1, 11.2) | code | `src/world/world_env.gd`, `sun.gd`, `stars.gd` | J1-01 |
| J1-13 | ChaseCamera (V-14, S2 § 10) | code | `src/entities/chase_camera.gd` | J1-02 |
| J1-14 | Player : RigidBody3D, `custom_integrator`, `place_at`, `step` vol seul (V-12 partiel) | code | `src/entities/player.gd` | J1-07 |
| J1-15 | Modèle du vaisseau, volume (S5-T02), nez vers −Z | asset | `assets/sculta/player_ship.sculta` | — |
| J1-16 | Banc d'essai : Terrain3D 2 km × 2 km (relief en code), piste, vaisseau, caméra, gravité uniforme | integration | `src/testbed/testbed.gd`, `testbed.tscn` | J1-14 |
| J1-17 | Intégration : `main.gd`, `universe.gd` (planète A), apparition en l'air, commandes `teleport`, `terrain_ready`, `stats` | integration | `src/main.gd`, `src/world/universe.gd`, `src/debug/debug_commands.gd` | J1-10, J1-12, J1-13, J1-14 |
| J1-18 | Scénarios : `j1_space_8km`, `j1_approach`, `j1_low_50m`, `testbed_fly` | integration | `scenarios/*.json` | J1-17 |

✅ Sortie :
- `tools/check.sh` vert. Stats de biomes de A (20 000 points) : fonds 38 %, herbe 32 %, roche 13 %, neige 9 %, sable 8 % (±5 points).
- Concordance générateur / relief pur : écart ≤ 0,5 m sur 200 directions.
- Scénario 8 km → 50 m : `terrain_ready` vrai en ≤ 10 s simulées à chaque palier, captures sans trou.
- Vol à 350 m/s dans le banc d'essai : position du vaisseau interpolée (aucun saut > 1 image).

**Test humain** : sensation de la souris, lisibilité du relief, aucun tremblement du décor à pleine vitesse.

---

## J2 — Gravité, atterrissage, assistance, ATH minimal

**Leçon** : sans gravité, voler droit fait quitter la planète en 10 s. Ce jalon passe avant l'océan et le ciel.

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J2-01 | Contrats : vérifier `Cfg` (Gravity, Air, Landing, Death, Ship.Gear, Hud, Messages), `ContactResult`, `HudData`, signaux | contrat | `src/core/*` | — |
| J2-02 | GravitySim + `FlightEnv` (V-07, S2 § 4) | code | `src/sim/gravity_sim.gd` | J2-01 |
| J2-03 | LandingSim : posé, rebond, crash, eau (V-09). Entrées : hauteur et normale du sol fournies par l'appelant | code | `src/sim/landing_sim.gd` | J2-01 |
| J2-04 | MessageQueue + nœud Messages (S4-09) | code | `src/ui/message_queue.gd`, `src/ui/messages.gd` | J2-01 |
| J2-05 | Formatteurs de l'ATH (S4-07) | code | `src/ui/hud_format.gd` | J2-01 |
| J2-06 | Thème holographique + shader de panneau (S4-19, S4 § 6.5) | shader | `src/ui/hud_theme.gd`, `src/ui/shaders/holo_panel.gdshader` | J2-01 |
| J2-07 | ATH : 4 panneaux, libellé + valeur par ligne, 15 Hz (S4-20) | code | `src/ui/hud.gd` | J2-05, J2-06 |
| J2-08 | AssistSim : avant-pas, demande de freinage (V-10) | code | `src/sim/assist_sim.gd` | J2-02 |
| J2-09 | AssistSim : après-pas, garde au sol, horizon, limiteur (V-11) | code | `src/sim/assist_sim.gd` | J2-08 →, J2-03 |
| J2-10 | Jambes de train (S5-T04), puis animation LandingGear (V-16) | asset + code | `assets/sculta/player_gear_*.sculta`, `src/entities/landing_gear.gd` | J1-15 |
| J2-11 | Player.step complet + signaux (V-13) | code | `src/entities/player.gd` | J2-09, J2-03 |
| J2-12 | Messages du vaisseau (V-24) | integration | `src/game_messages.gd` | J2-04 |
| J2-13 | Intégration : mort, caméra figée 3 s, réapparition, G et V lus avant le vidage, ATH rempli | integration | `src/main.gd`, `src/debug/debug_commands.gd` | J2-07, J2-11, J2-12 |
| J2-14 | Scénarios : `j2_land_soft`, `j2_crash_60`, `j2_water`, `j2_takeoff_z`, `testbed_land` | integration | `scenarios/*.json` | J2-13 |

✅ Sortie : posé à < 6 m/s et < 25° → `player_landed` ; crash > 10 m/s → `player_alive` faux ; eau à grande vitesse → mort ;
décollage avec Z : aucun dégât en 5 s ; l'ATH affiche vitesse, altitude, V/S, train, coque (capture lue par le pilote).

**Test humain** : décollage, atterrissage, vol stationnaire, rase-mottes à 80 m/s, crash volontaire, contact avec l'eau.

---

## J3 — Mers, ciel, atmosphère, matériaux

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J3-01 | Contrats : vérifier `Cfg` (Atmosphere, Sun, Clouds, Reentry, palettes de `PLANETS`), stubs | contrat | `src/core/*` | — |
| J3-02 | SunPathSim + SkySim (S1-03) | code | `src/sim/sun_path_sim.gd`, `sky_sim.gd` | J3-01 |
| J3-03 | Soleil : trajectoire, couleur, jour/nuit (S1-08) | code | `src/world/sun.gd` | J3-02 |
| J3-04 | Atmosphère Rayleigh + Mie, fonction partagée (S1-05, S1 § 12) | shader | `src/world/atmosphere.gd`, `src/world/shaders/atmosphere.gdshader`, `atmosphere_common.gdshaderinc` | J3-01 |
| J3-05 | Océan : sphère r = 1000, profondeur par la texture de profondeur, écume, Fresnel (S1-20) | shader | `src/world/shaders/ocean.gdshader`, `src/world/planet.gd` | J3-01 |
| J3-06 | Nuages (S1-06) | shader | `src/world/clouds.gd`, `src/world/shaders/clouds.gdshader` | J3-01 |
| J3-07 | Perspective aérienne terrain + océan (ticket NEUF, spec écrite par le pilote) | shader | `terrain.gdshader`, `ocean.gdshader` | J3-04, J3-05 |
| J3-08 | Material Maker : roche, herbe, neige, sable, métal → PNG 1024², raccordables | asset | `assets/materials/*.png`, `assets/materials/src/*.ptex` | — |
| J3-09 | Shader du terrain : détail triplanaire avec J3-08, fondus par distance (S1-21) | shader | `src/world/shaders/terrain.gdshader` | J3-08, J1-11 |
| J3-10 | ReentrySim (V-19) | code | `src/sim/reentry_sim.gd` | J3-01 |
| J3-11 | Plasma de coque (V-18) | shader | `src/fx/hull_plasma.gd`, `src/fx/shaders/hull_plasma.gdshader` | J3-01 |
| J3-12 | Intégration rentrée : lueur, tremblement, alertes, jauge CHALEUR (V-20) | integration | `src/atmos_entry.gd` | J3-10, J3-11 |
| J3-13 | Scénarios : `j3_sunset`, `j3_space_halo`, `j3_dive_1400`, `j3_graze_1000`, `j3_sea_2m` | integration | `scenarios/*.json` | J3-12 |

✅ Sortie : halo visible depuis 8 km ; ciel bleu continu en entrant ; coucher de soleil orangé (phase 0,25) ; écume et reflets ;
entrée rasante à 1000 m/s, −10° : survie ; piqué à 1400 m/s, −30° : alerte « COQUE EN FUSION » puis `player_alive` faux.
Si l'export Material Maker en ligne de commande échoue : l'humain exporte, entrée dans `DECISIONS.md`.

**Test humain** : entrée de jour, coucher de soleil, vue de l'espace, entrée trop rapide.

---

## J4 — Système complet, bases, vaisseau détaillé

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J4-01 | Contrats : vérifier `Cfg` (Base, EnemyBase, Ship.Engines, Ship.WingPods), `BaseSiteData`, stubs | contrat | `src/core/*` | — |
| J4-02 | BaseSiteSim : recherche du site (S1-10) | code | `src/sim/base_site_sim.gd` | J4-01 |
| J4-03 | ReliefSim : aplanissement autour du site (S1-09) | code | `src/sim/relief_sim.gd` | J4-02 |
| J4-04 | PlanetGenerator : aplanissement dans le graphe (distance de corde), concordance ≤ 0,5 m | code | `src/world/planet_generator.gd` | J4-03 |
| J4-05 | Modèles : QG, pad, hangar (S5-T07) | asset | `assets/sculta/hq_player.sculta`, `pad`, `hangar` | — |
| J4-06 | Modèle : QG ennemi (S5-T08) | asset | `assets/sculta/hq_enemy.sculta` | — |
| J4-07 | Structure + Base (S4-13) | code | `src/entities/structure.gd`, `src/entities/base.gd` | J4-02 |
| J4-08 | Marqueurs : `edge_placement` + pool (S4-10, S4-21) | code | `src/ui/marker_math.gd`, `src/ui/markers.gd` | J2-05 |
| J4-09 | Nacelle (S5-T05), puis fenêtres d'aile (S5-T06) | asset | `assets/sculta/player_wing_pod.sculta`, `player_ship.sculta` | J1-15 → |
| J4-10 | Flammes des réacteurs (V-15) | shader | `src/entities/engine_fx.gd`, `src/fx/shaders/thruster.gdshader` | J4-01 |
| J4-11 | Nacelles orientables (V-17) | code | `src/entities/wing_pods.gd` | J4-10, J4-09 |
| J4-12 | Intégration : `bases.gd`, réapparition sur le pad, planètes B et C, crédit Kite à l'écran | integration | `src/bases.gd`, `src/main.gd`, `src/world/universe.gd` | J4-04, J4-07 |

✅ Sortie : les 3 planètes sont visibles et posables ; réapparition sur le pad après un crash ; nacelles à π/2 en stationnaire,
à 0 en croisière ; crédit « Vaisseau d'après le S-32 Kite de madashstudio (CC BY 4.0) » visible en bas.

**Test humain** : voyage entre les trois planètes, posé sur la base, réapparition.

---

## J5 — Minage, marché, chantier

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J5-01 | Contrats : types économie, signaux, stubs (Cfg Resources, Mining, Upgrades, Shield déjà là) | contrat | `src/core/*` | — |
| J5-02 | EconomySim (S4-01) | code | `src/sim/economy_sim.gd` | J5-01 |
| J5-03 | MiningSim (S4-02) | code | `src/sim/mining_sim.gd` | J5-01 |
| J5-04 | Modèles des gisements (S5-T09) | asset | `assets/sculta/deposit_*.sculta` | — |
| J5-05 | Vue de gisement, cœur de plasma pulsant (S4-14) | code | `src/entities/deposit.gd` | J5-04 |
| J5-06 | Menu de base : socle, Marché, Chantier (S4-23) | code | `src/ui/base_menu/market.gd`, `shipyard.gd` | J5-02 |
| J5-07 | Rayon extracteur (S4-17) | shader | `src/fx/extractor_beam.gd`, `src/fx/shaders/extractor.gdshader` | J5-01 |
| J5-08 | Intégration `gameplay.gd` (S4-28) : minage posé ou stationnaire ≤ 50 m et ≤ 8 m/s | integration | `src/gameplay.gd`, `src/main.gd` | J5-03, J5-05, J5-06 |

✅ Sortie : scénario « gisement à 20 m, F maintenu » → la soute augmente ; vente → crédits ; achat → niveau +1 ; mort → soute vide.

**Test humain** : miner 10 unités, vendre, acheter une amélioration.

---

## J6 — Combat du joueur (Effekseer)

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J6-01 | Contrats : `Cfg.Fx` (nouveau : effets Effekseer choisis, échelles), `Hittable`, `Projectile`, `MissileVisual` | contrat | `src/core/*` | — |
| J6-02 | CombatSim : pool, collisions avec le relief (C-01) | code | `src/sim/combat_sim.gd` | J6-01 |
| J6-03 | CombatSim : bouclier, visée prédictive dans le repère du tireur (C-02) | code | `src/sim/combat_sim.gd` | J6-02 → |
| J6-04 | AimSim (C-03) | code | `src/sim/aim_sim.gd` | J6-01 |
| J6-05 | Traits de laser : MultiMesh 512, billboard axial (C-17) | shader | `src/fx/laser_bolts.gd`, `src/fx/shaders/laser.gdshader` | J6-02 |
| J6-06 | Pool Effekseer : impacts (64) et explosions (24) avec les effets d'exemple (C-18) | asset + code | `src/fx/effekseer_pool.gd`, `assets/effects/effekseer/` | J6-01 |
| J6-07 | Grosses explosions (12) + 4 `OmniLight3D` (C-19) | code | `src/fx/blasts.gd` | J6-06 |
| J6-08 | Butin : modèle (S5-T10) + entité (C-13) | asset + code | `assets/sculta/loot_container.sculta`, `src/entities/loot.gd` | J6-01 |
| J6-09 | Viseur flottant (V-22) + indicateurs d'interception (C-21) | code | `src/ui/floating_reticle.gd`, `src/ui/lead_indicator.gd` | J6-04 |
| J6-10 | Intégration `combat_system.gd` (I-01) + `aiming.gd` (I-05), aspiration du butin à 400 m | integration | `src/combat_system.gd`, `src/aiming.gd` | J6-03, J6-05, J6-07, J6-08 |

✅ Sortie : `CombatSim` avec 200 projectiles : un pas < 2 ms (test unitaire) ; tir sur le relief → impact au sol ; laser visible à 1 km
(capture) ; explosion Effekseer visible ; butin aspiré sous 400 m.

**Test humain** : tirer sur une cible, lisibilité des lasers de loin, explosion.

---

## J7 — Ennemis et économie ennemie (LimboAI)

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J7-01 | Contrats : vérifier `Cfg.Enemy` (`THREAT`, `.Fighter`, `.Harvester`), `ShipCommand`, `AiBody`, signaux menace/raid | contrat | `src/core/*` | — |
| J7-02 | AiFlightSim (C-06) | code | `src/sim/ai_flight_sim.gd` | J7-01 |
| J7-03 | EnemyEconomySim (C-09) | code | `src/sim/enemy_economy_sim.gd` | J7-01 |
| J7-04 | FighterAiSim : prédicats et points de visée des passes (C-07, partie pure) | code | `src/sim/fighter_ai_sim.gd` | J7-02 |
| J7-05 | HarvesterAiSim : réservation, approche à 30 m, freinage (C-08, partie pure) | code | `src/sim/harvester_ai_sim.gd` | J7-01 |
| J7-06 | Modèles chasseur et récolteur (S5-T11) | asset | `assets/sculta/enemy_fighter.sculta`, `enemy_harvester` | — |
| J7-07 | Audio procédural (S4-12) | code | `src/audio/sfx.gd`, `src/audio/synth_voices.gd` | J7-01 |
| J7-08 | Tâches LimboAI communes : `bt_steer_to`, `bt_fire_if_aligned`, `bt_has_target` | code | `src/ai/tasks/*.gd` | J7-02 |
| J7-09 | LimboHSM du chasseur + arbre « passe de mitraillage » (C-07, états) | code | `src/ai/fighter_hsm.gd`, `src/ai/trees/fighter_attack_tree.gd` | J7-04, J7-08 |
| J7-10 | LimboHSM du récolteur + arbre de minage (C-08, états) | code | `src/ai/harvester_hsm.gd`, `src/ai/trees/harvester_mine_tree.gd` | J7-05, J7-08 |
| J7-11 | Vaisseau ennemi : types, butin (C-25) | code | `src/entities/enemy_ship.gd` | J7-09, J7-10 |
| J7-12 | Intégration `enemies.gd` (I-02), `warfare.gd`, `game_audio.gd`, menace dans l'ATH | integration | `src/enemies.gd`, `src/warfare.gd`, `src/game_audio.gd` | J7-11, J7-03, J7-07 |

✅ Sortie : en 300 s simulées, un récolteur escorté mine et livre (`threat` passe de 1 à 2 avec 400 livrés) ; abattre un récolteur
fait tomber sa cargaison ; lasers ennemis verts, joueur rouges.

**Test humain** : intercepter un récolteur sous escorte.

---

## J8 — Tourelles et raids

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J8-01 | Contrats : vérifier `Cfg.Turret`, `Cfg.Enemy` (raids), stubs | contrat | `src/core/*` | — |
| J8-02 | TurretAiSim : acquisition, visée prédictive, ligne de vue sur le relief (C-12) | code | `src/sim/turret_ai_sim.gd` | J8-01 |
| J8-03 | RaidSim (C-10) | code | `src/sim/raid_sim.gd` | J8-01 |
| J8-04 | Modèles tourelle joueur (S5-T12), puis ennemie (S5-T13) | asset | `assets/sculta/turret_*.sculta` | — |
| J8-05 | LimboHSM de la tourelle (veille, acquisition, poursuite, tir) | code | `src/ai/turret_hsm.gd` | J8-02 |
| J8-06 | Entité tourelle (C-14) | code | `src/entities/turret.gd` | J8-05, J8-04 |
| J8-07 | Intégration `turrets.gd` (I-04), raids dans `enemies.gd` : tourelles d'abord, puis le QG | integration | `src/turrets.gd`, `src/enemies.gd` | J8-06, J8-03 |

✅ Sortie : 8 tourelles sur Kharon, 2 sur Terra ; scénario « approche de Kharon sans amélioration » → mort en < 60 s ;
`start_raid(3)` à menace 2 → les raiders visent une tourelle en premier.

**Test humain** : survivre à un raid de menace 2.

---

## J9 — Gestion de la base (navigation)

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J9-01 | Contrats : `Cfg.Nav` (nouveau : navmesh, drones), `DefenseState`, `BaseShieldState` | contrat | `src/core/*` | — |
| J9-02 | BaseDefenseSim : prix, achats, multiplicateurs (S4-03) | code | `src/sim/base_defense_sim.gd` | J9-01 |
| J9-03 | BaseDefenseSim : réparation, dôme, drones (S4-04) | code | `src/sim/base_defense_sim.gd` | J9-02 → |
| J9-04 | Menu : Défenses et Économie (S4-24), puis État (S4-25), puis assemblage (S4-26) | code | `src/ui/base_menu/*.gd` | J9-03 |
| J9-05 | Modèles : batterie, missile, générateur (S5-T14) | asset | `assets/sculta/missile*.sculta`, `shield_generator` | — |
| J9-06 | Modèles : radar, raffinerie, drone (S5-T15) | asset | `assets/sculta/radar_*.sculta`, `refinery`, `repair_drone` | — |
| J9-07 | Dôme : Fresnel + ondulations d'impact (S4-16) | shader | `src/fx/shield_dome.gd`, `src/fx/shaders/shield.gdshader` | J9-01 |
| J9-08 | MissileSim (C-05), puis batterie sol-air (C-16) | code | `src/sim/missile_sim.gd`, `src/entities/missile_battery.gd` | J9-01 |
| J9-09 | Navmesh du plateau : `NavigationRegion3D`, cuisson au runtime, bâtiments en obstacles | code | `src/world/base_navigation.gd` | J9-01 |
| J9-10 | Drone de réparation : `NavigationAgent3D`, hauteur de vol fixe (S4-15) | code | `src/entities/repair_drone.gd` | J9-09 |
| J9-11 | Intégration `base_manager.gd`, `base_buildings.gd` (S4-30) | integration | `src/base_manager.gd`, `src/base_buildings.gd` | J9-04, J9-07, J9-08, J9-10 |

✅ Sortie : `start_raid(6)` à menace 4 contre une base équipée → QG debout après 180 s ; QG détruit → services hors ligne ;
réparation → services rétablis ; le dôme ne protège que si son générateur est debout ; aucun drone ne traverse un bâtiment.

**Test humain** : survivre à un raid de menace 4 avec des défenses.

---

## J10 — Finition de la boucle

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J10-01 | SaveGame : `user://save.json`, version 1, validation stricte, niveaux bornés (S4-06) | code | `src/core/save_game.gd` | — |
| J10-02 | Pause (S4-27) : Échap ou perte du focus, crédit affiché | code | `src/ui/pause.gd` | — |
| J10-03 | Victoire : formats et écran (S4-11) | code | `src/ui/victory.gd`, `src/ui/victory_format.gd` | — |
| J10-04 | Intégration : sauvegarde toutes les 15 s et aux achats, briefing en 3 messages, nouvelle partie | integration | `src/base_manager.gd`, `src/main.gd` | J10-01..03 |

Équilibrage : seulement dans `Cfg` (ticket `contrat`). ✅ Sortie : quitter et relancer → crédits et améliorations identiques ;
`damage_enemy_hq(99999)` → écran de victoire après 3 s. **Test humain** : partie de 30 minutes, quitter, relancer.

---

## J11 — L'espace

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J11-01 | Contrats : vérifier `Cfg` (Asteroids, PlayerMissiles, Enemy.Convoy, Minimap, Scanner), stubs | contrat | `src/core/*` | — |
| J11-02 | AsteroidsSim : génération (S1-04), puis minage (S4-05, foreuse : DIVISER) | code | `src/sim/asteroids_sim.gd` | J11-01 |
| J11-03 | Champ d'astéroïdes : 4 `MultiMeshInstance3D` (S1-15) | code | `src/world/asteroid_field.gd` | J11-02 |
| J11-04 | LockOnSim (C-04) | code | `src/sim/lock_on_sim.gd` | J11-01 |
| J11-05 | Lance-missiles du joueur (C-15) + pylônes (C-23) | code | `src/entities/player_missiles.gd`, `src/missile_pylons.gd` | J11-04, J9-08 |
| J11-06 | Traînées de missiles (C-20) | shader | `src/fx/missile_trails.gd`, `src/fx/shaders/missile_trail.gdshader` | J11-01 |
| J11-07 | Minicarte : projection (S4-08) puis dessin (S4-22) | code | `src/ui/minimap_project.gd`, `src/ui/minimap.gd` | J11-01 |
| J11-08 | Scanner 3D : `SubViewport` (S4-18) + réticule de verrouillage (C-22) | code | `src/ui/scanner_3d.gd`, `src/ui/scanner_math.gd`, `src/ui/lock_reticle.gd` | J11-01 |
| J11-09 | ConvoyAiSim (C-11) + LimboHSM du convoi | code | `src/sim/convoy_ai_sim.gd`, `src/ai/convoy_hsm.gd` | J7-02 |
| J11-10 | Astéroïdes cibles (C-24) | code | `src/asteroid_targets.gd` | J11-02 |
| J11-11 | Intégration : `extras.gd`, `extraction.gd`, `scanner_feed.gd`, `convoys.gd` (I-03, I-07, S4-29, S4-31, S4-32) | integration | ces 4 fichiers | J11-03..10 |

✅ Sortie : fronde autour de Terra → déviation > 20° ; miner un astéroïde ; convoi abattu → butin ; scanner lisible (capture).
**Test humain** : fronde, minage d'astéroïde, abattre un convoi.

---

## J12 — Décor lointain et géante gazeuse

| ID | Titre (spec) | Type | Fichiers | Dép. |
|---|---|---|---|---|
| J12-01 | Contrats : vérifier `Cfg` (DeepSky, GasGiant), stubs | contrat | `src/core/*` | — |
| J12-02 | Ciel lointain : nébuleuse, trou noir, vide d'étoiles (S1-13) en `shader_type sky` | shader | `src/world/shaders/deep_sky.gdshader`, `src/world/deep_sky.gd` | J12-01 |
| J12-03 | GasGiantSim : gravité, densité, pression (V-08) | code | `src/sim/gas_giant_sim.gd` | J12-01 |
| J12-04 | Rendu de la géante : corps + brume (S1-14) | shader | `src/world/gas_giant.gd`, `src/world/shaders/gas_giant*.gdshader` | J12-01 |
| J12-05 | Intégration `gas_giant_zone.gd` (V-21) : alertes, dégâts par paquets de 0,25 s, voile, éclairs | integration | `src/gas_giant_zone.gd` | J12-03, J12-04 |

✅ Sortie : trou noir et nébuleuse visibles (capture `look_dir`) ; `goto_gas_giant(-1200)` → pression qui monte progressivement.

---

## J13 — Polissage et performance

Effets de caméra (élan au turbo et au freinage), retour visuel de l'ATH (recul, alerte coque), réglage de la rentrée en jeu,
densité du scanner dans la ceinture, passe de performance sur vrai GPU (`06-verification.md` § 6) : `lod_distance`,
`mesh_block_size`, ombres, draw calls. Chaque réglage = ticket `contrat` (Cfg) + mesure avant/après.

## J14 — Contenu à venir

Cargo de convoi dédié (S5-T17), nouveaux ennemis (S5-T18), modules visibles du vaisseau (S5-T19), unités au sol
(navigation du J9). Toute idée de l'humain suit le cycle : spec chiffrée → contrats → tickets → intégration → test humain.
