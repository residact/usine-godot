# 03 — Architecture Godot

Chemins : tous relatifs à `game/` (= `res://`). Exemple : `src/sim/flight_sim.gd` = `res://src/sim/flight_sim.gd`.

---

## 1. Couches

```
src/core/      CONTRATS et socle : cfg.gd (Cfg), events.gd (Events), ids.gd (Ids), types/ (données partagées),
               ship_input.gd, assets.gd, save_game.gd
src/sim/       LOGIQUE PURE : RefCounted, aucun Node. Relief, vol, gravité, combat, règles d'IA, économie…
src/world/     Nœuds du monde : planètes (Voxel Tools), océan, atmosphère, nuages, ciel, soleil, géante, astéroïdes
src/entities/  Nœuds d'objets du jeu : joueur (RigidBody3D), caméra, ennemis, tourelles, gisements, butin, base
src/ai/        LimboAI : machines à états LimboHSM, arbres BehaviorTree construits en code, tâches BTAction/BTCondition
src/fx/        Effets : traits de laser (MultiMesh), Effekseer, plasma de coque, dôme, rayon extracteur
src/ui/        Control : ATH, menus, marqueurs, minicarte, scanner, messages, pause, victoire
src/audio/     Synthèse procédurale (AudioStreamGenerator)
src/debug/     DebugHook (autoload, déjà écrit) et commandes de debug
src/testbed/   Banc d'essai plat (Terrain3D) : vol, atterrissage, IA, effets hors planète
src/*.gd       Racine : modules d'INTÉGRATION (relient les systèmes). main.gd + main.tscn
tests/unit/    GUT, sim pure     tests/integration/  GUT, nœuds et scènes
scenarios/     Scénarios JSON joués par DebugHook (captures)
assets/        models/ (.glb), materials/ (PNG Material Maker), effects/effekseer/, textures/
addons/        Tiers. INTERDIT aux agents
```

### 1.1 Dépendances autorisées

| Couche | Peut utiliser |
|---|---|
| `core/` | `core/` seulement |
| `sim/` | `core/` (Cfg, Ids, types), `sim/`. Rien d'autre |
| `world/`, `entities/`, `fx/`, `ui/`, `audio/`, `ai/` | `core/`, `sim/`, et leur propre couche. `ai/` peut utiliser `entities/` |
| Racine `src/*.gd` (intégration) | Tout |
| `main.gd` | Seulement les modules d'intégration et `core/` |

Une couche basse n'appelle jamais une couche haute. Elle émet un signal (`Events`) ou expose une méthode.

### 1.2 Modules d'intégration (racine `src/`)

`main.gd` reste ≤ 300 lignes. Chaque domaine a un module d'intégration avec une interface uniforme.

| Module | Rôle | Interface |
|---|---|---|
| `universe.gd` (dans `src/world/`) | Soleil, étoiles, ciel lointain, 3 planètes, atmosphères, nuages, géante, astéroïdes | `step(dt)`, `update_view(cam_pos, time)`, `ready_count()` |
| `gameplay.gd` | Gisements, minage, soute, menu de base, améliorations, soute vidée à la mort | `step(dt)`, `update_view(dt)`, `fill_hud(d)`, `menu_open()` |
| `warfare.gd` | Combat (`combat_system.gd`), ennemis (`enemies.gd`), convois, tourelles, base (`base_manager.gd`) | `step(dt)`, `update_view(dt)`, `markers(out)`, `fill_hud(d)` |
| `extras.gd` | Missiles du joueur, minicarte, scanner, astéroïdes et extracteur, rentrée, géante, victoire | `step(dt)`, `update_view(dt)`, `fill_hud(d)` |
| `bases.gd` | Construit les deux bases et les cibles de marqueurs | `build(parent)` |
| `game_messages.gd`, `game_audio.gd` | Messages du vaisseau ; pont audio ↔ signaux | `bind(...)` |
| `debug/debug_commands.gd` | Enregistre les commandes de `DebugHook` | `register_all(main)` |

Quand `main.gd` approche 300 lignes : nouveau module d'intégration. Jamais gonfler `main.gd`.

---

## 2. Arbre de scène de `res://src/main.tscn`

`main.tscn` contient seulement la racine `Main` (script `main.gd`). Tout le reste est construit en code dans `main.gd` (`_ready`).

```
Main (Node3D, main.gd)
├─ WorldEnv (WorldEnvironment : Environment ACES, Sky avec shader_type sky = ciel lointain)
├─ SunLight (DirectionalLight3D, world/sun.gd)
├─ Universe (Node3D, world/universe.gd)
│  ├─ Stars (MeshInstance3D points, suit la caméra)
│  ├─ Planet_A / Planet_B / Planet_C (Node3D, world/planet.gd, position lue dans Cfg.Planet.PLANETS[i])
│  │  ├─ Terrain (VoxelLodTerrain : generator = VoxelGeneratorGraph, mesher = VoxelMesherTransvoxel)
│  │  ├─ Ocean (MeshInstance3D sphère r = 1000, ocean.gdshader)
│  │  ├─ Atmosphere (MeshInstance3D sphère r = 1600, atmosphere.gdshader)
│  │  └─ Clouds (MeshInstance3D, clouds.gdshader)
│  ├─ GasGiant (Node3D, world/gas_giant.gd : corps + brume)
│  └─ Asteroids (Node3D, world/asteroid_field.gd : 4 MultiMeshInstance3D)
├─ Bases (Node3D) → PlayerBase, EnemyBase (entities/base.gd, StaticBody3D des bâtiments)
├─ Player (RigidBody3D, entities/player.gd, custom_integrator = true)
│  ├─ Model (.glb instancié), LandingGear, WingPods, EngineFx, HullPlasma
│  ├─ CollisionShape3D (coque)
│  └─ VoxelViewer (charge le terrain et ses collisions autour du joueur)
├─ ChaseCamera (Camera3D, entities/chase_camera.gd, physics_interpolation_mode = OFF)
├─ Gameplay (Node, gameplay.gd) · Warfare (Node, warfare.gd) · Extras (Node, extras.gd)
├─ Fx (Node3D) → LaserBolts (MultiMeshInstance3D), EffekseerPool, MissileTrails, ExtractorBeam, ShieldDome
├─ Audio (Node, game_audio.gd) → AudioStreamPlayer (AudioStreamGenerator)
└─ Ui (CanvasLayer, layer 10)
   ├─ Hud, Markers, Messages, Minimap, Scanner (SubViewportContainer + SubViewport), Credit
   └─ BaseMenu (layer au-dessus de Hud), Pause, Victory
```

Règles : un nœud est créé par son module d'intégration. Les noms ci-dessus sont les noms exacts des nœuds.

---

## 3. Autoloads

| Nom | Script | Rôle |
|---|---|---|
| `Events` | `res://src/core/events.gd` | Bus de signaux typés (§ 5). Aucune logique, aucun état |
| `DebugHook` | `res://src/debug/debug_hook.gd` | Joue un scénario JSON, captures, `register_command(nom, callable)`. Déjà écrit |

Aucun autre autoload. `Cfg` et `Ids` sont des `class_name` (constantes statiques), pas des autoloads.

---

## 4. Flux d'une frame

### 4.1 Pas physique (`Main._physics_process(delta)`, 60 Hz)

Seul `main.gd` a un `_physics_process`. Les autres modules exposent `step(dt)` et désactivent leur propre traitement.
`_integrate_forces` du joueur est la seule exception (§ 4.3). Ordre exact :

1. **Lire les fronts montants AVANT tout le reste** : `gear`, `flight_assist`, `base_menu`, `pause`, `minimap`.
   Piège réel : lus après le vidage des entrées, ils étaient perdus (la touche G n'a jamais marché).
2. Lire les commandes continues : `ShipInput.poll(dt)` (clavier, manche virtuel de la souris).
3. Pause : `get_tree().paused = true` (Jolt et les nœuds du monde s'arrêtent) puis retour immédiat.
   `Main`, `Ui` et `DebugHook` sont en `PROCESS_MODE_ALWAYS` ; tout le reste en `PROCESS_MODE_PAUSABLE`.
   Perte du focus de la fenêtre (`NOTIFICATION_APPLICATION_FOCUS_OUT`) = pause, sauf si `DebugHook.is_active()`.
4. Avancer le temps du monde. Joueur mort : compte à rebours, puis réapparition sur le pad (`Events.player_spawned`).
5. Bascules (train, assistance), puis `gameplay.step(dt)`. Menu ouvert : commandes de pilotage à zéro.
6. **Joueur** : `player.step(dt)` = relire la position Jolt → pré-assistance → vol → post-assistance → contact sol/eau → dégâts.
   La vitesse calculée est appliquée par `_integrate_forces` au pas Jolt qui suit.
7. `warfare.step(dt)` : IA (LimboHSM en mode MANUAL, `hsm.update(dt)`), tirs, projectiles, dégâts, menace, raids, tourelles, base.
8. `extras.step(dt)` : missiles du joueur, astéroïdes, minicarte.
9. `universe.step(dt)` : cycle du soleil.

### 4.2 Image (`Main._process(delta)`, fréquence de l'écran)

1. Pas d'interpolation maison : Godot interpole les nœuds bougés au pas physique.
   La caméra lit `player.get_global_transform_interpolated()`.
2. Retour visuel de la caméra (vitesse, turbo, freinage), puis `chase_camera.update_view(delta)`.
3. `universe.update_view(cam_pos, time)` : uniforms des shaders, luminosité du ciel, opacité des étoiles et du ciel lointain.
4. Marqueurs : collecte, projection (`Camera3D.unproject_position`, `is_position_behind`), pool de nœuds.
5. Train, flammes, nacelles (pilotées par la demande calculée par la sim), audio.
6. `gameplay.update_view`, `warfare.update_view`, `extras.update_view` (rentrée et géante ajoutent un tremblement de caméra
   en DÉCALAGE remis à zéro chaque image).
7. Scanner : sa `SubViewport` se rend seule.
8. ATH : remplir un seul `HudData` (`fill_hud` de chaque module), puis écrire les `Label` au plus 15 fois/s, seulement si la valeur change.

### 4.3 Joueur et Jolt (contrat)

- `ShipState` (sim) porte la position, la vitesse, l'orientation. `player.step(dt)` commence par copier la position du corps Jolt.
- La sim calcule vitesse et orientation. Le contact sol/eau est calculé par la SIM (`LandingSim`, relief pur) : c'est l'autorité.
- `_integrate_forces(state)` : `state.linear_velocity = ship_state.velocity` ; `state.angular_velocity = Vector3.ZERO` ;
  `state.transform.basis = Basis(ship_state.quaternion)`. Jolt intègre la position et gère les contacts avec les bâtiments
  (`StaticBody3D`), les astéroïdes et le maillage du terrain (filet de sécurité).
- Téléportation : drapeau lu dans `_integrate_forces` (`state.transform = …`), puis `reset_physics_interpolation()`.
- Ennemis, missiles, projectiles : PAS de corps Jolt. Ils sont simulés par la sim (sphères, relief pur). Nœuds `Node3D` déplacés au pas.

---

## 5. Bus d'événements (`Events`, signaux typés)

| Signal (Godot) | Paramètres | Ex-clé | Émis par | Écouté par |
|---|---|---|---|---|
| `player_spawned` | `position: Vector3` | `player:spawned` | main | caméra, messages, briefing |
| `player_destroyed` | `cause: Ids.DamageCause` | `player:destroyed` | joueur | messages, explosion, missiles, gameplay, audio |
| `player_landed` | `planet: Ids.Planet, on_pad: bool` | `player:landed` | joueur | messages, gameplay |
| `player_took_off` | `planet: Ids.Planet` | `player:tookOff` | joueur | gameplay |
| `player_damaged` | `amount: float, hp: float, cause: Ids.DamageCause` | `player:damaged` | joueur | messages, audio, ATH |
| `entity_destroyed` | `id: int, team: Ids.Team, position: Vector3` | `entity:destroyed` | entités | combat (butin), stats, victoire |
| `cargo_changed` | `cargo: Cargo` | `cargo:changed` | économie | sauvegarde |
| `credits_changed` | `credits: float` | `credits:changed` | économie | sauvegarde |
| `upgrade_bought` | `key: Ids.Upgrade, level: int` | `upgrade:bought` | menu | vaisseau, base, sauvegarde |
| `defense_bought` | `key: Ids.Defense, level: int` | `defense:bought` | menu | base, sauvegarde |
| `base_repaired` | `hp: float, cost: float` | `base:repaired` | base | sauvegarde |
| `base_attacked` | `kind: Ids.Structure` | `base:attacked` | base | ATH, messages |
| `threat_changed` | `level: int` | `threat:changed` | économie ennemie | ATH, messages |
| `raid_warning` | `eta: float` | `raid:warning` | raids | messages, audio |
| `raid_started` | `size: int` | `raid:started` | raids | messages, audio |
| `message` | `text: String, kind: Ids.MessageKind, duration: float` | `message` | tous | file des messages |
| `missile_fired` | `target_id: int, ammo: int` | `missile:fired` | missiles du joueur | audio, réticule |
| `victory` | `time: float` | `victory` | warfare | écran de victoire |

`missile:locked` n'est pas recréé (jamais émis à l'origine). `duration` absente → `Cfg.Messages.DEFAULT_DURATION` (3 s).

---

## 6. Contrats

### 6.1 Fichiers réservés

**Réservés par l'usine** (liste `workspace.reserved` de `usine.yaml`, chemins depuis la racine du dépôt) : `usine.yaml`, `factory/`,
`tools/`, `tickets/`, `docs/`, `game/project.godot`, `game/addons/`, `game/src/core/cfg.gd`, `game/src/core/events.gd`,
`game/src/debug/debug_hook.gd`, `.gitignore`, `AGENTS.md`. Un ticket `code`, `shader` ou `asset` qui y touche est rejeté.
Un ticket `contrat` ou `integration` peut les toucher seulement s'ils sont listés dans ses fichiers.

**Réservés par convention** (pas par l'usine) : `game/src/core/ids.gd` et `game/src/core/types/`. Seuls les tickets `contrat`
les modifient. Le relecteur rejette un autre ticket qui y touche.

### 6.2 `src/core/ids.gd` (`class_name Ids`)

Enums : `Planet { A, B, C }`, `Team { PLAYER, ENEMY, NEUTRAL }`, `Ore { IRON, CRYSTAL, PLASMA }`,
`Upgrade { HULL, ENGINE, CARGO, WEAPON, SHIELD, DRILL }`, `Defense { TURRET, TURRET_LEVEL, MISSILE_BATTERY, BASE_SHIELD, RADAR, REPAIR_DRONES, REFINERY }`,
`DamageCause { CRASH, WATER, COMBAT, HEAT, PRESSURE }`, `ContactKind { NONE, LANDED, BOUNCE, DESTROYED, WATER, DROWNED }`,
`MessageKind { INFO, WARN, DANGER }`, `Structure { HQ, PAD, HANGAR, HQ_ENEMY, TURRET, MISSILE_BATTERY, SHIELD_GENERATOR, RADAR, REFINERY, DRONE_BAY }`,
`MarkerKind { BASE, ENEMY_BASE, PLANET, ENEMY }`. Fonction : `static func next_entity_id() -> int` (le joueur a l'id 1).

### 6.3 `src/core/types/` (un fichier = une classe `RefCounted` de données, champs typés, pas de logique)

| Classe | Champs (voir la spec citée) |
|---|---|
| `ShipControls` | thrust, strafe, lift, pitch, yaw, roll (float −1..1) ; boost, fire, missile, interact (bool) — S2 § 0.3 |
| `ShipState` | position, velocity (Vector3), quaternion, angular_velocity (local), boost_remaining, boost_depleted, gear_down, landed, flight_assist — S2 § 0.3 |
| `FlightParams` | les 19 champs de S2 § 0.3 |
| `FlightEnv` | ex `Environment` de S2 : planet (int, −1 = aucune), gravity, air_density, altitude (INF si aucune), gas_density |
| `PodDemand` | forward, up, roll, main |
| `ContactResult` | kind (Ids.ContactKind), damage (INF = mort), impact_speed |
| `Hittable`, `Projectile`, `ShipCommand`, `AiBody` | S3 § 0.3 |
| `Cargo`, `EconomyState`, `DefenseState`, `DepositState`, `ShipStats`, `BaseShieldState` | S4 § 0.3 |
| `HudData`, `HudMarker` | S4 § 6.2 ; S4 § 7.2 |
| `AsteroidState`, `BaseSiteData` | S1 § 17.1 ; S1 § 5 |

### 6.4 `src/core/cfg.gd` (`class_name Cfg`)

**Ce fichier EXISTE déjà** (écrit et compilé au J0). Il contient les valeurs des specs S1 à S5. Les docs s'alignent sur lui.
Une classe interne par bloc de la config d'origine, des `const` en `UPPER_SNAKE_CASE`.
Clé de spec `CONFIG.ship.maxSpeedSpace` → `Cfg.Ship.MAX_SPEED_SPACE` ; `CONFIG.ship.engines.flameMax` → `Cfg.Ship.Engines.FLAME_MAX`.

| Groupe | Classes internes réelles |
|---|---|
| Moteur | `Sim`, `Render`, `Lod` (clés du quadtree d'origine ; les réglages `VoxelLodTerrain` y sont ajoutés par J1-01), `Keys` |
| Monde | `Planet` (`PLANETS`), `Terrain`, `Gravity`, `Air`, `Atmosphere`, `Sun`, `Clouds`, `DeepSky`, `GasGiant`, `Asteroids` (`.Belt`, `.Field`, `.Mining`) |
| Vol | `Ship` (`.Engines`, `.WingPods`, `.Gear`, `.Laser`), `Landing`, `Reentry`, `Camera`, `Aim`, `Death` |
| Combat | `Combat`, `PlayerMissiles`, `Turret`, `Enemy` (`THREAT`, `.Harvester`, `.Fighter` (`.Laser`), `.Convoy`) |
| Économie | `Resources`, `Mining`, `Extractor`, `Upgrades`, `Shield`, `Base`, `EnemyBase`, `Defenses` (`.Turret`, `.TurretLevel`, `.MissileBattery`, `.BaseShield`, `.Radar`, `.RepairDrones`, `.Refinery`) |
| Interface | `Hud`, `Messages`, `Minimap`, `Scanner` |

Règles :
1. Les planètes restent un tableau constant `Cfg.Planet.PLANETS: Array[Dictionary]`, indexé par `Ids.Planet`
   (ex. `Cfg.Planet.PLANETS[Ids.Planet.B]`). Lire un champ avec un type explicite : `var g0: float = p["g0"]`.
2. Toute NOUVELLE liste par planète = `Packed*Array` indexé par `Ids.Planet`. Pas de nouveau `Dictionary`.
3. Pas de bloc `Nav`, `Fx`, `Voxel` ni `Threat` aujourd'hui. Un ticket `contrat` les ajoute s'il en a besoin
   (`Cfg.Nav`, `Cfg.Fx`), en recopiant les noms de clés dans le ticket.
4. Seul un ticket `contrat` modifie `cfg.gd`. Il n'enlève ni ne renomme une clé existante sans entrée dans `DECISIONS.md`.

---

## 7. Carte des modules (source → Godot)

Type : **R** = `RefCounted` pur (GUT unitaire) ; **N** = nœud (type indiqué) ; **I** = intégration ; **—** = supprimé.

### 7.1 core/ et sim/

| Source (Three.js) | Godot | Type |
|---|---|---|
| `core/loop` | — (ticks physiques + interpolation de Godot) | — |
| `core/input` | `src/core/ship_input.gd` `ShipInput` : `feed_event(e: InputEvent)`, `poll(dt) -> ShipControls`, `pressed(action) -> bool` | R |
| `core/events` | `src/core/events.gd` (autoload `Events`) | N Node |
| `core/assets`, `models` | `src/core/assets.gd` `Assets` : liste des modèles, préchargement, `instantiate_model(name) -> Node3D` | R |
| `core/ids`, `types`, `config` | `src/core/ids.gd`, `src/core/types/*.gd`, `src/core/cfg.gd` | R |
| `save` | `src/core/save_game.gd` `SaveGame` (chemin injectable, défaut `user://save.json`) | R |
| `sim/mathUtils` | `src/sim/math_sim.gd` `MathSim` | R |
| `sim/terrainRaw`, `terrain` | `src/sim/relief_raw_sim.gd` `ReliefRawSim`, `src/sim/relief_sim.gd` `ReliefSim` (FastNoiseLite) | R |
| `sim/quadtree` | — (Voxel Tools) | — |
| `sim/baseSite` | `src/sim/base_site_sim.gd` `BaseSiteSim` | R |
| `sim/sky`, `sunPath` | `src/sim/sky_sim.gd` `SkySim`, `src/sim/sun_path_sim.gd` `SunPathSim` | R |
| `sim/gravity` | `src/sim/gravity_sim.gd` `GravitySim` | R |
| `sim/flight`, `assist` | `src/sim/flight_sim.gd` `FlightSim`, `src/sim/assist_sim.gd` `AssistSim` | R |
| `sim/landing` | `src/sim/landing_sim.gd` `LandingSim` | R |
| `sim/reentry`, `gasGiant` | `src/sim/reentry_sim.gd` `ReentrySim`, `src/sim/gas_giant_sim.gd` `GasGiantSim` | R |
| `sim/combat`, `aim`, `lockOn`, `missile` | `src/sim/combat_sim.gd`, `aim_sim.gd`, `lock_on_sim.gd`, `missile_sim.gd` | R |
| `sim/aiFlight` | `src/sim/ai_flight_sim.gd` `AiFlightSim` | R |
| `sim/fighterAI`, `harvesterAI`, `convoyAI`, `turretAI` | `src/sim/fighter_ai_sim.gd`… : RÈGLES et calculs (prédicats, points de visée). Les états vont dans `src/ai/` | R |
| `sim/raid`, `enemyEconomy` | `src/sim/raid_sim.gd`, `src/sim/enemy_economy_sim.gd` | R |
| `sim/economy`, `mining`, `baseDefense`, `asteroids` | `src/sim/economy_sim.gd`, `mining_sim.gd`, `base_defense_sim.gd`, `asteroids_sim.gd` | R |

### 7.2 world/, entities/, ai/, fx/

| Source | Godot | Type |
|---|---|---|
| `render/scene` | `main.gd` + `src/world/world_env.gd` (WorldEnvironment, caméra 70° / 0,5 / 60000) | N |
| `render/planet/*` (worker, pool, chunkMesh, PlanetRenderer) | `src/world/planet.gd` (Node3D) + `src/world/planet_generator.gd` (construit le `VoxelGeneratorGraph`) | N + R |
| `terrainMaterial`, `oceanMaterial` | `src/world/shaders/terrain.gdshader`, `ocean.gdshader` (+ `src/world/planet_materials.gd`) | shader |
| `render/sun`, `stars` | `src/world/sun.gd` (DirectionalLight3D), `src/world/stars.gd` (MeshInstance3D points) | N |
| `render/deepSky` | `src/world/shaders/deep_sky.gdshader` (`shader_type sky`) + `src/world/deep_sky.gd` | shader + N |
| `render/atmosphere`, `clouds` | `src/world/atmosphere.gd`, `clouds.gd` + `.gdshader` (`atmosphere_common.gdshaderinc`) | N + shader |
| `render/gasGiant`, `asteroidField` | `src/world/gas_giant.gd`, `src/world/asteroid_field.gd` (4 `MultiMeshInstance3D`) | N |
| `render/environment` | `src/world/universe.gd` | I |
| `render/camera` | `src/entities/chase_camera.gd` (Camera3D) | N |
| `entities/player` | `src/entities/player.gd` (RigidBody3D) | N |
| `wingPods`, `engineFx`, `landingGear` | `src/entities/wing_pods.gd`, `engine_fx.gd`, `landing_gear.gd` | N Node3D |
| `playerMissiles`, `missileBattery` | `src/entities/player_missiles.gd`, `missile_battery.gd` | N |
| `base`, `structure` | `src/entities/base.gd`, `structure.gd` (StaticBody3D) | N |
| `turret`, `repairDrone`, `deposit`, `loot` | `src/entities/turret.gd`, `repair_drone.gd` (NavigationAgent3D), `deposit.gd`, `loot.gd` | N |
| `enemyShip` | `src/entities/enemy_ship.gd` (Node3D + LimboHSM enfant) | N |
| (nouveau) | `src/ai/fighter_hsm.gd`, `harvester_hsm.gd`, `convoy_hsm.gd`, `turret_hsm.gd` (LimboHSM construits en code) | N |
| (nouveau) | `src/ai/trees/*.gd` (fonctions `static func build() -> BehaviorTree`), `src/ai/tasks/bt_*.gd` (`extends BTAction` / `BTCondition`) | R |
| (nouveau) | `src/world/base_navigation.gd` (NavigationRegion3D, cuisson runtime sur le plateau) | N |
| `render/effects`, `blasts` | `src/fx/effekseer_pool.gd` (pool d'`EffekseerEmitter3D` : impacts 64, explosions 24, grosses 12) | N |
| `render/laserBolts` | `src/fx/laser_bolts.gd` (MultiMeshInstance3D 512) + `src/fx/shaders/laser.gdshader` | N + shader |
| `render/missileTrail`, `extractorBeam` | `src/fx/missile_trails.gd`, `src/fx/extractor_beam.gd` + shaders | N |
| `render/hullPlasma`, `shieldDome` | `src/fx/hull_plasma.gd`, `src/fx/shield_dome.gd` + `src/fx/shaders/*.gdshader` | N |

### 7.3 ui/, audio/, intégration

| Source | Godot | Type |
|---|---|---|
| `ui/hud` + `hudParts` + `hudStyle` + `hudData` | `src/ui/hud.gd` (Control), `src/ui/hud_format.gd` (R, formatteurs purs), `src/ui/hud_theme.gd` (Theme) + `src/ui/shaders/holo_panel.gdshader` | N + R |
| `ui/floatingReticle`, `leadIndicator`, `lockReticle` | `src/ui/floating_reticle.gd`, `lead_indicator.gd`, `lock_reticle.gd` (Control, `_draw`) | N |
| `ui/markers` + `markerTargets` | `src/ui/markers.gd` (pool de Control) + `src/ui/marker_math.gd` (R, `edge_placement`) | N + R |
| `ui/minimap` + `minimapProject` | `src/ui/minimap.gd` (Control, `_draw`) + `src/ui/minimap_project.gd` (R) | N + R |
| `ui/messages` | `src/ui/messages.gd` (VBoxContainer) + `src/ui/message_queue.gd` (R) | N + R |
| `ui/pause`, `victory` | `src/ui/pause.gd`, `src/ui/victory.gd` (+ `victory_format.gd` R) | N |
| `ui/baseMenu/*` | `src/ui/base_menu/base_menu.gd`, `market.gd`, `shipyard.gd`, `defenses.gd`, `economy.gd`, `status.gd` | N |
| `render/scanner3d` | `src/ui/scanner_3d.gd` (SubViewport, scène propre) + `src/ui/scanner_math.gd` (R, `scanner_point`) | N + R |
| `audio/sfx` | `src/audio/sfx.gd` (synthèse dans un `AudioStreamGeneratorPlayback`) + `src/audio/synth_voices.gd` (R) | N + R |
| Intégration | `src/main.gd`, `gameplay.gd`, `extraction.gd`, `warfare.gd`, `combat_system.gd`, `enemies.gd`, `convoys.gd`, `turrets.gd`, `bases.gd`, `base_manager.gd`, `base_buildings.gd`, `extras.gd`, `aiming.gd`, `asteroid_targets.gd`, `missile_pylons.gd`, `scanner_feed.gd`, `atmos_entry.gd`, `gas_giant_zone.gd`, `game_messages.gd`, `game_audio.gd` | I |
| `debug` | `src/debug/debug_hook.gd` (fait), `src/debug/debug_commands.gd` | I |
| (nouveau) | `src/testbed/testbed.gd` + `testbed.tscn` (Terrain3D plat, vaisseau, cibles) | N |

---

## 8. Commandes de debug (enregistrées par `debug_commands.gd`)

Paramètres numériques en `float` (JSON ne donne que des flottants), convertis dans la commande (`int(planet)`). Planète : 0 = A, 1 = B, 2 = C.

| Commande | Effet / retour |
|---|---|
| `teleport(planet, altitude, lat_deg, lon_deg, pitch_deg)` | Place le vaisseau EN VOL, vitesse nulle, `reset_physics_interpolation()` |
| `set_sun_phase(phase)`, `set_speed(v)`, `look_dir(x, y, z)` | Soleil ; vitesse le long du nez ; orientation du nez |
| `goto_deposit(i, d)`, `goto_asteroid(zone, d)`, `goto_gas_giant(alt)` | Téléportations utilitaires |
| `goto_enemy_base()`, `goto_player_base()`, `face_nearest_enemy()`, `force_fire(seconds)` | Combat |
| `start_raid(size)`, `damage_enemy_hq(n)`, `spawn_convoy()`, `goto_convoy(d)` | Raids, victoire, convois |
| `give_credits(n)`, `drop_loot(d)` | Économie, butin |
| `hold(action, seconds)` | Appuie sur une action de l'InputMap SANS bloquer le scénario (relâche après `seconds`). Sert à tenir deux touches |
| `terrain_ready()` → bool | Vrai si le terrain autour du joueur est maillé (`VoxelLodTerrain.is_area_meshed`) |
| `stats()` → Dictionary | fps, draw_calls, primitives, objets, blocs voxel |
| `player_alive()`, `player_hp()`, `player_speed()`, `player_landed()`, `heat()`, `cargo_total()`, `credits()`, `threat()`, `last_message()` | Lecture d'état pour `expect` |
| `enemies()`, `turrets()`, `player_base()`, `missiles()`, `convoy()`, `asteroid(id)` | Lecture d'état (nombres ou Dictionary) |

Chaque jalon ajoute les commandes nécessaires à ses scénarios (ticket `integration`).

---

## 9. Règles d'intégration

1. Un module d'intégration ne contient pas de logique de calcul : il appelle la sim, puis applique le résultat aux nœuds.
2. L'ordre d'appel du § 4 est un contrat. Le changer = entrée dans `DECISIONS.md`.
3. Les nœuds sont créés dans `_ready` du module, ajoutés avec `add_child`, nommés comme au § 2.
4. Les connexions de signaux se font dans `bind(...)` ou `_ready`, jamais dans `_physics_process`.
5. Toute nouvelle commande de debug est listée au § 8 par un ticket `contrat`.
6. Un ticket `integration` donne l'ordre exact des appels, les noms des nœuds et les signaux à connecter.
